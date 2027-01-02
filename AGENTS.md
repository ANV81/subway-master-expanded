# BNS development and release checks

Before requesting review, opening or updating a pull request, run the following
from the repository root on the actual candidate revision:

1. `npm ci --include=dev` to install the versions recorded in
   `package-lock.json`, including jsdom. Do not rely on stale `node_modules`.
2. `npm run validate` for assets, maps, demand data and source syntax.
3. `npm test` for the track-geometry, game/DOM and Drive 3D regression suites.
   Ensure `BNS_CUSTOM_DRIVE_MAP` is unset first.
4. `python3 tools/test-launcher.py` and `python3 tools/test-census-population.py`
   (use `python` on Windows).

GitHub Actions runs these checks on Linux and Windows using Node.js 24 and
Python 3.12. Review both quality-gate checks before merging. Do not report
tests as passing if they were skipped, blocked or failed. Investigate and
repair failures or clearly identify blockers before asking for merge approval.
Running the 3D tests alone does not replace the complete suite.

For changes to routing, track layout, stations, loops or Drive 3D, also run the
optional custom-map regression when an authorized local save is available:
`BNS_CUSTOM_DRIVE_MAP=/path/to/save.json node tools/test-game.js`
(on PowerShell, set the environment variable before running the command and
remove it again afterward). This is an additional check, not a substitute for
the standard game tests. Keep private saves and generated dependency folders
out of commits and CI artifacts; never upload a private custom map to CI.
