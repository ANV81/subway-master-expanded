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

- Rotate the exposed Census key using the owner's account. Removing a key from
  the current tree cannot invalidate it or erase it from prior Git commits.
- The old Google Places key is removed; its owner should revoke or restrict it.
- Verify the batch launcher by double-clicking on Windows; the Python socket and
  HTTP readiness behavior is covered by a portable test.
- A full online Census/LODES regeneration and regional hands-on balancing were
  not required for the current runtime fixes. Scoring stays as calibrated.
- Remote map tiles and address lookup are external services. The browser game
  and local datasets do not require them.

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
