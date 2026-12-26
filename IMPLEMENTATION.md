# Remediation implementation

Work based on repository commit `166187e` (the current checkout containing
`PLAN.md`; the plan's historical base was `258b3d5`).

| Plan item | Implementation |
| --- | --- |
| P0.1 Census credentials | Removed tracked key, env/file lookup, ignored key/cache, clear missing-key instructions and sanitized download errors. Owner must revoke or rotate exposed key. |
| P0.2 Google Maps | Removed external Places key and dependency; added local regional presets. |
| P0.3 inactive stations | Skip inactive demand links, rebuild links idempotently; legacy inactive transfer endpoints discarded. |
| P0.4 zero station/transfer cases | Guard empty demand cells and zero riders/platforms, idempotent deletion and layer cleanup. |
| P0.5 startup | Gate all load/start controls until local assets arrive; visible error on failure and retryable starter loading. |
| P0.6 tooling | Retire stale/broken data scripts, duplicate root tools and CLI; use new browser-script regression test. Metro preview replaces the obsolete demand overlay. |
| P1.7 launcher | Shared Python launcher reserves loopback socket, uses a free port, confirms HTTP 200 and opens browser only when ready. Batch wrapper supports py/python fallback. |
| P1.8 docs | npm start/validate/test/pack-demand, Python requirements and complete setup/pipeline instructions. |
| P1.9 bloat | Remove stale assets, backups not used by generator, prototypes and swap file; ignore local cache. Keep original NYC inputs. |
| P1.10 validation | Validate grid dimensions, cent-unit binary parity, local paths (including CSS), starters, county keys and script syntax. |
| P1.11 hygiene | Ignore local secrets, caches, Python bytecode and swaps. Remove debug logs or gate behind DEBUG_MODE. |
| P2.12 deterministic scoring | Removed random noise, retained scoring constants, added exact regression baselines, save/load, startup, zero/delete and connector tests. |
| P2.13 connector state | Canonical redraw; explicit UI refresh on state transitions; no periodic polling or MutationObserver. Shared ID-indexed arrays and compatible save structure retained. |
| P2.14 dependencies & payload | Vendor static libraries, remove analytics/tutorial embed, local quick jumps, compressed typed grid with JSON fallback. Geographic simplification deferred to avoid changing neighborhood/landmark boundaries without further accuracy testing. |

## Deterministic active-only baseline

| Starter | Average weekday riders | Fare | Rating |
| --- | ---: | ---: | ---: |
| 1972 | 6,286,073.24949 | $2.40 | 89.752522 (B+) |
| 2016 | 6,085,822.91571 | $2.35 | 89.170447 (B+) |
| 2025 | 6,396,987.66434 | $2.47 | 89.055548 (B+) |

Observed values for 1972 and 2025 differ from the plan's approximate pre-fix
figures because deleted stations no longer divide nearby demand. The 2016 result
matches the plan's target. No scoring rescaling was performed. The 1972 starter
contained four inactive endpoints across three transfers; those transfers were
removed, and numeric-string transfer IDs were normalized in all starters.

## Outstanding verification and owner actions

Status as of 2026-12-26, after PR #1 was merged:

- **Pending (Census account owner):** Request and activate a replacement
  [Census API key](https://api.census.gov/data/key_signup.html). Contact
  [Census Data API support](mailto:census.data@census.gov) from the original
  registration email to request invalidation of the exposed key. A signup
  alone does not prove that the previous key was revoked. Do not share keys
  in the repository, issues, chat, or logs. Removing a key from the current
  tree does not invalidate it or erase it from prior Git commits.
- **Complete in this repository (Google Places):** The inherited key and
  Places dependency were removed. The repository owner confirms they do
  not own the original Google Cloud project. Only that project's owner can
  revoke or restrict its key, so that action remains outside our control.
  No replacement Google key is required. Privately notify the upstream
  owner if possible; do not republish the exposed key.
- **Verified (Windows launcher):** The repository owner confirms that
  double-clicking the updated `LaunchSubway.bat` opens the game on Windows.
  The portable launcher test also passed with port 8001 already occupied.
- **Partially verified (fresh data):** Full cached regeneration matched
  the existing game data, and all 17 public source archives were refreshed
  independently and matched the cached inputs. A new authenticated Census
  population download for CT, NJ, NY and PA remains pending. Use the
  isolated verification command in the README with the replacement key.
- **Verified (regional gameplay); tuning deferred:** All six local hubs
  passed browser gameplay tests, including save/reload and deletion. The
  expanded 2016 starter retained its B+ grade. Small isolated networks
  can receive high simulated fares; further balancing is a design decision,
  not a confirmed regression. No scoring constants were changed.
- **Verified at test time (optional services):** A live OpenStreetMap
  tile and Esri reverse-geocoding request each returned HTTP 200 with the
  expected content. The browser game also passed regional tests without
  external services. Availability and service terms remain outside our
  control.

## Follow-up verification details

### Reproducible regional data

The complete generator was run in a separate temporary copy with all 21
cached 2020 Census geography/population and 2023 LODES inputs. No gameplay
files were overwritten.

| Generated asset | Comparison with merged game |
| --- | --- |
| `json/demand.json` | Byte-for-byte match; all 2,762,500 cells identical |
| `json/demand.u32.gz` | Decompressed bytes identical |
| `geojson/neighborhoods.geojson` | Byte-for-byte match; 2,733 features |
| `js/subway-metro-data.js` | Byte-for-byte match; 48 modifiers |
| `tools/demand_metro_preview.png` | Decoded pixels identical |

Differences in compression-library output do not affect decoded data.
Separately, fresh downloads of all 13 public 2020 geographic ZIP archives
and all four public 2023 LODES WAC archives matched the original cache
byte-for-byte (one temporary HTTP 503 on CT LODES succeeded on retry).
The four authenticated 2020 tract population inputs were reused from cache.
Validation and regression tests passed against the regenerated data.

`tools/verify-metro.py` provides a repeatable, non-destructive full online
verification, or `--cached` for an offline reproduction. A different result
requires review; the verifier does not replace any files or change calibration.

### Regional browser playtest

In an offline Chromium session, each local hub was tested by placing
five synthetic stations on a simple north-south corridor. Correct local
county labels, positive ridership, exact score after save/reload, and
deletion back to zero fare were confirmed. There were no external requests
or console errors.

| Hub | Simulated weekday riders | Simulated fare | Grade |
| --- | ---: | ---: | --- |
| New York City | 45,166 | $1.84 | F |
| Newark | 10,908 | $31.59 | F |
| Hempstead | 17,112 | $12.83 | F |
| White Plains | 11,537 | $28.24 | F |
| Stamford | 16,312 | $14.12 | F |
| Philadelphia | 32,365 | $3.59 | F |

These sparse, synthetic test networks are not realistic transit networks
or predictions of real-world fares. High simulated fares indicate the
existing citywide scoring calibration deserves separate review if small
standalone regional networks are intended to be competitive.

A second test added five independent five-station corridors to the 2016
starter in the five hubs outside New York City:

| Metric | 2016 starter | With 25 added stations |
| --- | ---: | ---: |
| Stations | 462 | 487 |
| Simulated weekday riders | 6,085,823 | 6,174,058 |
| Simulated fare | $2.35 | $2.44 |
| Rating | 89.170447 (B+) | 88.503440 (B+) |

The expanded save reloaded with the same score. The original scoring
constants and datasets remain unchanged. Broader route design and regional
balance tuning are not claimed complete.

## Verification results

- `npm run validate`: passed (2,762,500 grid cells, packed parity, 2,733 neighborhood features, 48 regional modifiers, three starters and JavaScript/Python syntax).
- `npm test`: passed (including exact active-only score baselines, round trips,
  startup failure, blank/out-of-grid scoring, transfer cleanup and connectors).
- `python3 tools/test-launcher.py`: passed with port 8001 occupied.
- Census key resolver: isolated environment/file precedence and missing-key
  message passed using dummy keys only.
- Chromium: all three starter buttons, immediate pre-readiness click, actual
  save/download and file upload, offline station creation and deletion passed.
  With online services disabled, there were no external requests or console
  errors. The offline basemap is blank by design.
- Canonical grid was preserved byte-for-byte. Packed grid is about 736 KB versus
  11.02 MB of canonical JSON, a roughly 93% smaller startup download. The data
  is not 94% zeros as estimated in the plan: the original source has about 62%
  nonzero cells. The cent-unit encoding preserves every original value.
