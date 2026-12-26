# Brand New Subway (Expanded Metro Fork) — Updated Remediation Plan

**Base commit:** `258b3d5` (`main`)  
**Scope:** Revised action plan incorporating direct verification of `audit.txt` and `plan.txt` against the repository source, data pipeline, and starter maps.

---

## Summary of Key Adjustments from Original Plan

1. **Demoted scoring/fare rescaling (`alpha`, `beta`, `gamma`, `zeta`, `sigma`) from P0 to P2 (optional playtest tuning).**
   - `tools/build_metro_data.py` calibrates NYC demand cells 1:1 against `json/demand_nyc_original.json` and adds surrounding regional geography outside NYC.
   - Running the actual JS ridership/scoring logic against all three starter maps produces virtually identical fares and ratings on the new metro grid vs. the original NYC grid:

   | Starter map | New metro grid (`json/demand.json`) | Original NYC grid (`json/demand_nyc_original.json`) |
   |---|---|---|
   | `game-start-1972.json` | 6.09M riders · **$2.56** · 88.0 (**B+**) | 6.09M riders · **$2.56** · 88.0 (**B+**) |
   | `game-start-2016.json` | 5.98M riders · **$2.44** · 88.2 (**B+**) | 5.98M riders · **$2.44** · 88.2 (**B+**) |
   | `game-start-2025.json` | 6.19M riders · **$2.64** · 87.3 (**B+**) | 6.19M riders · **$2.64** · 87.3 (**B+**) |

   - Extending NYC lines into surrounding metro hubs (NJ, Westchester, Long Island, CT, Philadelphia) adds lower-density cells (~2,000–3,700 per 13-cell kernel vs. ~6,000–15,500 in core NYC), which slightly *raises* fares ($2.35 -> $2.52–$2.83) and slightly *lowers* ratings (89.2 -> 85.5) rather than making A/A+ trivial.
   - Deterministic ridership (removing or gating `Math.random()` noise) is retained as a clean fairness improvement in P2.
2. **Promoted newly discovered runtime bugs to P0:**
   - Inactive/deleted stations stealing ridership during `recalculate_all_ridership()`.
   - Async startup race condition where clicking a starter map before `json/demand.json` loads throws a `TypeError`.
   - Zero-platform / zero-ridership `NaN` and `-Infinity` in `calculate_total_ridership()`.
   - Uncaught `ReferenceError` if the Google Maps Places script fails to load.
   - Global `redraw_all_lines()` collision between `js/subway-utils.js` and `js/subway-connectors.js`.
3. **Expanded legacy tooling cleanup beyond the two syntax errors:**
   - Account for stale/broken `tools/bns-cli.js`, `js/subway-main-headless.js`, `tools/demand_layer_generator.py`, root duplicate `demanderator.js`/`cleanser.js`/`generator.js`, and hard-coded DB password in `tools/nationwide_latent_demand.js`.
4. **Corrected small factual/packaging slips:**
   - Census API keys do not support HTTP referrer/IP restrictions (only the browser Google Maps key does). `tools/build_metro_data.py` already reads `os.environ["CENSUS_API_KEY"]` and `tools/census_key.txt`.
   - `js/subway-main.js` uses `OpenStreetMap.Mapnik` (ArcGIS light-gray is commented out).
   - `geojson/neighborhoods.geojson` has **2,733 features** (not ~2,003).
   - `tools/demand.png` is referenced by `show_demand_layer()` (`js/subway-utils.js:75`), not unused.
   - `dist/` and `release/` do not exist yet; repo bloat lives in tracked root files, `geojson/`, `json/`, and `tools/metro_cache/`.

---

## P0 — Security, Crashes & Data-Correctness Fixes

### 1. Remove and Rotate Hard-Coded Census API Key
- **Files:** `tools/build_metro_data.py` (line 46, lines 106–122), `.gitignore`
- **Actions:**
  - Rotate the exposed Census API key on `api.census.gov`.
  - Remove the hard-coded key literal from `tools/build_metro_data.py` (default to reading `os.environ["CENSUS_API_KEY"]`, then a gitignored `tools/census_key.txt`).
  - Add `tools/census_key.txt` and `.env` to `.gitignore`.
  - Update the missing-key exit message and README instructions to document env var and `tools/census_key.txt` usage (do not instruct users to paste keys into tracked source files).
- **Acceptance:** `grep` finds no API key literal in the repo; running `tools/build_metro_data.py` reads from `CENSUS_API_KEY` or `tools/census_key.txt` and exits cleanly with clear instructions when neither is set.

### 2. Handle Google Maps API Key Safely & Add Graceful Fallback
- **Files:** `index.html` (line 50), `js/subway-main.js` (lines 371–383)
- **Actions:**
  - Verify ownership/status of the upstream Google Maps key (`AIzaSy...`) in `index.html`; either replace with your own HTTP-referrer-restricted key (restricted to your hosted domain(s), or omit for local-only runs) or remove the Google Places dependency.
  - Guard `new google.maps.places.Autocomplete(...)` behind `typeof google !== "undefined" && google.maps && google.maps.places` so an offline/blocked/invalid Google script never throws a `ReferenceError`.
  - Optionally disable/hide `#game-start-city-picker` gracefully (or replace it with local metro quick-jump presets like NYC, North Jersey, Long Island, Westchester, Philadelphia) when Google Places is unavailable.
- **Acceptance:** Game loads with zero console errors even when offline or when `maps.googleapis.com` is blocked.

### 3. Fix Inactive Stations Stealing Ridership on Save/Starter Load
- **Files:** `js/subway-utils.js` (lines 148–152)
- **Actions:**
  - In `recalculate_all_ridership(instruction)`, skip inactive stations (`if (N_stations[i] && N_stations[i].active)`), or ensure `load_game_json` only adds active stations into `N_demand_station_links`.
  - Also audit `js/subway-files.js` (`load_game_json`, lines 102–106) to confirm inactive stations are cleanly excluded from `N_demand_station_links` before `recalculate_all_ridership(RIDERSHIP_ADD)`.
- **Acceptance:** Loading `game-start-2016.json` produces ~6.09M riders ($2.35 fare) deterministically instead of ~5.98M ($2.44) caused by 23 deleted stations splitting nearby voxel demand. Same check passes for 1972 (59 inactive) and 2025 (34 inactive).

### 4. Guard Zero-Linked Voxels & Zero-Station / Zero-Ridership Edge Cases
- **Files:** `js/subway-data.js` (line 62, lines 110–155)
- **Actions:**
  - In `calculate_ridership()`, guard `scale = dsl_j.length`: only divide and add (`if (scale > 0) { total_ridership += demand_i / scale; }`) so `RIDERSHIP_NOCHANGE` / `RIDERSHIP_DELETE` on empty cells never produces `Infinity` or `NaN`.
  - In `calculate_total_ridership()`, handle `platforms === 0` or `riders_millions <= 0` gracefully (display `$0.00` or `--`, `0.00 million`, and `F` / `0` without `NaN` or `-Infinity`).
  - Verify `Station.del()` (`js/subway-station.js:173`) and `Transfer.undraw()` (`js/subway-transfer.js:27`): ensure `Transfer.undraw()` checks `if (this.track)` and `Station.del()` removes undrawn transfers from `N_transfers` so deleted transfers are not re-saved or double-undrawn on reload.
- **Acceptance:** Starting from scratch, deleting all stations, and deleting stations repeatedly never yields `NaN`, `Infinity`, or `-Infinity` in fares, ridership, or station popups.

### 5. Eliminate Startup Async Race Condition
- **Files:** `js/subway-main.js` (lines 3–39, 344–357), `js/subway-files.js`
- **Actions:**
  - Track readiness of the three startup assets (`json/demand.json`, `geojson/neighborhoods.geojson`, `geojson/landmarks.geojson`) via a `$.when(...)` / promise gate or explicit loading flag.
  - Disable or show a loading indicator on the starter buttons until `demand.json` (11 MB) finishes loading (and show a clear error message if any fetch fails).
  - Also replace deprecated `.error(function() {})` (removed in jQuery 3.x) with `.fail(function() {})`.
- **Acceptance:** Clicking a starter button immediately on page load never throws a `TypeError` on empty `demand`; failed fetches surface a visible error rather than silently leaving empty layers.

### 6. Fix or Retire Broken / Stale Data & CLI Tools
- **Files:**
  - `tools/demanderator.js` (unclosed `if (distance <= 1.0)` at line 120)
  - `tools/nationwide_latent_demand.js` (syntax error at line 81, hard-coded DB password `'metr0n0m3'` at line 13, raw SQL interpolation, uninstalled `pg` dependency)
  - `tools/bns-cli.js` & `js/subway-main-headless.js` (stale line groups, missing `AirTrain EWR`, `5-Nereid`, `subway-metro-data.js`, `subway-connectors.js`, uninstalled `node-jsdom`/`minimist`)
  - Root duplicates: `demanderator.js`, `cleanser.js`, `generator.js`
  - `tools/demand_layer_generator.py` (would produce a 16,250×17,000 / 276M-pixel image on the 1625×1700 grid)
- **Actions:**
  - **Retire/remove** `tools/demanderator.js`, `tools/nationwide_latent_demand.js`, and root duplicates (`demanderator.js`, `cleanser.js`, `generator.js`), since `tools/build_metro_data.py` is the authoritative pipeline (git history preserves originals).
  - Either **update or retire** `tools/bns-cli.js` + `js/subway-main-headless.js` (if kept, sync `subway-main-headless.js` with `subway-main.js` + `subway-metro-data.js` so headless scoring tests actually reflect the current game).
  - Update or retire `tools/demand_layer_generator.py` (downscale output dimensions to a sensible PNG size or consolidate with `tools/demand_metro_preview.png` and update `show_demand_layer()` in `js/subway-utils.js:75`).
- **Acceptance:** Every remaining `.js` and `.py` script in the repo passes syntax checking (`node --check`, `python3 -m py_compile`) and either works as documented or is removed.

---

## P1 — Usability, Packaging & Repo Hygiene

### 7. Improve `LaunchSubway.bat` Port Handling & Readiness Check
- **Files:** `LaunchSubway.bat`
- **Actions:**
  - Check if port `8001` is available; if occupied, automatically select the next free local port (e.g., via a small Python socket bind `0` helper or port probe) rather than failing silently.
  - Poll `http://127.0.0.1:<port>/` until an HTTP 200 response is returned (with a timeout and process-exit check) before opening the browser.
  - Prefer `py` with fallback to `python` if `py` isn't installed.
  - Display a clear error message and pause if server startup fails.
- **Acceptance:** Double-clicking `LaunchSubway.bat` works even when port `8001` is already in use and never opens the browser before the server responds.

### 8. Add `package.json` Scripts, `tools/requirements.txt`, and Fork Documentation
- **Files:** `package.json`, `tools/requirements.txt`, `README.md`
- **Actions:**
  - Add npm scripts in `package.json`:
    - `"start"`: local dev server (`npx http-server` or `python -m http.server`)
    - `"validate"`: `node tools/validate-data.js`
  - Add `tools/requirements.txt` listing Python pipeline dependencies (`numpy`, `pandas`, `geopandas`, `shapely>=2.0`, `requests`, `pillow`).
  - Rewrite/expand `README.md` to document:
    - What this fork expands (NY/NJ/CT/PA metro grid `1625×1700`, county employment modifiers, connectors, Newark Airport, starters).
    - Running locally (Windows `LaunchSubway.bat`, Node `npm start`, or Python `http.server`).
    - Rebuilding metro data via `tools/build_metro_data.py` (Python deps, `CENSUS_API_KEY` env var / `tools/census_key.txt`, cached inputs in `tools/metro_cache/`, backup files `json/demand_nyc_original.json` & `geojson/neighborhoods_nyc.geojson`, safe rerun behavior, generated outputs).
    - Clearly distinguishing active runtime files from historical/backup files.
- **Acceptance:** A new contributor can launch the game and understand the metro data pipeline from `README.md` alone.

### 9. Remove Tracked Bloat, Swap Files, and Stale Prototypes
- **Files to remove / untrack from runtime branch** (git history retains them if ever needed):
  - Editor swap files: `game-starters/.game-start-1972.json.kate-swp`
  - Unused root data artifacts: `everything_node.geojson` (19.4 MB), `demand.json` (2.2 MB), `demand_equalized.json` (4.0 MB), `demand_narrow.json` (3.8 MB), `tract_nearby_node.json` (0.5 MB)
  - Unused `geojson/` files (keep only `geojson/neighborhoods.geojson`, `geojson/landmarks.geojson`, plus `geojson/neighborhoods_nyc.geojson` backup):
    - `geojson/everything_node.geojson` (87 MB), `geojson/dggrid/usa_1.geojson` (43 MB), `geojson/tracts.geojson` (32 MB), `geojson/nyct2010.geojson` (25 MB), `geojson/everything.geojson` (7 MB), `geojson/tracts.geojson.packed` (6.9 MB), `geojson/everything_node.min.geojson` (6.8 MB), `geojson/cb_2015_36_tract_500k.geojson` (5.1 MB), `geojson/census_tracts_2010.geojson` (0.8 MB)
  - Unused `json/` legacy variants (keep `json/demand.json` and `json/demand_nyc_original.json`):
    - `json/population.json` (14 MB), `json/demand.json.live` (3.9 MB), `json/demand_old.json` (2.8 MB), `json/tract_nearby*.json`
  - Stale `server/` prototype (`server/server.js`, `server/TransitMap.js`, `server/views/`, `server/static/`, `server/package.json`) — unused by the browser game and contains broken/stubbed endpoints (`TransitMap.add_line()` pushes `name` instead of `line`, `/add-station/` echoes `req.query.lat`, weak secret `'bns'`).
  - Unused root `leaflet.css` (keep `css/leaflet.css`), unused `geocode.html`, unused `img/map-subway-2016.png` / `img/guide.mp4` (note: `img/guide.mp4` is commented out in `index.html:65`).
  - Untrack `tools/metro_cache/` (~31 MB) via `.gitignore` (keep local cache working, or download on demand when running `build_metro_data.py` — or store release builds separately without `metro_cache/`).
- **Keep:** `json/demand_nyc_original.json`, `geojson/neighborhoods_nyc.geojson`, `js/subway-metro-data.js`, `tools/build_metro_data.py`, `tools/rm_inactive_stations.py`.
- **Acceptance:** Tracked working tree shrinks dramatically (well under 25 MB instead of ~290+ MB) while the browser game and `build_metro_data.py` continue to function identically.

### 10. Add Automated Data & Asset Validation Script
- **Files:** `tools/validate-data.js`
- **Actions:**
  - Verify `json/demand.json` dimensions match `VOXELS_DIM_LAT × VOXELS_DIM_LNG` (`1625 × 1700`) in `js/subway-settings.js`, with finite non-negative numbers and no `null`/`NaN`.
  - Verify all local `<script>`, `<link>`, starter JSON, and runtime GeoJSON/JSON paths referenced by `index.html` and `js/` exist.
  - Validate `game-starters/*.json` schema (lines, stations, transfers, valid station/line IDs, no dangling line references).
  - Verify `js/subway-metro-data.js` county keys match the non-NYC `borough` values present in `geojson/neighborhoods.geojson`.
  - Verify `tools/build_metro_data.py` syntax (`python -m py_compile`).
  - Wire into `npm run validate`.
- **Acceptance:** `npm run validate` exits 0 on a healthy tree and fails loudly if demand dimensions, runtime paths, starter JSONs, or metro county modifiers drift out of sync.

### 11. Low-Risk Cleanup of Debug Logging & File Provenance
- **Files:** `js/subway-files.js` (line 132), `.gitignore`, optional folder layout
- **Actions:**
  - Gate `console.log(N_lines[k]);` (`js/subway-files.js:132`) and `console.log('Connectors v9 loaded...')` (`js/subway-connectors.js:757`) behind `DEBUG_MODE`.
  - Add `tools/census_key.txt`, `.env`, `tools/metro_cache/`, and `.kate-swp` / `*.swp` patterns to `.gitignore`.
  - *Optional:* If separating source/backup data (`data-src/` vs runtime `json/` & `geojson/`), update `tools/build_metro_data.py` and `README.md` together so backup paths remain consistent. Avoid breaking relative paths expected by existing saves or `LaunchSubway.bat`.
- **Acceptance:** Clean browser console during normal play; `.gitignore` prevents accidental key/swap/cache commits.

---

## P2 — Determinism, Connector Architecture & Runtime Performance

### 12. Deterministic Ridership & Automated Scoring/Save-Load Tests
- **Files:** `js/subway-data.js` (line 99–101), `tools/` test harness (e.g., `tools/test-game.js`)
- **Actions:**
  - Remove or gate behind a setting the ±2.5% `Math.random()` noise in `calculate_ridership()` (`js/subway-data.js:100`) so identical networks always produce identical fares and grades.
  - Build a Node-based regression test (no CDN or browser required) covering:
    - Save/load round-trip (`load_game_json` -> `save_game_json` structure, custom lines, connectors, transfers, inactive station cleanup).
    - Exact deterministic ridership, fare, and rating for `game-start-1972.json`, `game-start-2016.json`, `game-start-2025.json`.
    - Zero-station, single-station, station-deletion, and connector-deletion edge cases.
  - Only after hands-on browser playtesting of regional networks, decide whether any fare/rating tuning is actually desired (do not change `alpha`/`beta`/`gamma`/`zeta`/`sigma` without concrete playtest evidence).
- **Acceptance:** `npm test` passes headlessly in Node and catches regressions in save/load, ridership, and edge cases.

### 13. Clean Up Connector & Global State Glue
- **Files:** `js/subway-utils.js` (line 87), `js/subway-connectors.js` (lines 84, 713–789)
- **Actions:**
  - Resolve the duplicate `redraw_all_lines()` definition (consolidate into one canonical function).
  - Replace the 1-second `setInterval(...)` polling loop (`js/subway-connectors.js:713`) and ad-hoc `MutationObserver` with explicit calls at state transitions (startup, line add/delete, game load, Show/Hide toggle).
  - Gradually encapsulate shared mutable game state (`N_stations`, `N_lines`, `N_transfers`, `N_active_line`, `N_demand_station_links`) behind helper functions rather than mutating globals across files.
- **Acceptance:** Zero `setInterval` DOM polling during idle gameplay; connector buttons and Delete Line UI stay synchronized without polling.

### 14. Vendor Frontend Libraries & Optimize Runtime Payload
- **Files:** `index.html`, `js/`, `json/demand.json`, `geojson/neighborhoods.geojson`
- **Actions:**
  - **Dependencies (pick vendoring over CDN+SRI for local/offline reliability):** Vendor the local-friendly static libraries (`jquery`, `jquery-ui`, `leaflet`, `esri-leaflet`, `esri-leaflet-geocoder`, `leaflet-fullscreen`, `font-awesome`) into `vendor/` (or upgrade to modern versions after testing `leaflet-pip`, `leaflet.curve`, `leaflet.polylineoffset`, and `.error()` -> `.fail()` compatibility). Note: Esri geocoding and map tiles remain network services.
  - Remove or gate legacy Google Analytics (`UA-81626013-1` in `index.html:255–258`, Universal Analytics is sunset) and decide whether to keep the Vimeo tutorial iframe (`index.html:67`).
  - Optimize runtime payload (~14.6 MB local data today):
    - Convert `json/demand.json` (11.02 MB text / 2.76M cells, 94% zeros) to a compact binary (`Float32Array` / `Uint16Array` + typed array, ~5.5 MB uncompressed, or sparse/RLE/gzipped ~1–2 MB) and decode into a `Float32Array` in `calculate_ridership()`.
    - Consider simplifying or TopoJSON-packing `geojson/neighborhoods.geojson` (3.57 MB, 2,733 features) and verifying click-time `leafletPip.pointInLayer` responsiveness.
- **Acceptance:** Faster cold load, lower JS heap footprint, and playable locally without relying on aging CDN URLs.

---

## Verification Checklist (Run After P0 & P1)

- [ ] `npm run validate` passes (grid dims `1625×1700`, all runtime files exist, starters valid, county modifiers match neighborhoods).
- [ ] `node --check` passes on all kept `.js` files; `python3 -m py_compile` passes on all kept `.py` files.
- [ ] No hard-coded API keys or DB passwords remain in tracked files (`CENSUS_API_KEY` and Google Maps key handled).
- [ ] Game starts cleanly in a browser with no console errors (including when clicking starter maps immediately or when offline/blocked from Google Maps).
- [ ] Loading `1972`, `2016`, and `2025` starters shows expected active-only ridership (~6.09M / ~6.09M / ~6.19M before determinism) and valid fares/ratings; deleting all stations never shows `NaN` or `Infinity`.
- [ ] Creating, saving, reloading, and deleting custom lines and connectors works without leftover transfers or mismatched buttons.
- [ ] `LaunchSubway.bat` succeeds even when port `8001` is occupied and waits for HTTP readiness before launching the browser.
