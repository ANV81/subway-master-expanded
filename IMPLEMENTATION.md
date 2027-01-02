# Remediation implementation

Remediation work began at repository commit `166187e` (containing `PLAN.md`;
the plan's historical base was `258b3d5`). This report also records subsequent
feature development and verification through merged PR #11 (`5a0556a`),
reviewed on 2026-12-27.

| Plan item | Implementation |
| --- | --- |
| P0.1 Census credentials | Removed tracked key, env/file lookup, ignored key/cache, clear missing-key instructions and sanitized download errors. Replacement activated and old key invalidation confirmed by the repository owner. |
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

## Remediation closure and remaining considerations

Status as of 2026-12-27: PRs #1 and #2 are merged and all remediation
verification and owner actions within the repository owner's control are
complete. Subsequent feature PRs #3 through #11 are also merged.

- **Complete (Census account owner):** The repository owner confirmed that
  the replacement Census API key was activated and that Census confirmed
  invalidation of the previously exposed key. This is an owner-reported
  account confirmation, not an independently authenticated account check.
  Do not share keys in the repository, issues, chat, or logs. The previously
  exposed value may still exist in historical commits; no Git history was
  rewritten.
- **Complete in this repository (Google Places):** The inherited key and
  Places dependency were removed. The repository owner confirms they do
  not own the original Google Cloud project. Only that project's owner can
  revoke or restrict its key, so that action remains outside our control.
  No replacement Google key is required. Privately notify the upstream
  owner if possible; do not republish the exposed key.
- **Verified (Windows launcher):** The repository owner confirms that
  double-clicking the updated `LaunchSubway.bat` opens the game on Windows.
  The portable launcher test also passed with port 8001 already occupied.
- **Verified (fresh data):** The repository owner confirmed that the full
  online Census/LODES verification with the activated replacement key
  passed and all five generated outputs matched. Earlier independent
  cached regeneration and live comparison of all 17 public source
  archives also passed. The fresh authenticated run is owner-reported;
  no key or private account access was needed for this report.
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
The four authenticated 2020 tract population inputs were reused from cache
for this initial independent run. Validation and regression tests passed
against the regenerated data. After PR #2 was merged, the repository owner
confirmed a successful fresh authenticated run using the replacement key,
with all five generated outputs matching.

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

## Subsequent development: trip tracing

PRs #3–#11 added and refined the trip-tracing feature without changing the
remediation scoring constants or regional datasets. The implementation is
in `js/subway-trip-trace.js`, with UI markup/styles and network-change hooks
in the existing runtime. Routes are calculated from the active drawn
network, including custom lines, connectors and explicit pedestrian
transfers; skipped express stations cannot be used for boarding. Route
selection balances distance and transfer/walking penalties rather than
using real-world timetables or ETAs.

| Merged PR | Change |
| --- | --- |
| [#3](https://github.com/ANV81/subway-master-expanded/pull/3) | Trip planner with station selection, itinerary, animated route trace, playback controls and no-route handling. |
| [#4](https://github.com/ANV81/subway-master-expanded/pull/4) | Follow-camera mode centers the marker at the current zoom; dragging releases follow. |
| [#5](https://github.com/ANV81/subway-master-expanded/pull/5) | Zoom-aware animation pacing and reverse-trip control. |
| [#6](https://github.com/ANV81/subway-master-expanded/pull/6) | Route-colored train bullets using service names and colors, including custom lines. |
| [#7](https://github.com/ANV81/subway-master-expanded/pull/7) | One-second dwell at intermediate served train stops, independent of speed and zoom; paused playback freezes dwell. |
| [#8](https://github.com/ANV81/subway-master-expanded/pull/8) | Pedestrian transfer indicator renamed from WALK to XFER. |
| [#9](https://github.com/ANV81/subway-master-expanded/pull/9) | Adjustable travel speed from 0.25× to 4× (default 1×), preserved for replay, reverse and new trips. |
| [#10](https://github.com/ANV81/subway-master-expanded/pull/10) | Next Stop announcements, served-stop and transfer-endpoint updates, stopped and arrived states. |
| [#11](https://github.com/ANV81/subway-master-expanded/pull/11) | Preserve current zoom on reverse trips and rerunning the same trip, including when camera follow is disabled. New overview trips still fit their route. |

The trace is read-only with respect to saved game data, ridership and
ratings. Network edits clear stale trace results. Reduced-motion users can
start playback manually. Tests cover route selection, disconnected networks,
custom service/transfer bullets, skipped express stations, one-second dwells,
next-stop updates, speed changes, pause/resume, follow-camera behavior,
reverse/replay zoom retention, save invariance and network-change cleanup.

### End-to-end service tracing

Added a separate Entire line / connector mode alongside between-stations routing.
The selected service's ordered station list and drawn track geometry determine
the full run in either direction; the journey planner cannot substitute a
shortcut, transfer or parallel service. Only connected services with at least
two served stations are selectable. Existing train bullets, dwell, next-stop,
speed, camera, replay and reverse controls also apply. This feature does not
modify saved network data. Automated tests cover all complete 2025 starter
services, express versus local routes, custom lines/connectors, reverse
direction, incomplete/empty services and save invariance. Both `npm test` and
`npm run validate` passed. An offline Chromium test verified the A service's
37-station sequence, reversal at zoom 17, arrival at the AirTrain JFK-Archer
connector terminal, and switching back to between-stations tracing.

### Regional route categories and Edit Line

PR #14 introduced persistent route metadata. Route categories remain
`subway`, `commuter_rail`, `light_rail`, `airtrain` and `unassigned`.
The follow-up removes name/symbol inference and the main-screen category
editor in favor of an **Edit Line** management panel. Built-in categories
are explicitly defined. Historically, untyped legacy and newly created
custom lines defaulted to Unassigned; previously saved assignments remained
intact. See the later required-category update for current behavior.

The Edit Line panel is restricted to user-created main lines. It edits display
labels, background and text colors, and categories. The original line name
appears in the selector only, with no name input; direct attempts to rename a
line are still rejected. All
connectors, including custom connectors, inherit their parent's appearance and
category and are excluded from the editor. Names and connector parent
references are never rewritten. The action is hidden when no custom main
line exists. The line-management actions display Add Custom Line, Add Line
Connector, Edit Line, then Delete Line; the open edit form stays beneath
its button. Built-in attributes, internal IDs, station sequences, service
roles and connector parents remain locked. Route buttons and deletion now use
stable IDs instead of display text. The current automatic bullet shape rule remains; no shape control is
exposed. Colors update track color groups, station popups, diagram and trace
labels without changing scoring or served station sequences. The optional
`appearance_customized` marker remains supported for built-in appearance edits
saved by prior versions, without applying obsolete palettes in historical starter maps.

New custom main-line bullets must be unique by visible label and background
hex color. The shared conflict check protects creation and edits before any
state mutation, ignores connectors and unused slots, compares decoded display
text with normalized whitespace, and compares hex colors case-insensitively.
Text color and shape do not distinguish an otherwise identical bullet. The
stored route name must still be unique at creation; labels are independently
editable. Existing built-in and saved duplicates are preserved, and edits
that keep a legacy duplicate's existing bullet identity remain allowed.

Station info popups also group bullets by that visible identity, including
independent legacy/built-in routes and inherited connectors. The group
retains all served route IDs; clicking the bullet still removes only the
selected route if served (otherwise the first listed service), as identified
by the tooltip. Different background colors stay separate. Popup content is
refreshed in place on build, removal and edits rather than appending/removing
individual bullet DOM elements, so the open popup stays deduplicated. Route
diagram and route-selection grouping are unchanged.

Regression tests verify duplicate-bullet rejection in Add Custom Line and
Edit Line, same-label/different-color creation and edits, same-color/different-
label services, connector inheritance and legacy duplicate preservation,
popup grouping across independent services, live popup refresh on build and
single-service removal, manual-only categorization, preview versus commit,
built-in exclusion and preserved historical edits, duplicate-label selection,
absence of a name input, immutable line and connector names,
connector inheritance, explicit appearance save/reload, deletion and original
starter scores. Both `npm test` and `npm run validate` passed.

### Future trip-planner improvements (not yet implemented)

- Add routing preferences: fastest estimated journey, shortest distance,
  fewest transfers, least walking, and preferred services.
- Estimate travel time using per-service/segment speeds, station dwell and
  transfer/walking/waiting times, rather than geographical cost alone.
- Consider service schedules, frequencies, directional restrictions and
  disruptions as later simulation enhancements. Keep the current planner and
  full-service tracing usable without schedules.

### Startup map retirement

The 1972, 2016 and 2025 examples and the disabled 1963 option are no longer
available in the new-game menu. The only current new-game option is Start from
scratch, with the existing regional hub selector as an alternative starting
location for the same empty network. Loading and saving JSON files remain
unchanged. The three former example JSONs live under
`tools/test-fixtures/legacy-starters/`, not `game-starters/`, to preserve
historical scoring, save compatibility and trip-trace regression coverage.
Validation now permits zero bundled starting maps. A new bundled starter can
be introduced by placing the replacement JSON in `game-starters/` and adding
a startup choice with its `data-starter-file` path after the base-game changes.

Verification on 2026-12-27: `npm run validate`, `npm test`, and
`python3 tools/test-launcher.py` all passed against the proposed source and
verified repository assets. All three historical score baselines were unchanged.
No additional interactive browser playtest was performed.

### Built-in route retirement

New games no longer define BQX (28), MJ (41), AirTrain JFK-Connectors (45)
or TriboroRX (46) as built-in services. Their slots are reserved and empty,
leaving all remaining built-in and user-created route IDs unchanged.
A-Euclid (42), 5-Nereid (48), AirTrain JFK-Howard (43) and AirTrain
JFK-Archer (44) remain built-in connectors.

The loader restores actually used retired routes from older saves only, at
their original IDs as custom routes. A saved connector can also require its
retired parent to be restored; explicit restoration metadata preserves
previously restored routes even when temporarily empty. The ordinary edit,
delete, connector and trip controls work for these restored routes. An
unused historical default is skipped, and a deleted retired route is not
recreated. This preserves the existing legacy scoring regressions without
adding old services to new games.

Verification: data validation, all game regression tests (including all three
legacy scoring baselines), and launcher readiness passed. A Chromium headless
smoke test also passed: blank startup with 45 routes, selection of A-Euclid and
5-Nereid, the four remaining connector buttons, JSON download, load of the 2025
legacy fixture, restoration of occupied retired routes as custom services, and
reload of the blank save, with no page errors. Manual desktop playtesting was
not performed.

### Built-in palette regrouping

M (ID 9) changed from brown to orange, H (ID 37) from orange to blue,
and V (ID 39) from turquoise to orange. The default rendering groups and
the sidebar button groups were updated together; the existing service IDs,
categories, labels and Show Additional Lines visibility are unchanged.
Standard older saves adopt the current default palette, while explicitly
saved legacy appearance overrides continue to be honored.

Verification: data validation, all game regressions (including historical
score baselines and new palette/group, save/reload and trace-bullet tests),
and the launcher test passed. Headless Chromium also verified actual
sidebar color and grouping, retained visibility, route selection, save/load
migration, SVG track strokes and shared orange-track offsets without page
errors. Online map services were disabled for this smoke test.

## Subway-only OMNY fare calibration

The fare model now uses active station-to-route memberships with effective
category `subway` (Subway / Rapid Transit), including connectors whose parent
is a subway route. Commuter rail, light rail, AirTrain and unassigned services
are excluded. Station-level demand and the all-mode rating formula are
unchanged. To estimate subway ridership at a mixed-mode station, allocate
the station's riders in the ratio of subway memberships to all valid serving
route memberships. This is a transparent approximation, not route-specific
passenger simulation. Separate modes may still affect subway demand indirectly
through the existing shared demand catchments and station ridership model.

The fixed reference from the shipped 2027 map is 772 subway memberships and
6,234,695.716228558 estimated subway weekday riders. The fare is $3.00 times
the square of the current subway memberships-per-rider ratio divided by the
reference ratio. A network without subway memberships or subway ridership
shows $0.00 without zeroing out all-mode ridership or rating. Editing the route
category updates its connectors and the fare immediately; save-file schema
and the 2027 starter content are unchanged.

| Map | Previous fare | Subway-only fare |
| --- | ---: | ---: |
| 1972 legacy fixture | $2.40 | $3.13 |
| 2016 legacy fixture | $2.35 | $2.98 |
| 2025 legacy fixture | $2.47 | $3.07 |
| 2027 starter | $2.48 | $3.00 |

All-mode weekday rider totals and numerical ratings for the three legacy
fixtures and the 2027 starter remain unchanged. The earlier fare observations
in this document are historical, not expectations for the new calibration.

Verification: `npm test` (including the actual dashboard, shared-station
allocation, isolated non-subway service, category edits, connector inheritance,
no-subway and round-trip assertions), `npm run validate`, and
`python3 tools/test-launcher.py` all passed. The game test runs the actual
browser script sequence in jsdom; a separate live desktop browser playtest
was not performed.

## Required route categories and legacy saves

The Add Custom Line and Edit Line forms expose only Subway / Rapid Transit,
Commuter Rail, Light Rail and AirTrain. New lines begin with a disabled blank
category prompt and cannot be created without an explicit valid choice. The
category setter and edit validation also reject requests to assign the old
`unassigned` value, without otherwise changing the route.

The stored `unassigned` sentinel remains valid for compatibility only.
An old custom line with a missing, invalid or explicitly unassigned category
loads without inference or mandatory conversion. Such routes are displayed as
Needs category and remain operational, with their save data, station service
and parent/connector relationships preserved. The player can use Edit Line
on the main route to choose a real category; connectors immediately inherit
it, and the assignment is persisted on the next save. All old unresolved
routes can be left untouched until the player is ready to edit them.

The all-mode ridership and rating formulas are unchanged. A legacy
unclassified route remains excluded from the subway-only OMNY fare until
categorized as Subway / Rapid Transit. The existing 2027 starter calibration
and data format are unchanged. README.md includes player-facing instructions
for older saves.

Verification: `npm test`, `npm run validate` and
`python3 tools/test-launcher.py` passed. Tests include the four selectable
categories in both forms, rejection of blank and invalid creation or edit
requests, missing/invalid/explicit-unassigned legacy data, selective
classification through the actual edit controls, inherited connector
categories, and save/reload. All four map score baselines are unchanged.
The tests run the browser scripts in jsdom; no separate live desktop browser
playtest was performed.

## Diamond express routes

Add Express Route creates a custom main service with a new line ID, the source
line's current label, colors and category, and diamond bullet CSS. The source
must be a non-connector main line with an assigned category and a one- or
two-character display label. A new express has no stops, an independent stable
name (`<source name> Express`), and normal custom line editing/deletion. The
source service is not mutated, and subsequent editing of either service is
independent. Existing connector inheritance also works for diamond parents.

The stored CSS class preserves the diamond in the existing save format, with
no migration of line IDs or saved routes. Visible bullet equality distinguishes
diamond from regular shapes but still deduplicates matching ordinary bullets
and inherited connectors. Selectors, station popups (including Build), route
diagrams, edit previews and the animated trace use the diamond class. Express
routes use the existing geometry and routing logic, so only assigned stations
are served stops; there is no implicit stop-skipping or speed adjustment.

Verification: the complete jsdom regression suite passed, including new
express creation, duplicate rejection, independent stops, popup and diagram
rendering, trip trace, connector inheritance, editing, save/reload and deletion
tests. All four map score baselines remained identical. Data validation and
launcher readiness passed locally; JSON demand was reconstructed from the
byte-verified packed demand asset for this checkout. A headless Chromium
playtest confirmed creation, selection and both shapes inside the same station
popup with no page errors. No GitHub changes were uploaded in this review.

## Verification results

The verification results below refer to the earlier implementation, before
the starter map retirement.

On 2026-12-27, the three automated checks were rerun successfully against
the exact merged PR #11 tree (`5a0556a`): `npm run validate`, `npm test` (including the
new trip-trace regression coverage), and `python3 tools/test-launcher.py`
(occupied-port fallback and HTTP readiness). All three deterministic starter
scores remained identical to the remediation baselines. Historical browser
and data reproduction results are retained below; no new hands-on browser
playtest or independent authenticated Census run was performed for this
report update.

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

## Unlimited line connectors

The original 48 connector slots (IDs 49–96) remain reserved for legacy saves.
When all are occupied, connector creation appends a Line using the normal ID
generator rather than rejecting creation. Explicit connector metadata marks
new connectors at any custom route ID; legacy name-based inference stays
restricted to the old ID range. Button rebuild and synchronization scan the
full route array. Existing route IDs, save format, and inherited appearances
and categories are unchanged. Browser resources, rather than a fixed connector
count, determine practical network size.

Regression coverage fills all 48 legacy slots, creates additional connectors
interleaved with custom main lines, and verifies selector rebuild, parent
inheritance, station membership, trip tracing, reload, and cascading deletion.
The complete game regression suite passed.

## Extended shared-track drawing

Shared track geometry no longer has an eight-station-interval search limit
for related or same-mode services. Each consecutive pair of authored stops
can borrow intermediate drawing points from another service that serves both
endpoints, in either direction. The draw map is regenerated from the
authored station lists, never from saved derived geometry.

A parent and its connectors (including express variants) take precedence
over independent routes, then same-color same-mode routes. A related service
may refine a matching ordered path with more intermediate points. Route ID
order resolves equally plausible independent candidates deterministically.
The inferred stretch cannot include another served stop out of order, an
inactive station, or a previously used drawing point. Different-mode,
unrelated routes retain only the pre-existing short-stretch fallback, so a
long commuter-rail express does not inadvertently wind through a light-rail
line that happens to share two interchange stations. A genuine branch with
its own intermediate stations stays separate. If multiple possible
alignments have only the same endpoints, the existing data format cannot
represent an explicit alignment choice; inference remains deterministic.

Parallel track offsets now use actual adjacent drawing points, rather than
simply checking membership at both endpoints. On a station edit, all
lightweight draw maps are regenerated to detect changes anywhere along a
long corridor; only affected services and their shared tracks are rendered
again. Existing saved files, station assignments, ridership/fare logic and
trip tracing stop semantics are unchanged.

Verification: the full npm game regression suite passed, including 2027 and
legacy scoring baselines. Added regression coverage for a 14-stop skip,
reverse alignment, independent same-mode services, competing branches,
cross-mode detour avoidance, actual curve/offset equality, selective versus
full redraw, station creation/deletion and assignment/removal, nonboarding
pass-through stations, and save/reload. A separate local test on a copy of
a previously supplied 1,316-active-station map simulated the described
Harlem Line stopping pattern: Fordham Plaza to White Plains Station
traversed all 11 intervening local stations on 12 geometrically matching
track segments without adding stops. This was headless DOM verification,
not a hands-on Windows/browser playtest.

## Inherited shared-track geometry

The long-stretch fix selected a reference from its authored stop list, but
that reference could itself have skipped stations. The resulting partial
geometry separated the express parent from its connector or independent
same-mode services. The first drawing pass now records the chosen reference
for each served-station pair. A second, synchronous refinement phase borrows
the reference's resolved drawing path, including points it inherited from
other services. Each refinement preserves ordered existing anchors, avoids
inactive or repeated stations, and adds only new points; dependencies can
therefore converge without recursion or route processing order dependence.

Related services can inherit their chosen reference's full drawing path.
Unrelated same-mode refinements also must fit the original anchor sections
geographically: a perpendicular distance tolerance of 100 meters or 15% of
the anchor distance, whichever is greater, and a path-length limit of 125%
of that distance plus 100 meters. These are conservative heuristics for
newly inherited detail, not limits on the number of stops; the original
reference selection is unchanged. A conspicuous detour is not propagated
and previously supported short cross-mode drawing is not extended through a
new reference chain. Authored stops, station IDs and categories, explicit
transfers, rider/fare calculations and save format remain unchanged. Manual
alignment overrides are an optional separate layer for genuinely ambiguous
corridors, described below.

Every redraw regenerates the network's lightweight derived maps before
updating affected track controls, so donor edits propagate through
multiple reference levels, including when reversed. Existing saved maps
do not need conversion. Verification: full npm regression suite passed
including the 2027/legacy scoring baselines, long shared stretches,
multi-level independent and related inheritance, reverse service geometry,
branch/detour and cross-mode protection, station insertion and removal,
parallel offsets, served-only routing and canonical save/reload. The
previously supplied custom map was also tested locally using the game's
headless renderer: all nine affected LIRR services/variants share the
same centerline through their common section (11 segments for Jamaica
to Hicksville and 8 for Jamaica to Mineola), and their authored station
lists were unchanged. This was not a hands-on Windows playtest.


### Manual track alignment: Follow Existing Tracks

The additional-options menu now includes **Follow Existing Tracks**. Choose
any active service with at least two stations (including built-in routes,
custom lines, express variants and connectors), then choose two anchors from
its automatic drawing path. Select the anchors by name or use **Pick on map**.
An anchor may be a served stop or an inherited pass-through station.

* **Follow existing route**: choose another service whose displayed path
  contains both anchors. The selected section uses that route's resolved
  drawing points, including its own manual waypoints, in the correct travel
  direction. Explicit followers update whenever their reference is changed.
* **Draw custom path**: click empty map space in order from the first anchor
  to the last to add invisible geometry-only waypoints. Undo or clear draft
  points as needed, review the dashed preview (a guide, not the exact final
  averaged spline), and apply. A zero-waypoint custom path bypasses all
  inherited intermediate points between the anchors.
* **Saved sections**: Edit reloads an override for changes using the same
  anchors; Remove restores automatic inheritance for that section. Adjacent
  sections can share an anchor but cannot overlap. Service stops cannot be
  removed or reordered by an override. Circular references are rejected.
* In the user's Queens Boulevard layout, select E from Queens Plaza to
  Jackson Hts - Roosevelt Av, draw the desired express alignment, then
  select F between the same anchors and follow E. G/R retain their local
  geometry. The separate drawing follows the custom waypoints without
  adding stations, transfers, passenger demand, or boarding events.

Only explicit followers inherit a manual override; other routes continue to
use the automatic engine. Waypoints are keyed by coordinates and resolved
after automatic inheritance, with ordinary shared-edge bundling and curve
control averaging. Animated trip tracing includes the geometry-only segments
but its passenger graph still includes only served stations and transfers.
The optional per-line `track_alignments` field persists anchors, waypoints
or the selected reference in the saved game. Legacy saves need no migration.
If an anchor or reference disappears, the affected section falls back to
automatic alignment with a visible warning; deleted reference IDs are
invalidated so a recycled slot cannot silently change the intended route.

First-version scope: anchors must already be stations on the automatic
drawing path (served or pass-through). Arbitrary mid-block waypoints shape
the curve, but are not selectable shared junctions or automatic snap points.
This feature does not load real-world track geometry or modify timetable
or service-stop data. Use a copy of an existing save when evaluating it.

Verification: the full npm regression suite passed, including manual waypoint
entry and undo, reverse reference alignment, shared curve control points,
served-only routing, failed/circular overrides, editing and removing saved
sections, reference invalidation, and canonical save/reload. A local test on
a copy of the user's earlier 1,316-station save confirmed E/F geometry
matched on Queens Plaza to Jackson Heights, G/R paths were unchanged, and
station records, scoring and save/reload were preserved. Illustrative
waypoint positions were used, not a surveyed real-world track alignment.
Interactive visual testing in the user's Windows installation remains open.

### Follow and branch: independent reference junctions

The track alignment editor now offers a third mode, **Follow and branch**.
The existing From and To selectors still define the target service's section
to replace. Select a reference route, then independently choose **Join at**
and **Leave at** from that route's displayed real stations or pass-through
station anchors. Neither reference junction has to appear on the target
service's automatic drawing map. Use the dropdowns or **Pick on map** for
either junction. A shared target/reference anchor is automatically selected
when possible. Cyan rings in the dashed preview mark the reference junctions.

The replacement consists of an approach from the target's From anchor to the
reference join station, the actual shared reference path (in either direction),
and an exit from the reference leave station to the target's To anchor.
Where anchors coincide no extra connector is necessary. Otherwise the
connectors are direct curves by default. Use the Shape selector to add optional
geometry-only waypoints in travel order on either connector; undo and clear
operate on the selected connector only. Edit reloads both junctions and both
waypoint lists; Remove restores automatic geometry.

Example configurations for the previously supplied custom map:

| Service | From | To | Reference | Join at | Leave at |
| --- | --- | --- | --- | --- | --- |
| Belmont Branch | Jamaica | Belmont Park | Hempstead Branch | Jamaica | Queens Village |
| New Haven Line | Fordham Plaza | Mt Vernon East | Harlem Line-NWP | Fordham Plaza | Woodlawn |

The first configuration shares Jamaica, Hollis and Queens Village before
leaving the reference; the second shares Fordham Plaza, Botanical Garden,
Williams Bridge and Woodlawn. None of those inherited points are added to
the target's service stops. An exit waypoint may refine the bend just beyond
the junction; exact shared-edge bundling ends at the chosen station anchor.
Arbitrary mid-block snap junctions are still outside this version's scope.

The optional existing follow-lock schema now also accepts paired integer
`reference_from` and `reference_to` station IDs and `entry_waypoints` /
`exit_waypoints` arrays. Legacy follow and custom locks remain unchanged and
load without migration. Reference dependencies, shared-edge curves,
served-stop validation, warning/fallback, and trip tracing reuse the existing
alignment machinery. Deleting a junction or losing it from the reference
path falls back to automatic alignment with a visible warning.

Verification: full npm regression suite passed, including map picking for
off-target junctions, both independent approach and exit, reversed service
order, waypoint undo/clear, editing, canonical save/load, no boarding at
pass-through stations, invalid and circular references, and deleted junction
fallback. Both example branches were also tested on a local copy of the
user's earlier 1,316-station saved network: exact shared drawing edges,
unchanged donor paths, station records, scoring and save/reload. Interactive
Windows visual testing remains open; no user save data is included in the
patch.

### Chain multiple routes: multiple reference corridors in one service section

Previously each alignment lock replaced one interval of the target's automatic
drawing map. Two Follow and branch locks on the same interval replaced each
other, even if the user wanted to follow both reference routes sequentially.
The editor now offers **Chain multiple routes** as a fourth alignment mode.

Choose the target service's From and To anchors, then build a reference
sequence in travel order. Select each reference route and independently pick
its **Join at** and **Leave at** stations. Use **Add after** or **Insert before**
to add another reference, click a reference row to edit it, or Remove reference
to delete it. The **Shape gap** dropdown lists the connectors between the
reference sections and their target anchors. Any selected gap can be shaped
with map-click waypoints, Undo and Clear. A gap with no waypoints is a direct
curve. Identical adjacent anchors do not require a connector and are emitted
once. Inserting or removing a reference resets the split or merged gap;
unrelated gaps retain their waypoints.

An existing saved Follow existing route or Follow and branch section has an
**Extend as chain** button. This converts it to a draft containing its same
reference and junctions (and any existing approach/exit waypoints). Add a
reference before or after it, shape the resulting gap, then Apply alignment.
The completed chain replaces the old section atomically; references inside it
do not compete or overwrite each other. Edit and Remove remain available for
the completed chain. Only the target service's authored stop list controls
passenger stops.

Example in the user's earlier custom network (Y, X, V-LightBlue):

| Field | Value |
| --- | --- |
| Edit service | Y |
| From | Astoria - Ditmars Blvd |
| To | 3 Av - 149 St |
| Reference 1 | X, join Astoria - Ditmars Blvd, leave Randall's Island |
| Reference 2 | V-LightBlue, join 3 Av - 138 St, leave 3 Av - 149 St |
| Shape gap | Randall's Island to 3 Av - 138 St |

The resulting Y path shares X through 21 St - Astoria Park and Randall's
Island, uses the new connector curve, and then shares V-LightBlue through
3 Av - 138 St to 3 Av - 149 St. Only Astoria - Ditmars Blvd and 3 Av - 149 St
are the target's served endpoints for that section.

The new optional per-line lock shape uses `mode: "chain"`, ordered
`sections` containing reference ID/name and both reference junctions, and
`connectors`, a list of geometry-only waypoint arrays (one more than the
number of sections). Existing follow, branch and custom locks are unchanged.
All references participate in dependency resolution, cycle checks and
reference invalidation. An invalid reference, missing junction or invalid
combined path rejects the new chain or falls back atomically for a saved
chain, with the existing warning. Shared-edge bundling, station records,
served-only routing and trip tracing continue to use the resolved drawing map.
Use the updated game to reopen saves containing chain locks. Precise mid-block
shared-track junction snapping remains outside this feature's scope.

Verification: full npm regression suite passed, including converting an
existing single-reference lock, prepending/appending/removing references,
two- and three-stage chains, shared adjacent anchors, reversed donor and
follower direction, gap waypoint undo/clear/edit, canonical save/reload,
served-only routing, duplicate/circular-path rejection, reference invalidation
and atomic fallback. The Y/X/V-LightBlue example was tested on a local copy of
the user's earlier 1,316-station saved network using an illustrative gap
waypoint. It preserved the exact shared drawing edges, donor paths, station
records, scores and save/reload. Interactive Windows visual testing remains
open; no user save data is included in the patch.

## Universal loop and explicit travel paths

The route model now separates a unique passenger-stop set/order
(`line.stations`) from an optional ordered travel itinerary
(`line.loop_path = {direction, points}`). Points are station IDs or validated
geometry-only coordinates, resolved through the existing virtual track
point registry during redraw. A travel path begins and ends at a served
station, includes all assigned stops, and allows repeated stations, virtual
junctions, and physical edges. A circle is simply an itinerary whose first
and last points coincide. A balloon adds a repeated junction and reversed
stem; multiple circuits, double-ended balloons, distinct entry/exit points,
and figure-eights require no special schema. The saved `draw_map` remains
derived and is rebuilt, not trusted on load. Older saves have no loop field.

### Rendering and routing

- Explicit paths supersede automatic and manual geometry on their own line;
  previous alignment locks are preserved and reactivated when the explicit
  path is cleared. Ordinary manual followers may resolve explicit reference
  paths; automatic inference avoids using the unique stop list of an
  explicit itinerary as though it were a linear corridor.
- Edge lookup is occurrence-aware. Physical edges are drawn once per
  service, with the same track object reused for repeated traversals and a
  per-occurrence reversal flag for trace interpolation. Control-point
  averaging recognizes the actual adjacent edge even when its endpoints
  recur. Circular spline seams use the neighbor on each side of the seam.
- Stop occurrences are derived from the travel path and the unique
  membership. Terminal bullets depend on actual visits/turnaround topology,
  not the first and last unique station. A pure circle has no terminal.
  A balloon's sole terminal still displays the terminal shape. Optional
  `loop_path.terminals` designates additional operational turnarounds on
  a directional split (such as Newark Broad Street), without changing
  the actual travel edges or unique station membership.
- Both trip routing and entire-service playback use occurrence-ordered
  served-stop edges, including closing legs, pass-through geometry, and
  repeated approach stops. Forward-only/reverse-only paths enforce that
  direction in the journey graph and service picker. Closed routes can
  start at any served station, do one lap, or repeat with a normal dwell at
  the wrap. Open routes retain the original end-to-end playback.
- New station insertion subdivides all occurrences of the nearest explicit
  physical edge and any matching edge of other explicit itineraries, not
  their stop memberships. Removing a stop preserves pass-through geometry;
  deleting the physical station converts its itinerary occurrences to
  geometry-only coordinates. When necessary, the itinerary is trimmed or
  rotated to start/end at remaining served stops, or cleared if invalid.

### Editor and limitations

The loop panel intercepts map clicks while open. Map clicks and reference
section copies insert visits after the selected occurrence; the reference
picker distinguishes repeat occurrences and permits the alternate arc
across a closed itinerary's storage seam. Splitting/moving a point updates
all repeated instances of the selected edge/junction in the active draft.
The loop editor validates before applying, and does not modify passenger
station membership. A copied section is a snapshot of reference point IDs
and coordinates, not a persistent dependency; moving a track point edits
the selected itinerary, not every other service's geometry. Shared-edge
bundling follows exact adjacent point identities. Different geometric
crossings are not transfer nodes. Direction describes the complete
itinerary and its reverse, not individual switch signaling or a timetable.

Regression tests cover the actual editor and map-click flow, circles,
station and track-only balloons, repeated physical stem segments,
double-ended and figure-eight routes, shared/express corridors, alternate
arcs, independent entry/exit, one-way graph restrictions, continuous
playback and start rotation, station insertion/removal, invalid path saves,
restore automatic routing, and save/reload. Existing starter-score and
manual-alignment tests are retained.

### Track alignment picker and reference selection

The alignment editor lists reference routes with at least two distinct active
stations before target anchors are selected. Follow mode groups routes by
whether their drawing path contains both anchors, keeps the selected reference
when possible, and explains incompatible references rather than hiding them.
Follow and branch and Chain multiple routes can choose reference junctions
independently of passenger stops. Map picker buttons reflect their available
anchors and active state, and the active button can cancel picking.

Preview geometry is noninteractive in the bundled Leaflet 1.0 release
candidate, including explicit SVG hit-target removal. Station picks stop
Leaflet's own event propagation as well as native DOM bubbling; the same
click must never insert a connector waypoint. Applying a draft retains its
waypoints for further edits. A saved Loop / Travel Path takes precedence over
track alignments and is identified in the editor; its automatic route must be
restored in the travel path editor before applying a track lock.

Regression tests dispatch DOM clicks through actual Leaflet SVG station
markers and assert that preview overlays are not registered as interactive
targets. They test reference-first selection, incompatible references,
cancellation, off-service junctions, repeated picks under a preview, continued
editing, all four alignment modes, editor isolation, and save/reload.


### Individual walking-transfer removal

The classic station sign and route bullets are unchanged. A Remove Transfer
button appears alongside the existing station controls only if the station has
walking transfers. It toggles a collapsed list of explicit destinations, with
served route names and a separate Remove button for each link. Closing the popup
or removing a link collapses the list. The control identifies
the link by both numeric station IDs, not by display name. Removing it clears
the Leaflet layer and the bidirectional graph edge, refreshes both endpoint
popups and the active route diagram, and cancels any pending add-transfer
selection. Station and service membership, demand data and other transfer
links remain unchanged. Existing save serialization persists only the
remaining transfers. Adding links, renaming endpoints and deleting stations
refresh the affected popup entries without introducing a separate transfer
data store.

### Network-wide alignment maintenance

The Follow Existing Tracks panel includes an Alignment maintenance submenu
which opens automatically when the resolver reports warnings. It enumerates
the saved sections with nonempty resolver status across all services, even
services with too few stops to appear in the normal editor. Each entry displays
its service, target anchors, reference (or custom path), and the fallback reason.
Review opens the saved section in the existing editor when possible.

Remove deletes exactly the indicated stale lock. Remove all stale first
requires explicit confirmation, then deletes only the still-warning lock
objects in that snapshot and rebuilds tracks once. Recalculation invalidates
a pending confirmation. Valid locks, station membership, transfers, and
explicit travel paths are not removed. Any warnings newly discovered during
the rebuild remain visible for review instead of being recursively deleted.
The warning count and saved sections update immediately. The existing save
format is unchanged; normal saving persists the remaining locks.

## Deep audit stability repairs (December 30, 2026)

The audit of main at `9559620e6678b73990b88d28074f0174bd1fa3a7`
reproduced ten edge cases. This change addresses them without changing the
starter maps or adding any persisted fields to the save format:

- On loading a map, clear the Delete Line and Add Connector panels (including
  pending confirmations/parent selections), custom line form and color-picker
  visibility. Bind delete/connector operations and station lookup callbacks to
  the game generation, actual Line object and its runtime slot revision, so
  even deleting and recreating the same connector name cannot reuse a request.
- Suppress repeated station-placement requests at the same coordinates for
  the same service while geocoding is pending or an active served stop is
  already present. Distinct nearby locations and other services remain eligible.
- Validate station coordinates before changing the current map. Saved bullets
  accept text/entity encodings and the known standard, long, diamond and
  historical palette classes only; raw HTML and arbitrary class attributes
  are rejected. This preserves legitimate legacy airport glyphs and custom
  literal text. Waypoint coordinate range validation remains in place.
- A loop draft is tied to the underlying service state. Network mutations that
  invalidate it disable Apply/Restore automatic route and prompt the user to
  discard/reload rather than silently replacing newer work. Preserve the
  saved pass-through provenance on loop reapplication; preserve detour
  provenance when its local visits are unchanged.
- Reapplying the identical, healthy saved alignment is a no-op, including when
  a later station insertion subdivided its geometry. Preview that lock using
  its actual resolved path. Changed locks still undergo strict validation.
- Redraw shared-track geometry immediately on category-only route edits.
- Transfer selection now shows a persistent map prompt naming the origin and
  a Cancel Transfer button. Escape also cancels. Empty-map clicks do not build
  stations during pending selection; any completed/invalid selection, origin
  deletion, save load, trip-trace or track/loop editor switch clears the prompt.
  The classic station sign stays unchanged.

`tools/test-stability.js` runs as part of `npm test`, exercising all ten
original reproductions, same-name connector slot reuse, stale callbacks across
map loads, invalid import atomicity, encoded symbols, and the transfer
selection lifecycle with actual application handlers and a controlled geocoder.


## Network-backed Drive 3D (experimental)

Drive 3D is a separate local WebGL viewer opened by the existing full-service
trip planner. The parent uses `trip_trace_service_route` for direction,
ordered edges and served visits. `drive3d_snapshot` samples each existing
cubic or straight centerline independently of map zoom and decorative
multi-line offsets; a versioned plain-data message passes only the selected
service, horizontal track samples and station visits to the viewer. The
planner remains intact and pauses any running 2D trace. The same-origin
message handshake verifies source and origin; the modal removes the iframe
on exit or network change, releasing simulation work. Neither save schema
nor existing map data changes.

The viewer projects the copied path to approximate metric distances,
generates station signs from the service bullet and names, preserves custom
colors and diamond shape, and streams bounded 120 m scenery chunks instead
of constructing an entire regional line at once. Six cameras, manual
seven-notch mouse/keyboard controller, braking, doors, emergency brake,
pause, departure selection and automatic driving operate on the route.
Only horizontal geometry is available; elevation, scenery, rolling stock,
platform arrangements and speed limit are illustrative. No real traffic or
signalling is simulated. Loops use one finite circuit with distinct visits.

`tools/test-drive3d-network.js` exercises every allowed direction of the NYC
and regional 2027 starters, including connectors and loops, exact stop
coordinates, zoom invariance, reverse paths, modal event provenance and
unchanged save data. Additional custom express and repeated-loop cases are
covered in `tools/test-game.js`. `tools/test-drive3d-engine.js` uses a mock
DOM/WebGL context to exercise finite geometry/matrices, six cameras,
controller and door interlocks, emergency brake, automatic stop completion,
terrain overrides, long-loop scenery eviction and malformed snapshots.
The GPU/browser experience still requires a manual Chrome/Edge smoke test;
the mocked renderer does not certify live device performance.


## Drive 3D v0.4: automatic scenery and simulated operations

The next version uses an offline snapshot of MTA's public station structure
reference, [39hk-dx4f](https://data.ny.gov/Transportation/MTA-Subway-Stations/39hk-dx4f),
retrieved December 30, 2026. `tools/build-drive3d-structures.py` refreshes
just the factual stop identifier, name, services, structure and coordinates.
Reference matching combines service bullet, geographic distance and name
similarity. The 2027 NYC starter matched 1,554/1,586 subway/SIR directional
station visits; the regional starter matched 1,542/1,630. These are computed
visit matches, not unique stations or an independent validation of every
geographic assignment. Unmatched points use nearby matched anchors or the
category fallback. The viewer interpolates illustrative grades; true
interstation elevation, platforms, track-level survey data and structures
between stations are not available in the save schema. Manual terrain
overrides still work and no live API request is required.

`drive3d/operations.js` adds category-specific game speed/acceleration/braking
profiles, curve/approach restrictions derived only from the selected route,
anticipatory braking envelopes, grade and acceleration dynamics, automatic
station dwell, and one independent simulated leading train. Fixed synthetic
signal blocks display live occupancy-based Clear, Caution and Stop aspects.
An authority envelope protects against excess speed and rear-end contact
during manual or automatic driving. A train cannot be dispatched too close
to the player or on a route too short for safe simulated separation. A
terminated leading train leaves the simulation after its final dwell.
Dynamic signal/train meshes are separate from bounded scenery chunks;
the cab reports speed limit, next signal, distance, traffic and dwell/drive
state. A tunnel headlight cone illuminates forward scenery. Optional local
procedural electric traction/rail noise uses Web Audio only after a user
enables it; no recordings or external assets are loaded.

No 2D builder, saves, starter map, service routing or scoring data are
changed. This is illustrative simulator logic, not actual NYC operating or
signalling rules. Tests cover the reference, speed limits, direction and loop
snapshots, both starter maps, automatic runs, a held-red manual-power test,
signal clearance and automatic resumption, traffic toggle and renderer
geometry. A real Windows/browser performance and audio smoke test is still
needed.

## Drive 3D v0.5: A-line corridor scenery

The public 2019 A-line front-window recording by DJ Hammers Transport
(https://www.youtube.com/watch?v=pphgq49lslI) inspired this pass. Representative
seek previews showed open right-of-way, water crossings, elevated platforms,
dark concrete tunnels with structural columns, and contrasting station lighting.
Continuous playback could not be reviewed; no footage, recorded sound or
third-party game assets are incorporated. Real-world reference context:
[MTA Capital Program Committee, January 2024](https://www.mta.info/document/131491)
describes the Jamaica Bay bridges, causeway/viaduct and Rockaway corridor;
[NYC DCP Broad Channel zoning report](https://www.nyc.gov/assets/planning/download/pdf/about/cpc/170256.pdf)
describes the island's low-density residential development;
[MTA transit corridor description](https://www.mta.info/document/22126)
identifies A express / C local corridors. General track-layout references:
[IND Fulton Street Line](https://en.wikipedia.org/wiki/IND_Fulton_Street_Line)
and [IND Eighth Avenue Line](https://en.wikipedia.org/wiki/IND_Eighth_Avenue_Line).

The optional v1 snapshot `landmarks` array captures active real station
endpoints internal to each served edge. Virtual junctions are excluded.
The route model validates these coordinates and indices, excludes served
visits, sorts visual visits, and keeps the original `stopD` list untouched.
A bypassed station gets a neutral LCL sign rather than falsely advertising
the selected express service. A previous v1 snapshot without landmarks
still works. This data does not enter the save schema.

The scene model creates local, direction-aware corridor intervals between
matched MTA stop structure IDs. The A in the NYC 2027 starter models both
Jamaica Bay crossing spans, coastal houses, relative open terrain near
Aqueduct, a three-track Queens elevated cross section, four-track sections
along Fulton Street / Eighth Avenue and two side-by-side visible tracks on
a representative level of the stacked Central Park West corridor. Bay
deck grades taper away from station elevations. Manual terrain overrides
disable specialized geography and cross sections. The primary drive path
and served stop sequence are identical to the existing Trip Trace.
No surveyed alignment, water polygons, actual building footprints,
station-specific platform dimensions, complete junction topology or traffic
on the decorative tracks are included. Individual stations may have
exceptions to the illustrative corridor layouts.

Original streamed WebGL meshes add water material with world-space ripples,
marsh silhouettes, embankment shoulders, bridge walkways, piles, guard
rails and railings; low-rise pitched-roof and brick buildings, faceted
trees, trackside fencing; additional track beds, outer local platforms,
island platform edge strips, cross-girders, steel columns, conduit,
maintenance ledges, damp wall textures, small wall tiles, and intermittent
tunnel fixtures. Chunks retain the existing eviction limit. The next-stop
monitor, door eligibility, auto drive, signal and collision model do not
treat scenery tracks or landmarks as service targets.

Tests verify the 37 served visits and 22 pass-through visits of the A
through the actual starter route geometry in both directions; both
crossing spans, forced terrain override, three- and four-track profiles,
stacked local-platform orientation, and no new boarding targets. The full
game regression suite covers 233 directional runs across both 2027
starters. The engine test renders each new scene type with finite mesh
checks and tests the door interlock at a passed station. Offscreen GLES
rendering also validates compilation and scene geometry. Real-browser
performance and Windows testing remain to be done.

## Drive 3D v0.6: continuous tracks and terrain

The optional v1 snapshot fields `singleSpans` and `terminalEnds` describe
one-way travel-path intervals and physical stubs inferred from the active
network's directed edges. Shared reverse-running infrastructure remains
two-track; the NLR balloon loop is single-track while its common stem is
two-track. A route terminus is not automatically a physical dead end.
Closed loops never receive bumpers. No persisted save data is changed.
Old v1 snapshots remain valid.

The route model schedules continuous corridor cross sections with stable
rail IDs, smooth lateral and vertical transitions, and a constant primary
drive path. Examples include four-to-two and two-to-one rail transitions.
Swept rail, ballast and bed meshes connect cross sections at their ends;
third rails leave a gap at illustrated turnouts. Intermediate steel
column rows are placed between neighboring tracks where clearance allows.
The terminal rail envelope stops at the buffer position. These are visual
junctions and buffers rather than surveyed track topology or switch controls.

The A's Heights corridor now approximates the lower express pair between
145 St and 168 St while local platforms at 155 St and 163 St are on the
upper level. The approach to 168 St brings the tracks to a common level,
with the A on the outer tracks, the local tracks inside and left-side
boarding for the selected direction. See the
[IND Eighth Avenue Line](https://en.wikipedia.org/wiki/IND_Eighth_Avenue_Line)
and [168 St station](https://en.wikipedia.org/wiki/168th_Street_station_(New_York_City_Subway)).
The grades and turnout positions are illustrative. Open cuts are no longer
treated as tunnels merely because they are below street grade: their track
floor follows the route elevation, and terrain stops outside the retaining
walls, including where platforms widen the trench.

Regression tests cover the actual A, SIRR and NLR services of both 2027
starters, junction continuity, three intermediate column rows, direction
dependent platforms, terminal flags, open-cut daylight, and mixed one-way
and two-way geometry. Engine tests validate the new scenes and existing
camera, control, door, auto-run and signal behavior. Offscreen OpenGL ES
scene renders were inspected. Exact switch geometry, yard tracks, real
infrastructure on custom alignments and browser performance remain
unverified; other simulated operations are unchanged.

## Drive 3D v0.7: physical balloon branches and arbitrary departures

The optional v1 snapshot `pairedSpans` records path indices for parts
traveled in both directions in the same one-way closed itinerary. A
fully represented surface balloon loop (such as NLR) uses independent
travel-aligned rails, with a nominal four-metre track-centre separation
on the retraced stem and smooth offsets into each mapped one-way leg.
Unlike the v0.6 decorative single/double turnout, the paired route visits
supply the companion rails themselves. Rail-only chunks are streamed
by geographic proximity under the existing scene-cache cap; full chunks
do not duplicate those rails. Procedural building clearance checks avoid
the other branch. This does not implement track switching, surveyed
track centres or actual crossover/terminal operating procedures.

The planner offers a dedicated Drive 3D departure choice for every served
visit with an onward edge in the selected legal direction. The optional
`departureIndex` indicates the visit rather than an ambiguous station ID;
changing direction retains the selected station if possible. Repeated
visits are distinguished by their next stop. Existing 2D trace paths and
repeat controls remain separate. For ordinary routes the viewer preserves
the full geometry and initializes its operating state at the selected
stop. For closed routes, the viewer rotates the complete snapshot by
visit index, including landmarks and both interval arrays. It retains
every served visit, reuses the original direction restrictions, and
rebuilds the route, sign atlas, operations and chunk cache on departure
changes. Where the loop seam is a continuous track, scene geometry is
clipped to the circuit and train positions wrap around it rather than
inventing extra rails. Retraced terminal direction changes are still an
illustrative simulation. Neither change modifies persisted game state.

Tests cover the actual NLR route in the regional starter, all seven
departure visits (including both NJPAC visits), independent stem spacing,
separate visual rail streaming, route rotation, continuity at the loop
seam, and launch from an intermediate station in the reverse direction.
Offscreen engine render checks and gameplay regression checks remain
local tests; browser/GPU performance needs user verification.

## Drive 3D v0.8: shared physical rail network

The optional snapshot `network` contains deduplicated drawn map edges,
their directional service memberships, legal consecutive-edge connections,
and selected-route distance intervals. Directly sharing services must match
the transit category and a physical edge, not simply cross geographically
or have a transfer. The branch neighborhood extends 720 metres from
selected-path nodes and includes complete boundary edges; a 2,400-edge
limit bounds the payload. The network is activated for actual mapped
branching, with existing scenery-zone profiles retained as an override.

World-space rail meshes follow the map's sampled curves and are generated
once per occupied direction per edge, with nominal four-metre separation
for paired directions. Legal connections share a consistent endpoint and
tangent, and the train follows its selected lane. Grade follows the
selected path where known and is approximated for neighboring branches.
A spatial cache streams the nearby branch geometry independently of
the itinerary, including track supports, clearance and simplified
junction tunnel openings. Loop departure rotation retains the physical
network. Airport service scenery around the JFK junction is kept low
and open to make the diverging tracks visible.

Tests cover all three actual JFK services in both starter maps, all
three sides of the wye, two shared lanes despite overlapping service
memberships, one-way connections, coincident joined lane endpoints,
grade continuity, train alignment and loop departure rotation. Generic
shared networks and the synthetic engine branch fixture also exercise
network meshes, spatial streaming and all four terrain modes. The full
regression suite passed, including 233 directional runs. Offscreen
OpenGL ES renders of the JFK junction, shared loop and Federal Circle
were inspected. No saved-state schema or 2D route changes are needed.

This is illustrative topology-based modeling, not surveyed railway
infrastructure. Directly connected neighboring routes are visible, but
unrelated networks, exact turnout blades, independent AI trains on
other services and dispatchable switches are not implemented. The
existing detailed A-line express/stacked corridor profiles take
precedence until the network graph and multi-level profiles can be
reconciled. The existing independent NLR balloon tracks are preserved.
Actual browser/GPU performance remains to be checked on the user's
installation.

## Drive 3D v0.8.1: shared light-rail station throats

A custom 27-leg NLR service exposed overlapping NJPAC running rails where
it shares an approach with another light-rail service. Directed endpoint
groups at real station nodes now identify a fan of connected arrivals or
departures. The more substantial through alignment owns a common lead
(up to 52 m, proportional on short edges); other connected lanes follow
it before easing out onto their mapped branch. Spatial rail pieces omit
the duplicate lead, and power-rail geometry is omitted through its
transition. No new connections are invented. Existing virtual wye
ports and standalone balloon geometry are unchanged.

Light-rail platforms on network-mode services have a nominal 84 m maximum
length and are selected or shortened using clearance from the actual
nearby rail segments. Their signs and passengers respect those same
ranges, the model selects the clear platform side for opening doors, and
the camera and scenery use the same lane tangent as the rendered track.
Platform and junction dimensions are illustrative; at-grade branch
crossings beyond the station can remain where the inferred topology
requires them. True switch gear, multi-level infrastructure, and exact
turnback operation are not modeled by this repair.

The optional `BNS_CUSTOM_DRIVE_MAP` environment variable for
`node tools/test-game.js` loads a user-owned save privately, runs all
available directional services, verifies snapshot stop order, direction
restrictions, joined endpoints, shared-lead deduplication, safe platform
ranges and loop rotations, and checks that serialization is unchanged.
The supplied private save is not committed. It passed 256 directional
runs and 36 closed-route departure checks, including the actual 14.87 km
custom NLR circuit. A synthetic station-fan engine regression checks the
shared lead and safe platform geometry independently of the private map.
Offscreen before/after renders reproduced the reported NJPAC scene and
showed the cleaner through station approach. User browser visual testing
is still required.

## Drive 3D v0.8.2: independent loop station approaches

The Broad Street stop in the supplied custom NLR circuit connects two
independent directed one-way legs to opposite lanes of a paired trunk.
This is not the shared physical lead covered by v0.8.1. At a real
light-rail station node with one paired edge and two single edges,
explicit incoming and outgoing links must connect to the respective
trunk lanes before the independent approach rule applies. Each leg
keeps its own running rails, follows the common tangent up to 52 m
(proportionally shorter on short legs), then eases into its mapped
alignment. Platform plans at these nodes stay within the paired
corridor and maintain spatial rail clearance. The geometry is an
inference, not a surveyed station or operational turnout.

The scenery chunk builder records emitted platform deck intervals by
station visit and lateral position. Platform signs, people, lighting
and fixtures are created only if their entire longitudinal footprint is
supported by that chunk's actual deck. Props are no longer assigned to
the stop marker's chunk when their physical position is elsewhere.
Closed shared-network runs stream complete scenery through the circuit
seam, within the existing cache budget. Some decorations near chunk
boundaries may be omitted rather than placed without a deck.

The regression tests check both distinct paired lanes and platform
clearance through the station, including private custom-save geometry
when supplied. Offscreen rendering shows the Broad Street station
between its independent approach and paired extension; Windows/browser
validation remains necessary.


## Drive 3D v0.8.3: marked terminal turnbacks and buffers

The map snapshot now preserves terminal markings at served visits of a
closed itinerary. Only an arrival and departure along the same physical
edge in opposite directions trigger a cab change. The physical buffer
requires a one-edge dead-end node in the authored network, rather than
a station name, service endpoint label or generic loop seam. An
independent balloon or shared through station therefore does not acquire
a bumper across a continuing track.

The renderer merges opposite directed lanes into one inferred terminal
lead, deduplicates running rails, extends the lead beyond the marker and
adds a red-and-white buffer block. It anchors platform decks and station
props to the actual shared lead, suppresses malformed cross-turn scenery,
and samples the vehicle and camera using the arrival or departure
tangent. Dimensions are schematic, not surveyed. The normal single
circuit finish at the selected departure remains unchanged.

Terminal stop protection prevents a manual overrun. After boarding and
door closure, the cab-change interlock holds the train still for two
seconds and switches driving ends without teleporting the consist along
the track. Auto drive resumes toward the next visit; manual drive waits
for power. Simulated lead trains change ends too, with approaching
traffic held outside the occupied terminal throat.

Regression coverage includes the map snapshot bridge, deduplicated
terminal rails, buffer meshes, stable consist position, opposite cab
heading, player/AI turnbacks, manual stop protection and completed
automatic circuits. Private-save validation of the actual 14.87 km NLR
itinerary exercised 27 starting visits and 52 intermediate cab changes
with no skipped stops (traffic disabled for these full circuit runs).
Offscreen renders confirm both South St and Verona Av buffers; live
Windows/browser validation is still necessary. The private save is not
included in the repository.


## Drive 3D v0.8.4: physical traffic, double berths and local/express groups

The occupancy model now adds spatial conflict intervals for repeated
network alignments and route crossings. A leading train gets priority
when the following train has not entered an earlier conflict interval.
When the following train already occupies the earlier interval, the
leader waits before entering the conflicting later interval. A final
rigid-car footprint intersection guard prevents both AI and player
movement into an occupied physical envelope, including a cab change.
Physical checks account for elevation and preserve safe side-by-side
passing. The display reports nearby opposing trains in world distance.
The model still simulates one AI train per run, not a system-wide
timetable or full signalling interlocking.

For network-backed, marked dead-end reversals, the viewer's Terminal
tracks selector permits an inferred second berth where the entire
consist and a turnout fit in the approach. Both berths have physical
rails and individual buffers, with an island platform between them.
The player is assigned the free berth before entering the shared
throat when the leading train is safely parked; the assignment remains
fixed through the cab change. The dispatcher reserves approach and
departure movements so trains cannot use the same throat concurrently.
Single-track mode retains the earlier geometry. Terminal counts are not
authored/surveyed data, and this feature does not add extra through-line
connections or turnbacks to open-route ends. The setting is read-only
with respect to the save.

The map-to-viewer bridge now derives distinct local/express slots on
common runs from asymmetric skipped stops between shared served
stations. Optional group indices in edge visits and links preserve the
selected service's running track; old four-field records still work.
Physical rails and shared leads are drawn once. At multi-branch subway
stations, the shared lead aligns to its trunk and extends far enough
that the island platform begins only after the rails join. Platform
plans distinguish express-served islands from local-only outer
platforms, and branch tunnel walls/columns are omitted through the
full junction transition. This fixes the Franklin Av 2/3/4/5 corridor
configuration in the supplied custom map. The result is schematic:
grade-separated junctions and exact switchwork are not inferred from
a flat authored centerline.

Coverage includes synthetic end-to-end dispatch into a free berth,
stable cab change, opposing occupancy protection, four-track service
assignment, platform clearance, and all 27 departure visits of the
user's private NLR circuit with traffic enabled. Offscreen engine
rendering of the Franklin stop and two-berth Verona terminal provides
visual checks; the Franklin fixture uses the saved station coordinates
and linear edge sampling in the headless bridge instead of the
browser's actual cubic tracks. The full game suite requires jsdom;
live browser confirmation remains necessary. The private saved game
is not committed.

## Drive 3D v0.8.5: continuous station halls and endpoint AI return

The bridge now fills an unclassified shared directed corridor gap only if
matching local/express evidence bounds it on both sides. This preserves
the four tracks through consecutive common stops without promoting
unrelated paths or extending a partition indefinitely. The route model
keeps full lane spacing at common station tangents, samples real lane
positions for the four-track cross-section, and chooses each island by
its physical rail gap. Platform plans have stable fixture identifiers
and moving per-section centres. Deck, facing, warning strip, roof, lights,
signs and passengers follow the same plan; the engine splits mesh
intervals at its boundaries. Tunnel trim and wall tiles use the swept
envelope, with clearance against actual rail segments. Four-track
platform halls can retain safe exterior walls and pillars even where a
junction mouth is nearby. At shared subway station IDs with independent
through components and no legal rail links, the unselected component
receives an illustrative vertical offset rather than crossing the
selected station deck; this is not survey-based interchange modelling.

A true endpoint with a sufficiently long, same-level double-track
approach can acquire a pair of crossover curves outside its platform.
AI uses a separate monotonic return distance mapped to the original
world alignment; the front becomes the old rear without translating
the cars at the cab change. Both diagonals have actual rail meshes.
The terminal throat remains locked until the entire returning consist
clears the crossover. Signal authority and overlap tests still protect
the arriving player while the AI continues toward the previous served
stations on the opposite track. If an opposing lane cannot be proved
further back, the AI returns only as far as the available continuous
alignment. Player service completion and internal loop turnbacks
remain unchanged. Short, single-track and unproved shared terminals
do not acquire an invented crossover.

Regression fixtures exercise consecutive express stops in both
directions, platform clearance, independent crossing station levels,
ordinary terminal cab changes, crossover geometry, route release,
returning train meshes and automatic protected player arrival. The
private custom map and both shipped 2027 starter variants were sampled
with the production proportional cubic controls for the 2/3/4/5
Franklin, Atlantic and Nevins corridors. Both starter 4 services were
tested specifically at Woodlawn with the returning train active and no
physical overlap. These are headless and offscreen rendering checks,
not a survey or a live Windows browser run. No private save is committed.


## Drive 3D v0.8.6: shared partial terminals and physical clearance

A station with one four-lane edge, one two-lane edge and exactly
two legal, opposite-direction links from a single four-track slot
is treated as a partial terminal if its approach has adequate room.
The local/express spacing is preserved through the platform. The
terminating pair alone is extended to independently indexed buffer
stops; continuous rails taper only after those buffers. The selected
service retains its original stop markers and route length. Station
platforms, tunnel widths and the inner-pair terminal return use the
physical rail groups, rather than the terminating service's stop
count. A normal four-to-two merge with links from both slots does
not get buffers or an invented dead end.

A world-space swept-footprint clearance test checks the full width
and vertical range of walls, station slabs, retaining walls, tunnel
roofs and supports against nearby indexed physical rails. It includes
other services and distinguishes rail-level clearance from a safe
overhead or under-track structure. If a structure intersects the
inferred train envelope, its problematic slice is omitted; this
can leave a wall or roof opening rather than an impassable obstacle.
Networkless fallback scenes retain their existing local corridor.
No survey-grade infrastructure model or private save is bundled.

Synthetic tests cover through and terminating services in both
directions, full-length island platforms, terminal buffers, the
inner-pair crossover, nonterminal merges, and rejected intersecting
wall geometry. The private custom map reproduces the Crown Hts–Utica
Av spacing issue. Bowling Green is a through station on that map;
the specific reported wall was not reproduced there.

## Automated release preflight

The BNS quality gate workflow runs on pull requests into `main`, pushes
to `main`, and manual dispatch. Linux and Windows jobs independently
install the lockfile dependencies (including jsdom), validate repository
data and source syntax, run the complete track-geometry, game/DOM and
Drive 3D regression suites, and exercise the launcher HTTP readiness and
occupied-port fallback. Both use Node.js 24 and Python 3.12. The jobs
have read-only repository permissions and do not use private save files.

The local preflight is documented in README.md and AGENTS.md. When an
authorized custom map is available, run the optional read-only custom
geometry test separately; its environment variable selects that test
instead of the standard game suite. Headless regression and launcher
checks do not replace interactive WebGL testing on the user's computer.
The workflow supplies named check results; mandatory merge enforcement
requires separately configuring branch protection for those checks.

### Windows launcher port ownership

The first cross-platform CI run exposed Windows-specific address-reuse
semantics: two HTTP servers could bind to the same loopback port. The
launcher now disables address reuse on Windows and requests
`SO_EXCLUSIVEADDRUSE` before binding. POSIX retains safe address reuse
for recently closed sockets, with port reuse disabled. When a live
listener already owns the requested port, the launcher still asks the
operating system for an available port. The smoke test checks two BNS
instances, an unrelated TCP listener, a competing reuse-enabled socket,
and real HTTP readiness without relying on port 8001 being free.

### Station complexes (physical corridor groups)

The **Station complexes** control audits multi-service station markers using
common rendered approaches and route categories, including express pass-throughs.
Suggestions are deliberately provisional; shared approaches do not prove that
services use the same platforms. Review any station, assign each service to a
named physical group and optionally set an illustrative relative level (7 m per
step). Apply explicitly to save; the editor remains open with the same station,
search and filter so multiple stations can be configured consecutively. Restore
automatic removes the override. Opening or canceling the editor does not change
the save.

Existing station IDs, passenger routing, fares, demand, transfers, and map
markers are unchanged. Optional station `platform_groups` records contain
`{name, level, services:[{id,name}]}`. The Drive 3D bridge assigns synthetic
physical nodes per group, separately from the passenger station ID, so rail
edges, shared-service inference and terminal checks no longer join independent
groups simply because their station ID is equal. Unassigned services at a
configured station remain separate pending review. Deleted service IDs are
removed from assignments before reuse.

Levels are local illustrative grade offsets, not surveyed elevations or
clearance guarantees; existing source-informed scenery zones may still use
their specialized layouts. Grouping does not survey individual platforms,
track counts, parallel lateral offsets, or complex station footprints.
Old saves without groups retain their existing behavior; review and apply
groups only where appropriate. No private custom map is bundled.

## Shared metric track geometry and reciprocal light-rail fans

- The map, route model, rail renderer and simulated curve speed limits use a common metric track policy. Radius-aware bounded map controls preserve the itinerary and samples; denser sampling and adaptive rail mesh subdivision improve sharp bends.
- Reciprocal light-rail station junctions use a two-sided legal-movement graph instead of a service-name exception. Shared leads have a common tangent; both directions offset the same curve by half the 4 m centre spacing. Rendering emits each shared lead once. Alternate headings and shorter leads are attempted when local geography is tight.
- All-ending light-rail hubs may share two buffered terminal tracks when their approach geometry fits. Same-mode connected approaches are considered transitively while the render neighbourhood remains bounded. No through links or stations are manufactured.
- Added synthetic multi-arm, terminal, spacing, and curvature regression coverage. See `docs/drive3d-track-standard.md` for simulator dimensions and fallback policy.

## Physical platform design (station editor)

The station's existing Edit menu retains transactional per-group settings.
An optional `design` record in each platform group stores platform type
(automatic, side or island), desired track count (automatic or one to four),
track labels, desired platform length in metres, compass bearing and lateral
offset. A separate unbuffered service-terminal type is available for a
passenger service end that is not to receive buffer stops. Old saves, existing
passenger station IDs, service sequences and scoring are unchanged.

Drive 3D can place and widen a proved pair of rails using a straight platform
lead and radius-checked transitions to the mapped approaches. Separate
explicitly positioned groups at the same station are included in the bounded
neighbourhood without creating new legal connections. Island and side decks
use actual rail cross-sections; neighbouring positioned decks are rendered
with clearance checks. For larger/more complex track counts the existing
inferred rail network remains authoritative; a requested count is not a
license to invent service edges or switches. The 3D status shows the actual
configuration and flags geometrically constrained requests. The station
footprint, bearing and length may fall back on tight or incompatible
approaches, and specialized source-informed corridors retain precedence.
Track labels identify configured groups and supported two-berth terminal
assignments; they are not surveyed track IDs, and the editor does not provide
an arbitrary interlocking/yard designer or full station-wide AI dispatch.

Regression coverage includes valid/invalid track labels, save/reload,
unapplied changes, independent station groups, actual island/side deck
clearance in both directions, unbuffered ends and unsupported track-count
fallback.


## Running-track sharing and open-cut preview

The existing Follow Existing Tracks editor accepts an optional
`running_tracks: "shared"` field on saved follow, branch and chain locks.
The Drive 3D exporter applies this only to the actual compatible reference
edges inside each lock (not geometry-only connectors) and only in
directions both services use. Connected target/reference groups follow the
reference track assignment after automatic local/express inference. Other
service partitions and passenger itineraries are unchanged. A new request
with incompatible categories or separate configured physical platform
groups is rejected transactionally; subsequent group edits take precedence
and inconsistent edges are excluded with a warning in the saved section
list. Old alignments have automatic inference. Explicit sharing selects the
network renderer where the route would otherwise use a curated cross-section.
This is a shared-lane model, not arbitrary yard signalling or new train
dispatch logic.

Open cut is a live scenery override at an illustrative 4.5 m below street
level, with daylight, retaining walls and exposed rails. The route,
stopping sequence and train's current progress are preserved. Adjacent
network branches do not get underground tunnel roofs in this mode, and
ground slabs are clearance-checked over the actual rail approaches.
Regression tests cover live mode changes, sharing on bounded stretches,
both directions, multiple reference chains and transitive sharing,
independent stops, serialization and incompatible platform groups.

## Station throats at track splits and merges

The network renderer now reserves a common station footprint before bending
eligible mixed four-/two-track junctions. Automatic subway station throats
are derived from four distinct, reciprocal stitched running-rail groups;
all incident arms must fit the common axis, straight platform zone and
radius-checked transition within their available interstation length. The
renderer samples the four actual tracks throughout the reserved throat,
regardless of the selected route or travel direction, and meshes shared
leads once. This does not add edges, links or service movements. Explicit
platform designs, separate levels, terminal fans and partial terminals
retain their own geometry and take precedence over automatic inference.

Platform planning uses the physical station cross-section and stops at the
end of the guaranteed straight shared lead. It prefers symmetric through
platforms when there is adequate train-length clearance, then checks an
automatic side-deck fallback alongside the stopping rail if the requested
inferred arrangement cannot fit. All ranges must clear the swept train
envelopes, including adjacent branches. A through stop without a clear or
adequately centered/long platform exposes a constraint in the 3D HUD;
short, tightly curved or complicated junctions may still require explicit
station/track engineering rather than a deck crossing live rails.

Tunnel side walls and separator columns are no longer removed solely because
a station lies in a switch exclusion zone. Actual rail and platform
clearance governs their placement instead; legitimate switch openings are
preserved. The same rule applies outside the station through the existing
network clearance checks. Regression coverage includes mixed-track splits
on both services and both directions, measured rail separation, centered
platforms, continuous stitched endpoints, real wall/support meshes and
preservation of a saved platform configuration.

## Fleet foundation (Drive 3D)
The opt-in fleet registry provides dimensioned fleet/formation choices and a
single consistent occupied train length throughout rendering, route geometry,
AI, terminal turnbacks and collision checks. Saved services may carry
`drive_fleet`; legacy saves retain their classic train, and connectors can
inherit or override their parent. See [fleet foundation](docs/fleet-foundation.md)
for initial profiles, selection behavior, source limitations and remaining
modeling/riding-mode work.


### Detailed fleet models and passenger inspection

The same opt-in fleet formations now have reference-informed original model
geometry in `drive3d/fleet-models.js`, with class-specific exterior profiles,
window openings and blended glazing, articulated/gangway connections, animated
door leaves and passenger compartments. The Interior camera can inspect
individual saloons or bilevel decks from the moving vehicle. It tracks the
physical car during direction changes; passenger boarding and walking are not
implemented. Detail geometry uses a bounded local mesh cache, with live rigid
car transforms and swept inter-car connections. Physical envelope, save schema,
route assignment and classic fallback remain the fleet foundation's contract.
See [fleet foundation](docs/fleet-foundation.md) for sources and limits.


### Airport fleet extension

The catalog adds four JFK ART 200 formations (1–4 cars) and one Newark
Von Roll six-car monorail formation, with driverless saloons, passenger
panorama cameras and both directional orientations. The JFK manufacturer
envelope and Newark 100 ft consist are documented; individual Newark
dimensions are nominal. The selected fleet renders the corresponding LIM
reaction rail or straddle beam and associated running gear, including five
shared Newark bogies. This is a visual guideway/profile adaptation, not a
new topology or rotary monorail switch system. Existing AirTrain maps remain
legacy unless a fleet is deliberately assigned. See the fleet foundation
document for source links, estimates and limitations.

## Configured shared light-rail platforms, station environments and three-track stubs

When two light-rail services are assigned to one physical platform group,
their legal through movements can define two sides of a common station
throat even when all four mapped approaches are separate. The model aligns
the reciprocal rail pairs, tries radius-aware headings and transition
lengths, and emits one mesh per common lead. It does not connect unrelated
passenger itineraries. If the mapped geometry cannot fit the shared throat,
the clearance-constrained geometry remains authoritative.

The station editor also stores an optional environment in the group's
`design` record: overground, underground, elevated, street, or open cut.
Automatic removes the override. In Automatic driving terrain, the selected
environment applies to the platforms and a bounded, smoothly graded
approach; existing relative level offsets remain independent. Street uses
embedded pavement, and open cut has daylight and exposed rails rather than
a tunnel roof. A manually forced Drive 3D terrain mode overrides these saved
environment choices for the preview only. Existing saves default to
Automatic.

The Three-track stub (buffers) terminal layout requires terminating services
with a single physical approach. When there is enough space for the consist
and the turnout, it makes three connected physical berths with individual
buffer stops and clearance-tested platform decks, including at ordinary
end-of-line stations. It honors track labels and takes precedence over the
automatic one/two-track setting. A too-short or incompatible approach uses
the existing fallback and the driving status identifies the actual layout.
On reversing itineraries, the existing player/lead-train dispatcher can
select either free alternate berth and preserve the chosen track through a
cab reversal. This does not add three simultaneous trains, unrestricted
yard interlockings, or multi-approach three-track terminal fans.


## Security alert follow-up (2027-01-02)

- The eight reported Dependabot alerts affect three transitive dependencies
  in the optional Node HTTP server. The npm manifest pins patched versions
  of lodash (4.18.1), follow-redirects (1.16.3), and qs (6.17.2) through
  overrides; the lockfile is regenerated from the npm registry.
- A separate npm audit finding in the test-only jsdom/parse5 chain was
  addressed by upgrading jsdom to 29.1.1 (parse5 8.1.1). The supported Node
  versions for the full npm install now match jsdom's engine requirements.
- The Census population builder no longer persists raw HTTP responses.
  It validates the expected public table schema and reconstructs rows solely
  from population counts and fixed-width geographic IDs. Invalid caches are
  rejected, and redirects from authenticated population requests are rejected.
  An offline regression test exercises this normalization in CI.
- The historical Google Places credential is absent from the current tracked
  files. Its cloud project belongs to an upstream owner; do not dismiss the
  secret scanning alert as revoked until revocation is confirmed. No history
  rewrite or credential change is part of this follow-up.

GitHub Dependabot and CodeQL must re-scan the merged revision before closure
of the corresponding alerts can be confirmed.
