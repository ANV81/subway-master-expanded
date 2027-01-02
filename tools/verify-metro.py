"""Regenerate the metro datasets in a temporary directory and compare to the current game.

Default: download fresh Census/LODES inputs and prompt for a Census API key.
--cached: copy existing input files and prohibit network access during regeneration.
Neither mode overwrites game data, saves, the local cache, or source files.
"""
import argparse
import getpass
import gzip
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parent.parent
FIPS = ("09", "34", "36", "42")
STATES = ("ct", "nj", "ny", "pa")
INPUTS = (
    "tools/build_metro_data.py",
    "tools/census_population.py",
    "json/demand_nyc_original.json",
    "geojson/neighborhoods_nyc.geojson",
    "geojson/landmarks.geojson",
)
CACHE_FILES = (
    "cb_2020_us_county_500k.zip",
    *(f"cb_2020_{fips}_{kind}_500k.zip" for fips in FIPS for kind in ("cousub", "place", "tract")),
    *(f"pop2020_{fips}.json" for fips in FIPS),
    *(f"{state}_wac_S000_JT00_2023.csv.gz" for state in STATES),
)
OUTPUTS = (
    "json/demand.json",
    "json/demand.u32.gz",
    "geojson/neighborhoods.geojson",
    "js/subway-metro-data.js",
    "tools/demand_metro_preview.png",
)

def contents(file):
    """Compare data, not compression-library metadata."""
    if file.suffix == ".gz":
        with gzip.open(file, "rb") as stream:
            return stream.read()
    if file.suffix == ".png":
        from PIL import Image
        with Image.open(file) as image:
            return image.mode, image.size, image.tobytes()
    return file.read_bytes()

def verify(cached=False):
    # Ensure the environment is set up before asking for a credential.
    try:
        import geopandas  # noqa: F401
        import numpy  # noqa: F401
        import pandas  # noqa: F401
        import requests  # noqa: F401
        import shapely
        from PIL import Image  # noqa: F401
        if not hasattr(shapely, "box"):
            raise ImportError("Shapely 2.0+ required")
    except ImportError as exc:
        print(f"Install pipeline dependencies first: {exc}\n"
              "Run: python -m pip install -r tools/requirements.txt", file=sys.stderr)
        return 1

    missing = [name for name in (*INPUTS, *OUTPUTS) if not (ROOT / name).is_file()]
    if missing:
        print("Missing project files: " + ", ".join(missing), file=sys.stderr)
        return 1
    env = os.environ.copy()
    if cached:
        cache = ROOT / "tools" / "metro_cache"
        missing = [name for name in CACHE_FILES if not (cache / name).is_file()]
        if missing:
            print("Cached mode requires all 2020 geography and population, and 2023 LODES inputs. Missing:\n"
                  + "\n".join(missing), file=sys.stderr)
            return 1
        env.pop("CENSUS_API_KEY", None)
    else:
        key = env.get("CENSUS_API_KEY", "").strip()
        if not key:
            if not sys.stdin.isatty():
                print("Set CENSUS_API_KEY in your local environment or run from an interactive terminal.", file=sys.stderr)
                return 1
            key = getpass.getpass("Enter your NEW Census API key (hidden): ").strip()
        if not key:
            print("No key entered. Nothing was changed.", file=sys.stderr)
            return 1
        env["CENSUS_API_KEY"] = key

    with tempfile.TemporaryDirectory(prefix="subway-metro-verify-") as temp:
        target = Path(temp)
        for name in INPUTS:
            dest = target / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(ROOT / name, dest)
        (target / "js").mkdir(exist_ok=True)
        if cached:
            temp_cache = target / "tools" / "metro_cache"
            temp_cache.mkdir()
            for name in CACHE_FILES:
                shutil.copy2(cache / name, temp_cache / name)
            # Fail loudly on any unexpected network access (even if a cache file is invalid).
            command = [sys.executable, "-u", "-c",
                       "import requests,runpy,sys; sys.path.insert(0, 'tools'); "
                       "requests.sessions.Session.request = lambda *a, **k: "
                       "(_ for _ in ()).throw(RuntimeError('Network disabled in cached verification')); "
                       "runpy.run_path('tools/build_metro_data.py',run_name='__main__')"]
        else:
            command = [sys.executable, "-u", "tools/build_metro_data.py"]

        print("\nRegenerating in an isolated temporary directory. Your game files will not change.\n", flush=True)
        result = subprocess.run(command, cwd=target, env=env, check=False)
        if result.returncode:
            print("Regeneration failed; current gameplay files are unchanged.", file=sys.stderr)
            return 1
        print("\n=== Data comparison ===")
        changed = []
        for name in OUTPUTS:
            generated = target / name
            if not generated.is_file() or contents(ROOT / name) != contents(generated):
                changed.append(name)
                print(f"REVIEW: {name} differs from the current game")
            else:
                print(f"PASS: {name} matches" + (" (decoded contents)" if name.endswith((".gz", ".png")) else ""))
        if changed:
            print("\nRegeneration finished, but source data or tooling produced a different result.")
            print("No game files were replaced. Review the differences before changing calibration.")
            return 2
        print("\nPASS: All regenerated game datasets match. No game files were changed.")
        return 0

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cached", action="store_true", help="Use the existing 2020/2023 cache with network requests disabled")
    args = parser.parse_args()
    raise SystemExit(verify(args.cached))
