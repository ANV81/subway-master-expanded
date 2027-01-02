"""
build_metro_data.py - expands Brand New Subway's ridership data to the NYC metro area.

Creates/updates:
  json/demand.json               ridership grid (NYC values kept, metro area added)
  geojson/neighborhoods.geojson  NYC neighborhoods + metro towns (with their counties)
  js/subway-metro-data.js        job-based employment bonus for metro counties

On the first run it backs up the originals to:
  json/demand_nyc_original.json and geojson/neighborhoods_nyc.geojson
It always builds from those backups, so it is safe to run again.

Run from the project folder:   python tools/build_metro_data.py
"""
import json
import gzip
import math
import os
import shutil
import sys
import warnings
from pathlib import Path

import numpy as np
import pandas as pd
import geopandas as gpd
import requests
import shapely
from shapely.geometry import mapping
from census_population import normalize_population_rows

# Print safely on Windows consoles that don't use UTF-8
for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8", errors="replace")
    except AttributeError:
        pass

# This script needs Shapely 2.0 or newer (for shapely.box, shapely.prepare, etc.)
if not hasattr(shapely, "box"):
    sys.exit(f"Shapely {shapely.__version__} is too old - this script needs 2.0 or newer.\n"
             'Run:  pip install -U "shapely>=2.0" geopandas')

warnings.filterwarnings("ignore", message=".*geographic CRS.*")

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "tools" / "metro_cache"

# ---- Grid settings: must match js/subway-settings.js ----
RES_LAT = 0.8 / 500
RES_LNG = 1.0 / 500
OLD_DIM = 500
OLD_LAT_MIN, OLD_LNG_MIN = 40.313, -74.506
ROW_OFF, COL_OFF = 509, 372            # where the old NYC grid sits inside the new one
N_ROWS, N_COLS = 1625, 1700
LAT_MIN = OLD_LAT_MIN - ROW_OFF * RES_LAT
LNG_MIN = OLD_LNG_MIN - COL_OFF * RES_LNG
LAT_MAX = LAT_MIN + N_ROWS * RES_LAT
LNG_MAX = LNG_MIN + N_COLS * RES_LNG
CELL_AREA = RES_LAT * RES_LNG

STATES = {"09": "CT", "34": "NJ", "36": "NY", "42": "PA"}
NYC_COUNTIES = {"36005", "36047", "36061", "36081", "36085"}
STATEN_ISLAND = "36085"
NYC_PLACE = "3651000"

SAMPLES = {
    "Times Square (should be unchanged)": (40.7580, -73.9855),
    "Hoboken Terminal": (40.7351, -74.0275),
    "Newark Penn Station": (40.7347, -74.1644),
    "Yonkers": (40.9356, -73.9020),
    "Hempstead": (40.7062, -73.6187),
    "Stamford": (41.0470, -73.5413),
    "Philadelphia City Hall": (39.9524, -75.1636),
}
KERNEL = [(0, 2), (-1, 1), (0, 1), (1, 1), (-2, 0), (-1, 0), (0, 0), (1, 0), (2, 0),
          (-1, -1), (0, -1), (1, -1), (0, -2)]


def download(url, name):
    CACHE.mkdir(parents=True, exist_ok=True)
    path = CACHE / name
    if path.exists() and path.stat().st_size > 0:
        return path
    print("    downloading", url)
    r = requests.get(url, timeout=600)
    r.raise_for_status()
    path.write_bytes(r.content)
    return path


def read_shapes(kind, fips):
    name = f"cb_2020_{fips}_{kind}_500k.zip"
    path = download(f"https://www2.census.gov/geo/tiger/GENZ2020/shp/{name}", name)
    return gpd.read_file(str(path)).to_crs(4326)


def load_json(path):
    text = path.read_text(encoding="utf-8")
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        sys.exit(f"{path} is empty or isn't valid JSON ({len(text)} characters). "
                 "Restore the original game file and delete this backup, then run again.")


def census_key():
    """Census API key from the environment or an untracked local file."""
    key = os.environ.get("CENSUS_API_KEY", "").strip()
    key_file = ROOT / "tools" / "census_key.txt"
    if not key and key_file.exists():
        key = key_file.read_text(encoding="utf-8-sig").strip()
    if not key:
        sys.exit("The Census API now needs a free key.\n"
                 "1. Get one at https://api.census.gov/data/key_signup.html "
                 "(click the link in the email to activate it).\n"
                 "2. Set CENSUS_API_KEY in your environment or put only the key in tools/census_key.txt.\n"
                 "3. Run this script again.")
    return key


def tract_population(fips):
    path = CACHE / f"pop2020_{fips}.json"
    rows = None
    if path.exists():
        try:
            rows = normalize_population_rows(json.loads(path.read_text(encoding="utf-8")), fips)
        except (UnicodeError, ValueError):
            print("    cached population file is broken - downloading again")
            path.unlink()
    if rows is None:
        url = "https://api.census.gov/data/2020/dec/pl"
        params = [("get", "P1_001N"), ("for", "tract:*"),
                  ("in", f"state:{fips}"), ("in", "county:*"), ("key", census_key())]
        print("    downloading population for", STATES[fips])
        try:
            # Never log the authenticated URL or persist the raw response.
            r = requests.get(url, params=params, timeout=600, allow_redirects=False)
            r.raise_for_status()
            if r.status_code != 200:
                raise requests.RequestException("Unexpected Census status")
        except requests.RequestException:
            sys.exit(f"Census population download failed for {STATES[fips]}. Check your connection and API key.")
        try:
            rows = normalize_population_rows(r.json(), fips)
        except ValueError:
            sys.exit(f"The Census site did not send valid population data for {STATES[fips]}. "
                     "Check that your API key is activated and correct.")
        CACHE.mkdir(parents=True, exist_ok=True)
        # Only canonical public population counts and geographic IDs reach disk.
        # Error messages, arbitrary columns, request metadata and keys do not.
        path.write_text(json.dumps(rows), encoding="utf-8")
    return {state + county + tract: float(pop) for pop, state, county, tract in rows[1:]}


def tract_jobs(st):
    """Jobs per tract from Census LODES (newest year available)."""
    for year in (2023, 2022, 2021, 2020):
        name = f"{st}_wac_S000_JT00_{year}.csv.gz"
        url = f"https://lehd.ces.census.gov/data/lodes/LODES8/{st}/wac/{name}"
        try:
            path = download(url, name)
        except requests.HTTPError:
            continue
        if path.read_bytes()[:2] != b"\x1f\x8b":      # not a real gzip file
            path.unlink()
            continue
        df = pd.read_csv(path, usecols=["w_geocode", "C000"], dtype={"w_geocode": str})
        return df.groupby(df["w_geocode"].str[:11])["C000"].sum(), year
    raise RuntimeError(f"Couldn't download LODES job data for {st.upper()}")


def spread(geom, pop, grid):
    """Add a tract's population to the grid, split by overlap area (same as demanderator.js)."""
    if not geom.is_valid:
        geom = shapely.make_valid(geom)
    total = geom.area
    if total <= 0:
        return
    minx, miny, maxx, maxy = geom.bounds
    r0 = max(int(math.floor((miny - LAT_MIN) / RES_LAT)), 0)
    r1 = min(int(math.floor((maxy - LAT_MIN) / RES_LAT)), N_ROWS - 1)
    c0 = max(int(math.floor((minx - LNG_MIN) / RES_LNG)), 0)
    c1 = min(int(math.floor((maxx - LNG_MIN) / RES_LNG)), N_COLS - 1)
    if r0 > r1 or c0 > c1:
        return
    rr, cc = np.meshgrid(np.arange(r0, r1 + 1), np.arange(c0, c1 + 1), indexing="ij")
    rr, cc = rr.ravel(), cc.ravel()
    x0 = LNG_MIN + cc * RES_LNG
    y0 = LAT_MIN + rr * RES_LAT
    boxes = shapely.box(x0, y0, x0 + RES_LNG, y0 + RES_LAT)
    shapely.prepare(geom)
    inside = shapely.contains_properly(geom, boxes)
    edge = ~inside & shapely.intersects(geom, boxes)
    area = np.where(inside, CELL_AREA, 0.0)
    if edge.any():
        area[edge] = shapely.area(shapely.intersection(boxes[edge], geom))
    grid[rr, cc] += pop * area / total


def kernel_sum(grid, lat, lng, lat_min, lng_min):
    i = math.floor((lat - lat_min) / RES_LAT + 0.5)   # same rounding as the game
    j = math.floor((lng - lng_min) / RES_LNG + 0.5)
    rows, cols = grid.shape
    if i < 2 or i > rows - 3 or j < 2 or j > cols - 3:
        return 0.0
    return sum(grid[i + a][j + b] for a, b in KERNEL)

# Newark Airport outline (approximate), used for both its station name and its demand
EWR_NAME = "Newark Liberty International Airport"
EWR_COORDS = [(-74.1930, 40.7080), (-74.1700, 40.7140), (-74.1530, 40.6980),
              (-74.1560, 40.6700), (-74.1750, 40.6660), (-74.1900, 40.6800)]

def build_neighborhoods(box_geom, counties, county_names):
    nb_path = ROOT / "geojson" / "neighborhoods.geojson"
    backup = ROOT / "geojson" / "neighborhoods_nyc.geojson"
    if not backup.exists():
        shutil.copy(nb_path, backup)
        print("  backed up neighborhoods to", backup.name)
    nyc = load_json(backup)

    places, cousubs = [], []
    for fips, abbr in STATES.items():
        print(f"  {abbr}: loading towns")
        pl = read_shapes("place", fips)
        places.append(pl[pl.intersects(box_geom) & (pl["GEOID"] != NYC_PLACE)][["NAME", "geometry"]])
        cs = read_shapes("cousub", fips)
        cs["county"] = cs["STATEFP"] + cs["COUNTYFP"]
        keep = cs.intersects(box_geom) & ~cs["county"].isin(NYC_COUNTIES) & (cs["COUSUBFP"] != "00000")
        cousubs.append(cs[keep][["NAME", "county", "geometry"]])

    places = gpd.GeoDataFrame(pd.concat(places, ignore_index=True), crs=4326)
    cousubs = gpd.GeoDataFrame(pd.concat(cousubs, ignore_index=True), crs=4326)

    # Split places that cross county lines so each piece gets the right county
    cty = counties[~counties["GEOID"].isin(NYC_COUNTIES)][["GEOID", "geometry"]]
    cty = cty.rename(columns={"GEOID": "county"})
    places = gpd.overlay(places, cty, how="intersection", keep_geom_type=True)
    places = places[places.geometry.area > 1e-7]

    def features(gdf):
        out = []
        geoms = shapely.set_precision(np.asarray(gdf.geometry.simplify(0.0002)), 1e-5)
        for name, county, geom in zip(gdf["NAME"], gdf["county"], geoms):
            if geom is None or geom.is_empty or geom.geom_type not in ("Polygon", "MultiPolygon"):
                continue
            out.append({"type": "Feature",
                        "properties": {"neighborhood": name,
                                       "borough": county_names[county],
                                       "boroughCode": ""},
                        "geometry": mapping(geom)})
        return out

    # Newark Airport goes before the towns so its stations get the airport name, not "Newark"/"Elizabeth"
    airport_f = []
    if not any(f["properties"].get("neighborhood") == EWR_NAME for f in nyc["features"]):
        ring = [list(p) for p in EWR_COORDS] + [list(EWR_COORDS[0])]
        airport_f.append({"type": "Feature",
                          "properties": {"neighborhood": EWR_NAME,
                                         "borough": county_names.get("34013", "Essex County, NJ"),
                                         "boroughCode": ""},
                          "geometry": {"type": "Polygon", "coordinates": [ring]}})

    # Order matters: NYC first, then the airport, then cities/villages/CDPs, then whole towns/townships
    place_f, cousub_f = features(places), features(cousubs)
    out = {"type": "FeatureCollection", "features": nyc["features"] + airport_f + place_f + cousub_f}
    nb_path.write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
    print(f"  wrote neighborhoods.geojson: {len(nyc['features'])} NYC + "
          f"{len(place_f)} places + {len(cousub_f)} towns")
    return {f["properties"]["borough"] for f in place_f + cousub_f}


def main():
    # Cached Census results can be used without a key; a fresh build needs one
    # before doing any network work.
    if any(not (CACHE / f"pop2020_{fips}.json").exists() for fips in STATES):
        census_key()
    box_geom = shapely.box(LNG_MIN, LAT_MIN, LNG_MAX, LAT_MAX)
    print(f"Metro grid: {N_ROWS} x {N_COLS} cells, "
          f"lat {LAT_MIN:.4f} to {LAT_MAX:.4f}, lng {LNG_MIN:.4f} to {LNG_MAX:.4f}")

    # ---- Original NYC grid ----
    demand_path = ROOT / "json" / "demand.json"
    backup = ROOT / "json" / "demand_nyc_original.json"
    if not backup.exists():
        shutil.copy(demand_path, backup)
        print("Backed up original grid to", backup.name)
    old_list = load_json(backup)
    if len(old_list) != OLD_DIM or any(len(r) != OLD_DIM for r in old_list):
        sys.exit("demand_nyc_original.json is not a 500 x 500 grid - stopping.")
    old = np.array(old_list, dtype=float)

    print("Loading counties")
    counties = read_shapes("county", "us")
    counties = counties[counties["STATEFP"].isin(list(STATES))]
    county_names = {g: f"{n}, {STATES[g[:2]]}"
                    for g, n in zip(counties["GEOID"], counties["NAMELSAD"])}

    # ---- Population and jobs ----
    p_nyc = np.zeros((N_ROWS, N_COLS))
    p_out = np.zeros((N_ROWS, N_COLS))
    county_jobs, years = {}, set()
    for fips, abbr in STATES.items():
        print(f"{abbr}: loading tracts and population")
        tracts = read_shapes("tract", fips)
        pops = tract_population(fips)
        in_box = tracts[tracts.intersects(box_geom)]
        print(f"{abbr}: spreading {len(in_box)} tracts over the grid (this can take a minute)")
        for k, (geoid, geom) in enumerate(zip(in_box["GEOID"], in_box.geometry)):
            pop = pops.get(geoid, 0.0)
            if pop > 0:
                spread(geom, pop, p_nyc if geoid[:5] in NYC_COUNTIES else p_out)
            if k and k % 1000 == 0:
                print(f"    {k} / {len(in_box)}")
        print(f"{abbr}: loading job counts")
        jobs, year = tract_jobs(abbr.lower())
        years.add(year)
        tract_county = dict(zip(tracts["TRACTCE"], tracts["STATEFP"] + tracts["COUNTYFP"]))
        for tract_id, n in jobs.items():
            county = tract_id[:5]
            if county not in county_names:  # e.g. Connecticut's newer "planning region" codes
                county = tract_county.get(tract_id[5:], county)
            county_jobs[county] = county_jobs.get(county, 0) + int(n)

    # ---- Calibrate against the original NYC values ----
    fp = (slice(ROW_OFF, ROW_OFF + OLD_DIM), slice(COL_OFF, COL_OFF + OLD_DIM))
    nyc_fp, out_fp = p_nyc[fp], p_out[fp]
    sel = (nyc_fp > 0) & (out_fp == 0)
    if old[sel].sum() <= 0:
        sys.exit("The original grid has no values in NYC - something is wrong, stopping.")
    scale = old[sel].sum() / nyc_fp[sel].sum()
    corr = np.corrcoef(old[sel], nyc_fp[sel])[0, 1]

    sel2 = (nyc_fp == 0) & (out_fp > 0)
    old_has_metro = old[sel2].sum() > 0.25 * scale * out_fp[sel2].sum()

    final = np.round(p_out * scale, 2)
    if old_has_metro:
        final[fp] = old            # old grid already covered nearby NJ/LI/etc.: keep it as-is
    else:
        final[fp] += old           # old grid was NYC-only: NYC cells stay exactly the same

# ---- Newark Airport demand (sized to match JFK, which is already in the grid) ----
    import json
    from shapely.geometry import shape, Point, Polygon

    gx0, gy0, gx1, gy1 = box_geom.bounds
    res_lon = (gx1 - gx0) / N_COLS
    res_lat = (gy1 - gy0) / N_ROWS

    def cells_in(poly):
        """Grid cells whose center is inside poly, as (row, col)."""
        x0, y0, x1, y1 = poly.bounds
        r0, r1 = max(int((y0 - gy0) / res_lat), 0), min(int((y1 - gy0) / res_lat) + 1, N_ROWS)
        c0, c1 = max(int((x0 - gx0) / res_lon), 0), min(int((x1 - gx0) / res_lon) + 1, N_COLS)
        return [(r, c) for r in range(r0, r1) for c in range(c0, c1)
                if poly.contains(Point(gx0 + (c + 0.5) * res_lon, gy0 + (r + 0.5) * res_lat))]

    def landmark(name):
        with open(ROOT / "geojson" / "landmarks.geojson", encoding="utf-8") as f:
            for feat in json.load(f)["features"]:
                if feat["properties"].get("name") == name:
                    return shape(feat["geometry"])
        sys.exit(f"{name} not found in landmarks.geojson - stopping.")

    ewr_poly = Polygon(EWR_COORDS)

    jfk, lga, ewr = cells_in(landmark("JFK Airport")), cells_in(landmark("LaGuardia Airport")), cells_in(ewr_poly)
    jfk_total = sum(final[r, c] for r, c in jfk)
    lga_total = sum(final[r, c] for r, c in lga)
    print(f"JFK: {len(jfk)} cells, demand {jfk_total:.0f}")
    print(f"LGA: {len(lga)} cells, demand {lga_total:.0f}  ({lga_total / max(len(lga), 1):.0f}/cell)")
    if not jfk or not ewr or jfk_total <= 0:
        sys.exit("Airport cells not found in the grid - the grid mapping is off, stopping.")

    ewr_total = jfk_total * 49 / 62
    density = jfk_total / len(jfk)                     # JFK's demand per cell
    n_cells = max(1, min(len(ewr), round(ewr_total / density)))
    t_lat, t_lng = 40.6910, -74.1790                   # middle of the terminals
    k = math.cos(math.radians(t_lat))
    def dist(rc):
        r, c = rc
        return ((gy0 + (r + 0.5) * res_lat - t_lat) ** 2 +
                ((gx0 + (c + 0.5) * res_lon - t_lng) * k) ** 2)
    ewr_core = sorted(ewr, key=dist)[:n_cells]
    for r, c in ewr_core:
        final[r, c] += ewr_total / len(ewr_core)
    final = np.round(final, 2)
    print(f"Newark Airport: {len(ewr_core)} of {len(ewr)} cells, added {ewr_total:.0f} "
          f"({ewr_total / len(ewr_core):.0f}/cell, JFK {density:.0f}/cell)")

    print("Writing json/demand.json")
    def fmt(v):
        return str(int(v)) if v.is_integer() else repr(v)
    with open(demand_path, "w", encoding="utf-8", newline="\n") as f:
        f.write("[")
        for i, row in enumerate(final.tolist()):
            if i:
                f.write(",\n")
            f.write("[" + ",".join(fmt(v) for v in row) + "]")
        f.write("]")

    # Exact cent-unit little-endian grid, compressed for browser startup.
    with open(ROOT / "json" / "demand.u32.gz", "wb") as packed:
        with gzip.GzipFile(filename="", mode="wb", fileobj=packed, mtime=0) as f:
            f.write(np.rint(final * 100).astype("<u4").tobytes())

    # ---- Towns and counties ----
    print("Building towns and counties")
    used = build_neighborhoods(box_geom, counties, county_names)

    # ---- Employment bonus ----
    si = county_jobs.get(STATEN_ISLAND, 0)
    if si <= 0:
        sys.exit("No job data found for Staten Island - stopping.")
    mods = {}
    for geoid, name in sorted(county_names.items(), key=lambda kv: kv[1]):
        if geoid in NYC_COUNTIES or name not in used:
            continue
        mods[name] = round(county_jobs.get(geoid, 0) / si, 3)
        if mods[name] == 0:
            print("  WARNING: no job data for", name)
    js = ("// Generated by tools/build_metro_data.py - re-run the script instead of editing.\n"
          f"// Employment bonus for counties outside NYC (Staten Island = 1.0), Census LODES {max(years)}.\n"
          "Object.assign(EMPLOYMENT_BY_BOROUGH_MODIFIERS, " + json.dumps(mods, indent=4) + ");\n")
    (ROOT / "js" / "subway-metro-data.js").write_text(js, encoding="utf-8")

    # ---- Optional preview image ----
    try:
        from PIL import Image
        img = (np.sqrt(np.clip(final / 1500.0, 0, 1)) * 255).astype(np.uint8)[::-1]
        Image.fromarray(img, "L").save(ROOT / "tools" / "demand_metro_preview.png")
    except ImportError:
        pass

    # ---- Summary ----
    print("\n================ SUMMARY (please paste this back) ================")
    print(f"Grid: {N_ROWS} x {N_COLS}   LODES year: {max(years)}")
    print(f"NYC calibration scale: {scale:.3f}   match quality: {corr:.2f}")
    print("Original grid already had areas outside NYC:", "YES (kept as-is)" if old_has_metro else "no")
    print("Area around each spot (13 cells, before bonuses):   old  ->  new")
    for label, (lat, lng) in SAMPLES.items():
        o = kernel_sum(old, lat, lng, OLD_LAT_MIN, OLD_LNG_MIN)
        n = kernel_sum(final, lat, lng, LAT_MIN, LNG_MIN)
        print(f"  {label:38s} {o:10.0f}  -> {n:10.0f}")
    print("Sample employment bonuses:")
    for name in ("Hudson County, NJ", "Bergen County, NJ", "Westchester County, NY",
                 "Nassau County, NY", "Fairfield County, CT", "Philadelphia County, PA"):
        if name in mods:
            print(f"  {name:28s} {mods[name]}")
    print("===================================================================")


if __name__ == "__main__":
    main()