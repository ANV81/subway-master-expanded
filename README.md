# NYC Metro Train Builder

NYC Metro Train Builder is an expanded regional fork of [Brand New Subway](https://jpwright.github.io/subway/).
Build and extend a transit network across the New York metropolitan region, including
parts of NY, NJ, CT and PA. The 1,625 × 1,700 demand grid retains the original NYC
cell spacing and calibration while adding outlying population, county employment
modifiers, local neighborhoods, Newark Airport, additional lines, user-created
connectors. New games can begin with a blank network or either of the bundled 2027 maps.

## Start playing

- **Windows:** Install Python 3, then double-click `LaunchSubway.bat`. The launcher
  prefers `py -3`, falls back to `python`, binds only to localhost, automatically
  finds a free port if 8001 is occupied, and opens your browser after HTTP responds.
  Leave the server window running; press Ctrl+C to stop it.
- **Node.js 20.19+, 22.13+, or 24+:** Run `npm ci` and `npm start`, then open
  http://127.0.0.1:8001/.
- **Python 3:** Run `python3 -m http.server 8001 --bind 127.0.0.1` from the
  repository root (on Windows, substitute `py -3`). Open that same URL.

Do not open `index.html` as a file; game data must be served over HTTP.
Local scripts, styles, fonts and game data are included. Google Places, analytics
and the remote tutorial embed have been removed. The regional quick-jump menu
works locally. Online OpenStreetMap basemap tiles and Esri street-name lookups
are optional network services; offline, the game uses local neighborhood and
landmark labels and the basemap may be blank. No Google API key is required.

Select **Start from scratch** to build an empty transit network in NYC, or choose
a regional hub to start building there. Select **2027 NYC Subway Map** to begin with the
provided network of 463 active stations, 30 populated routes and 14 transfers,
including forward-only itineraries for the three JFK AirTrain services.
Select **2027 NYC Regional Map** to begin with the expanded regional network
of 898 active stations, 91 populated routes and 31 transfers, including
subway, commuter rail, light rail and AirTrain services.
Use **Load a saved game** on the welcome screen, or **Load** in the game panel,
to open an existing JSON save. The new welcome artwork is bundled locally. The former 1972, 2016 and 2025 example
maps remain retired from the startup menu.

Use **Show Additional Lines** to access created lines and connectors.
**Add Line Connector** has no fixed connector count limit. It reuses the original
48 reserved connector slots, then appends new route IDs as needed. Existing
saves load unchanged; newly added connectors retain their own IDs and inherit
their parent's appearance and transit category. Very large networks may still
be limited by browser memory and rendering performance.

Use **Save** to keep a JSON copy before deleting a line or changing maps. Existing saved
station and line IDs are kept stable.

The built-in lineup excludes BQX, MJ, TriboroRX and the JFK AirTrain
Connectors branch. Their former IDs remain reserved so existing saves cannot
shift other routes. A-Euclid and 5-Nereid remain built-in. If an older save
actually uses a retired route, it is restored at its original ID as a custom
line or connector; empty historical defaults are omitted. New custom routes
can still be created independently using the ordinary custom-line controls.

The built-in M and V services use the orange group, and H uses the blue
group. The M remains in the primary selector; H and V remain available
under Show Additional Lines. Their route IDs have not changed.

## Add an express route

Select a main line and choose **Add Express Route**. Confirm the existing line
in the dropdown, then select **Create Express**. The game creates a separately
selectable diamond bullet with the same text, colors and transit category,
using the name `6 Express` for a source line named `6`, for example. It starts
with no stops: use Build on the stations you want the express to serve or
create new stations. The circular local route is unchanged. The express is
automatically selected and shown under Additional Lines.

Any main line with an assigned category and a one- or two-character bullet
can be used. Connectors and existing diamonds cannot be sources. An exact
duplicate diamond is rejected. You can edit the express's colors, category
and short display text or delete it independently; these settings are copied
once, not linked to the source line. A connector of an express route inherits
the diamond. A diamond alone does not make a train skip stops automatically:
only the stations you build on the express route are stops. Diamond bullets
also appear in station popups, route diagrams and trip tracing, and save and
reload normally.

## Edit a line

Choose **Edit Line** below Add Line Connector and immediately above
Delete Line. The editor appears only when a custom main line exists.
Select it, edit its bullet display text, category, background color or
text color, then select **Update**. The original line name identifies the
service in the dropdown; there is no name input, and changing the display
text does not rename the service. Built-in lines and all
connectors are excluded from the editor. The live preview uses the existing
bullet-shape rule (short labels are round, longer labels are extended);
there is no shape setting. Express routes keep their diamond shape, including
when their short display label is changed.

Connectors inherit their main line's bullet, colors and category. Their names,
parent relationships, service role, station membership and IDs remain locked.
Selectors use immutable IDs. Separate main lines may display the same bullet
text in different background colors (or different text in the same color).
Add Custom Line and Edit Line reject new duplicates of visible text,
background color and diamond-versus-regular shape, even if the text color differs. Create each route with a
unique stored name, then use Edit Line to share a display label if desired.
Existing saved duplicates and built-in services remain unchanged; connectors
continue to share their parent's bullet. Updates appear in the map, station
popups, route diagram and trip trace. Station popups show one bullet per
visible text, background color and diamond-versus-regular shape, even when
multiple services share it.
Different-colored bullets remain separate. To remove a specific served route
with a shared bullet, select that route first and click its bullet in the
station popup; the tooltip identifies the single route that will be removed.
### Route categories and older saved maps

When creating a custom line, choose one of these four categories before
selecting **Add**:

- Subway / Rapid Transit
- Commuter Rail
- Light Rail
- AirTrain

There is no Unassigned option for new lines or edits. Categories are not
inferred from route names, bullets or colors, and no category is automatically
selected for a new line. Built-in categories are predefined, including SIRR
as rapid transit by default, and already saved valid categories are preserved.

**Older saved maps still load without mandatory conversion.** If a custom
main line has no valid saved category or was saved as Unassigned, its category
is displayed as **Needs category** in route selection lists. The route and its
connectors continue to operate and contribute to total ridership and the
overall system rating. Until the route is assigned Subway / Rapid Transit,
it does not count toward the OMNY fare.

To assign a category to an older custom line:

1. Load your saved map and select **Show Additional Lines** if necessary.
2. Select **Edit Line** and choose the custom main line marked Needs category.
3. Choose its transit category and select **Update**. Its connectors inherit
   the category automatically.
4. Save the updated game to retain the assignment.

You may leave other legacy lines as they are and categorize them later.
If you update a legacy line in the editor, select a real category before
saving that edit. Existing route names, IDs, stations and connections are
not changed by category assignment.

Existing save formats remain supported. Previously saved built-in attributes,
including explicit appearance edits made in earlier versions, are preserved.
Travel-speed behavior and the all-mode system rating formula are unchanged.

## OMNY fare

The single-ride OMNY fare is a simulated **Subway / Rapid Transit** fare,
normalized to $3.00 for either of the bundled 2027 maps. It excludes commuter rail,
light rail, AirTrain and older services that still need a category. Connectors inherit their parent
route category. A platform in this model is a station-to-route membership,
not a physical platform; estimated riders at mixed-mode stations are allocated
in proportion to the subway share of those memberships.

The fare changes with the square of the subway platforms-per-rider ratio
relative to the fixed 2027 baseline (772 memberships and approximately
6.235 million subway riders). With no subway platforms or riders the fare
is $0.00. Total weekday ridership and system rating continue to cover all
transit categories. Changing a custom route's category updates the fare
immediately. This is a game balancing model, not a real-world fare forecast.

## Manage station transfers

To remove a walking transfer, click either of its connected stations. Select
**Remove Transfer** alongside the existing station buttons to reveal its
connected destinations, then choose the appropriate **Remove** button. This removes only that connection in both directions;
other transfers, stations and train services stay intact. The map and trip
routing update immediately. To create a walking link, click **Transfer** at
the origin station, then select its destination on the map. A persistent map
prompt names the origin while waiting for the destination. Click **Cancel
Transfer** or press Escape to cancel at any time; closing the station popup
does not cancel selection. Empty-map clicks do not build stations while
choosing a transfer destination. Save the game to retain the updated network.

Save files should come from trusted sources. Invalid station coordinates or
unsafe route bullet markup/classes are rejected before replacing the active map.

## Trace a trip
After opening a map or building a connected network, select **Trace trip** at
the upper left of the map. Choose an origin and destination from the station
lists, or click two existing stations directly on the map. Select **Trace route**
to view an itinerary and follow the route's colored subway bullet along the
actual drawn tracks. The bullet uses the current service's label and colors,
including custom lines and connectors, and switches to **XFER** on pedestrian
transfers. The status displays **Next Stop:** followed by the upcoming served
station (or transfer endpoint), then shows when stopped or arrived. **Follow trip marker** is enabled by default and keeps it centered
in the visible map area at your current zoom. Uncheck it before
starting a trace for the full-route overview, or drag the map during playback
to look around without stopping the trip. Recheck it to immediately recenter.
The animation automatically slows at close zoom levels, without resetting
progress when you zoom. Use the **Travel speed** slider (0.25× to 4×, default
1×) to adjust the zoom-aware movement pace before or during a trip, without
restarting it. Replay, reverse trips, and new trips keep the selected speed. Trains pause for one second at each intermediate
served stop, including before transfers, without stopping at skipped express
stations or along walking paths. The dwell is independent of zoom and travel speed, and freezes
while playback is paused. Select **Reverse trip** to swap the starting station
and destination and immediately trace the return journey at your current zoom,
even if camera follow is off. Running the same trip again also keeps the zoom. Pause, resume,
replay, or clear the trace; close the panel to resume building. A route is
calculated from the current network, including custom lines and connectors. Express trains cannot board at skipped
stations. Unconnected stations show a clear no-route message.

To ride an entire service, choose **Entire line / connector** under **Trace type**.
Select a line or connector and a direction (the terminal names are shown), then
select **Trace route**. The train follows that service from its first served
station to its last, visiting every served stop in sequence, even when another
line would provide a shortcut. Select **Reverse trip** to run the same service
in the opposite direction. Only complete services with at least two connected
stations are listed. Switch back to **Between stations** for normal routing.

The route balances distance against a transfer/walking penalty. It is a
compressed animation, not real-time train movement or a timetable-based ETA.
Trips do not modify saved games, ridership or ratings. Network changes clear the
current trace. With reduced-motion enabled, select Play to start the animation.

## Drive in 3D (experimental)

After loading or building a network, choose **Drive 3D** near **Trace trip**.
The existing full-service planner lists drivable lines and connectors. Choose
a service and its permitted direction (and a starting visit for a closed
loop), then select **Drive in 3D**. The viewer opens in the game and receives
a temporary copy of that service's actual curved track and served stops.
Express pass-through points, alignment waypoints and virtual junctions shape
the railway but do not become stops. Closed loops run a single circuit;
choose the loop origin in the planner before launching. For a shorter run,
use the viewer's **Departure** selector to start at a later stop.

Drag the master controller upward through P1–P3 for power, downward through
B1–B3 for braking, and return to N to coast. Alternatively, use the arrow keys
or notch buttons. Stop within 26 ft of the next station marker, open the doors
with **D**, then close them to continue. **Space** applies or releases the
emergency brake when stopped; **P** pauses, **C** cycles the six camera views,
and **A** toggles Auto drive. **Restart** restarts at the chosen departure.
The speedometer, stop distance, route position and stopping accuracy update
as you drive. **Back to map** or Escape closes the viewer without changing
your network, save, demand, ridership or rating.

### Automatic operation and scenery

Drive 3D automatically selects landscapes from a bundled factual reference
of 496 MTA subway/SIR station structure records, retrieved December 30, 2026,
from [MTA Subway Stations (NY State Open Data)](https://data.ny.gov/Transportation/MTA-Subway-Stations/39hk-dx4f).
Station proximity, service bullet and name similarity match the selected
network to reference records; custom and unmatched stations use nearby
matched anchors or category-based defaults. Subway, elevated, viaduct,
open-cut, embankment and at-grade stations influence the generated scene.
The MTA data describes structures at stations, not surveyed rail elevations,
so the interstation grades, portals, streets, buildings and platforms remain
illustrative. Underground, Elevated, Surface and Open cut overrides remain available.
Change the scenery preview during a drive without restarting the service;
Open cut exposes the recessed track and retaining walls to daylight.
The data is local and no API requests are needed during driving. To update the
reference, optionally run `python tools/build-drive3d-structures.py` with
internet access.

**A-line scenery (v0.5).** In Auto scenery mode, the A and its Rockaway
corridor use approximate, station-anchored environments: low-rise coastal
neighborhoods, Jamaica Bay crossings with water, marsh, railings and guard
rails, open right-of-way near Aqueduct, three-track elevated sections around
Liberty Avenue, and illustrative express/local and stacked subway sections.
The viewer also displays actual active pass-through station visits from the
selected network geometry (marked LCL), without adding stops or opening doors
there. Underground scenery has more structural framing, conduit, tile bands
and interval tunnel lights. This uses the existing BNS route, not downloaded
video, artwork or models. Select the A, choose a departure near Far Rockaway,
Broad Channel, Aqueduct, 88 St or the Fulton Street subway, and try the
front-window camera or Auto drive. Other services keep the generic automatic
station-based scenery and also benefit from tunnel detail and pass-throughs.

The bay boundaries, bridge structures, elevation, track cross-sections,
buildings and platform configurations are approximate illustrations. They are
not a surveyed track plan; station-level exceptions, detailed junctions and
actual building footprints are not reconstructed. The scenery override
disables corridor-specific layout/terrain but retains the visual stations.
The starting map and timetable/stop logic are unchanged.

**Track continuity and open cuts (v0.6).** Tunnel supports now occupy the
spaces between adjacent tracks, not just the center pair. Generated express,
local and single-track cross sections taper through rail junctions; grounded
open-cut tracks have a railway-level floor, retaining walls and daylight.
The A's Washington Heights section models the lower express level past
155 St and 163 St and the two outer express tracks at 168 St, with the
boarding island on the left. The loaded map's one-way loop travel paths
generate a single track where no reverse service shares the segment, keeping
two tracks on the shared two-way stem (for example, NLR). Physical dead ends
in the loaded network receive bumper blocks; turnback stations on through
tracks and closed loops do not. All of these are illustrative track layouts,
not surveyed infrastructure or operable switches. No saved-game or stop
sequence changes are required.

**Independent loop tracks and departures (v0.7).** Choose a line,
direction and **Drive 3D departure** in the map planner before opening
the cab. Only served visits with an onward stop are selectable; repeated
visits show the next stop. The cab's Departure menu can also restart the
run at another station in that direction. Closed services start a complete
circuit at the chosen visit rather than stopping prematurely at the old
starting station. The 2D Trace controls remain independent.

The NLR shared stem now uses the two actual directional traversals in
the loaded map. Each track continues independently along its corresponding
one-way loop alignment; no synthetic turnout joins the rails at the split.
The opposite leg is streamed by geographic proximity, even when far away
in the driving itinerary. The same visual rule applies to fully represented
one-way surface balloon loops with a retraced stem. Track spacing, scenery
and terminal direction changes remain illustrative.

**Shared networks and branching tracks (v0.8).** Drive 3D now uses the
loaded map’s shared physical edges and directed service connections to render
nearby rails that belong to other services, including the JFK AirTrain
triangular junction and the Jamaica/Howard Beach split. Shared edges are
drawn once, with a single lane where service is one-way and paired lanes
where both directions operate. Branches continue from their actual mapped
connections instead of ending at the selected route. This inference works
on matching-category built-in and custom services that share physical
edges; mere geographic crossings do not establish track connections.
The detailed A-line corridor profiles and independent NLR loop geometry
remain in place. The scenery and nominal track spacing are illustrative,
and junctions are visual only: AI trains on other services and operational
switches are not implemented.

**Shared station junction refinement (v0.8.1).** When light-rail
services share an actual station approach, connected lanes use one physical
lead through the platform before separate branches diverge. The lead is
rendered only once, instead of overlapping rail meshes at the platform.
Platforms are shortened or moved to a clear side using the neighboring
rail positions; light-rail station platforms are scaled to their shorter
trains. This is inferred scenery, not a surveyed turnout or grade-separated
junction. The original independent NLR balloon and JFK wye behaviors are
preserved.

**Independent station approaches (v0.8.2).** Where two independent,
one-way light-rail legs connect to opposite lanes of a two-way station
approach, the paired tracks stay parallel through the station and
separate beyond the platforms. No switches or additional connections
are created. Platform furniture, signs and passengers are emitted only
where their actual scenery chunk contains a supporting deck; closed
network routes also load the preceding scenery at a circuit departure.

**Marked-terminal turnbacks (v0.8.3).** A designated terminal within a
closed itinerary is no longer treated as an ordinary through stop when
the service retraces its arrival track. True physical dead ends get a
single shared terminal lead and a visible buffer beyond the stop marker.
Manual and automatic drivers must stop and secure the doors before a
two-second cab change; simulated traffic follows the same turnback rule.
A terminal marking on a through track does not create an obstruction.
Completing the chosen full circuit still ends the run.

**Physical traffic and four-track station approaches (v0.8.4).** Traffic
protection considers actual train footprints, repeated/crossing
alignments and terminal throat occupancy, not only distance along the run.
The new **Terminal tracks** setting defaults to an inferred two-berth
layout where a marked reversing dead end has room for the complete
train and its approach; choose Single track to preserve a single berth.
A dispatcher can route the player into the free berth while the AI
train is safely berthed, then hold departure until the shared throat
is clear. Changing the terminal layout preserves the current run and does not
alter the map. A change is queued while a train occupies or reserves a
terminal approach; it applies once both trains clear the affected area.

Shared subway corridors can now distinguish local and express track
groups from stop patterns between common served stations. Where the
groups join at a station, their common running rails are deduplicated
through the platform; platforms are restricted to the merged area and
checked against the neighboring rails. This models the four-track
Franklin Av corridor while preserving the service itineraries. Track
counts, turnout positions and grades are inferred, not surveyed.

**Continuous station geometry and AI terminal return (v0.8.5).**
A shared four-track corridor retains its local/express groups between
consecutive common express stops when both adjoining stretches prove
the same partition. Station approaches preserve the physical lane
spacing, and island decks, tactile edges, fixtures and outer tunnel
walls follow the sampled rails. Independent through corridors at a
shared transfer station ID are inferred on different levels rather
than connected by imaginary switches.

At eligible two-track dead ends (including Woodlawn on the starter
4 service), the leading train stays active after dwelling, changes
cabs and returns through a visible scissors crossover on the opposite
track. The following train is held outside the switch until the
returning consist clears it. The player still completes the chosen
one-way run at the final stop. The crossover requires a sufficiently
long, clear, paired approach outside the platform; an unproven
one-way, shared through or short approach does not receive one.
The track layout and separate levels remain simulated approximations.

**Partial terminals and physical structure clearance (v0.8.6).**
Where one track pair terminates at a station and the other pair
continues, the physical network preserves the four-track station hall
and both island platforms. Only the terminating rails extend to
buffers; the through pair narrows beyond the buffer tips. A sufficiently
long inner-pair approach can also support the AI terminal crossover.
This covers Crown Hts–Utica Av on the 3/4, including custom maps,
without treating the whole station as a dead end. Walls, roofs,
retaining walls, station slabs and separator supports are checked
against the swept physical rail clearance envelope before rendering.
Layouts and elevations remain inferred rather than surveyed.

To test a private custom save without adding it to the repository, run
`BNS_CUSTOM_DRIVE_MAP=/path/to/save.json node tools/test-game.js`
(or set `$env:BNS_CUSTOM_DRIVE_MAP` in PowerShell before running the
Node command). The optional test checks directional service itineraries,
shared-rail geometry, closed-route departure visits and platform clearance
without editing the save.

The cab's speed limit changes with the transit category, served-station
approaches and track curvature. Auto drive anticipates restrictions and
braking distances, automatically opens doors, waits for a category-based
boarding dwell, then closes them and proceeds to the next stop. A simulated
leading train drives the same service; block signals respond to its occupancy.
Clear, Caution and Stop aspects appear in the scene and instrument display.
Automatic protection brakes for excessive speed or unsafe authority, even
under manual control; it releases when the obstruction clears. Traffic can
be switched off for independent practice. There is no leading train on runs
too short to provide separation. The optional Sound button enables original
procedural traction and rolling noise; sound is off by default.

Train geometry and operation remain generic, not exact MTA fleet or signal
logic. The simulation has one leading train and synthetic blocks, not live
positions, dispatch timetables, junction switching or real-world operating
instructions. The existing Windows/local launcher is sufficient; WebGL is
required and no account or external asset server is needed. If graphics or
sound are unavailable, the 2D game remains usable.

## Validate and test

Run the complete release preflight from the repository root before opening or
updating a pull request:

```sh
npm ci --include=dev
npm run validate
npm test
python3 tools/test-launcher.py
```

On Windows, use `python tools/test-launcher.py` if `python3` is not
available. The dependency install uses the lockfile and includes jsdom;
do not rely on dependencies from an earlier working copy.

The **BNS quality gate** GitHub Actions workflow runs the same checks on
Linux and Windows (Node.js 24, Python 3.12) for pull requests targeting
`main`, pushes to `main`, and manual runs. Wait for both
**Quality gate (Linux)** and **Quality gate (Windows)** to pass before
merging. Repository owners can make these checks mandatory in the
branch protection settings after the first successful run; the workflow
alone does not prohibit a merge.

For routing, station, loop or Drive 3D changes, also run the optional
private custom-map test described above when a save is available.
Run it separately from the standard suite, since setting
`BNS_CUSTOM_DRIVE_MAP` selects the custom-map test instead of the normal
game regression. Never upload private saves to CI or commit them.

Validation checks all runtime assets, the canonical and packed demand grids,
optional bundled starter schemas, legacy save fixtures, regional employment
modifiers and JS/Python syntax. Tests run the actual browser scripts and DOM in
Node via jsdom, without CDN or external map services. Tests cover startup
readiness, blank startup, failed startup fetches, deterministic legacy map
scores, saves, station and transfer removal, custom lines and connectors.

## Rebuild regional data

The authoritative generator is `tools/build_metro_data.py`.
Existing generated files already work; rebuilding is optional and requires
network access for any uncached Census inputs.

1. Install Python 3.10+ and pipeline dependencies:
   `python3 -m pip install -r tools/requirements.txt`.
2. Obtain and activate a free [Census API key](https://api.census.gov/data/key_signup.html).
   Set the environment variable `CENSUS_API_KEY` or save only the key in
   `tools/census_key.txt`. Both that file and `.env` are gitignored. Never commit
   a key. Prefer a local environment variable or the hidden prompt in the
   verification command below. Do not leave a key file in the served game
   directory while a local HTTP server is running. The previously exposed key
   must be revoked/replaced by its owner.
3. Run `python3 tools/build_metro_data.py` from the repository root. Downloaded
   Census geometry, population and LODES employment inputs are cached in the
   ignored `tools/metro_cache/` directory. Subsequent runs reuse valid cached
   files. An entirely cached run with valid inputs does not need a Census key.
   Population caches contain only validated population counts and geographic
   identifiers; raw authenticated responses are never written to disk. Invalid
   cached population tables are discarded and downloaded again.
4. Run `npm run validate` and `npm test`. The generator creates:
   - `json/demand.json`: canonical 1,625 × 1,700 decimal demand grid.
   - `json/demand.u32.gz`: lossless gzip-compressed, little-endian UInt32
     hundredths of a rider for fast startup. Browsers without decompression
     support fall back to the JSON grid. If you edit the JSON independently,
     run `npm run pack-demand` to regenerate the packed grid.
   - `geojson/neighborhoods.geojson`: regional neighborhood features.
   - `js/subway-metro-data.js`: county employment modifiers.
   - `tools/demand_metro_preview.png`: demand visualization.

Maintain `json/demand_nyc_original.json` and `geojson/neighborhoods_nyc.geojson`
as original NYC inputs for reproducible reruns. The generator reads those
backups rather than repeatedly expanding its own output. Do not replace them
with regional outputs. `geojson/landmarks.geojson` is a runtime input.

## Verify a fresh data regeneration without changing the game

To check the published game datasets against a fresh Census/LODES
download, use a newly activated Census key and run from the repository root.
On Windows, open PowerShell in the repository folder:

```powershell
py -3 -m pip install -r tools/requirements.txt
py -3 tools/verify-metro.py
```

On macOS or Linux, substitute `python3` for `py -3`. The verifier reads
`CENSUS_API_KEY` from your local environment, or prompts for the key with
typing hidden. It builds in a temporary folder (including an empty download
cache) and compares the generated game files with the current ones.
No game data, saved games, repository files, or existing cache are replaced.
The key is not written to disk by this tool. Do not share your key.

If all 21 original inputs are already in `tools/metro_cache/`, add
`--cached` to reproduce the build without network requests or credentials.

A result of PASS means that all five output files match their existing
content (gzip and PNG are compared after decoding). Exit code 2 means
that data or tooling produced different results; review those differences
before regenerating the game files. Exit code 1 indicates a failed
regeneration. The fresh build can take several minutes and needs internet
access and enough temporary disk space. A successful verification does
not establish that an older exposed key was revoked.

## Repository layout

- `index.html`, `css/`, `js/`, `vendor/`: browser runtime, including local
  third-party libraries and their notices.
- `json/demand.json`, `json/demand.u32.gz`, `geojson/neighborhoods.geojson`,
  `geojson/landmarks.geojson`: game data.
- `game-starters/game-start-2027.json`: bundled 2027 starting map.
- `tools/test-fixtures/legacy-starters/`: retired examples, kept exclusively
  as regression-test data.
- `json/demand_nyc_original.json`, `geojson/neighborhoods_nyc.geojson`:
  preserved generator inputs.
- `tools/`: current data generator, launcher, packer, validation, tests,
  preview and optional inactive-station save cleanup.
- `tools/rm_inactive_stations.py`: optional standalone maintenance utility;
  place a copy of `bns_saved_game.json` in `tools/`, then run the script to
  create `bns_saved_game_active_only.json`. It renumbers stations, so retain
  the original save.
- Retired prototypes, old duplicate datasets and obsolete scripts are available
  in Git history. They are not part of the active runtime.

## Remediation status

See [IMPLEMENTATION.md](IMPLEMENTATION.md) for tested results and remaining
owner-only actions. All-mode rating constants remain unchanged; identical
networks produce the same scores every time. The OMNY fare is separately
calibrated to the 2027 subway baseline.

### Automatic station edits on aligned services

Custom lines, connectors, and other services using **Follow Existing Tracks**
can add a stop inside a saved follow, branch, chained, or custom alignment
without discarding the alignment. Stops are ordered along the drawn route,
then inserted into the appropriate section while preserving its references
and authored waypoints, including pass-through anchors at the ends of
express bypass sections. New physical infill stations subdivide the same
shared edge on other services as pass-through geometry, not passenger stops.
Removing the new stop reconnects the original track; another service still
serving it keeps that physical subdivision. These edits survive save/reload.
Adding a service to an existing off-route station affects only that service.
Removing an original alignment anchor or reference junction still produces
the existing fallback warning instead of guessing a new anchor.

### Low curb and high platforms (Drive 3D)

Open a station's **Edit** menu, then choose **Platform height** in
**Platform and track design** for the required physical platform group.

- **Automatic (service type):** low curb for light rail; high platform for
  Staten Island Railway (SIRR) even if categorized as light rail, and for
  other rail categories, including commuter rail.
- **Low curb (approx. 14 in):** a low boarding deck approximately 350 mm
  above the rendered rail head, inspired by low-floor Hudson-Bergen
  Light Rail vehicles. Use this for any appropriate light rail or
  commuter station.
- **High platform:** the existing full-height boarding deck, including
  high-platform light rail where desired.

Height is independent of side/island type, terminal layout, track count,
labels, length and relative grade. Two groups at the same station may have
different heights. Apply and save the game as usual. Existing saves with
no explicit height use the automatic default. The scenery, furnishings
and the 3D status follow the actual chosen height; rail paths, train
operations, ridership and save topology are unchanged. This is scenery and
platform geometry, not a new rolling-stock or accessible boarding model.

Driving stop boards now mark the front of the train near the departure end
of the serving platform, with the corresponding braking, dwell and door
target. Reverse trips use the opposite platform end. If clearance or an
internal cab reversal requires it, the existing safe anchor is retained.
The map station coordinates and track geometry remain unchanged.

### Explicit shared running tracks (Drive 3D)

Open **Follow Existing Tracks**, choose the service and its From / To
anchors, and select a reference. Choose **Same running tracks** under
Running tracks, then apply. Follow and branch can set separate join and
leave stations; Chain multiple routes applies sharing to each followed
reference stretch, not to the connecting curves. Use multiple saved
sections to change which service is shared at different points. Existing
alignments default to Automatic (local / express), as before.

This overrides inferred local/express track assignment on the selected
physical edges in both supported directions, without changing either
service's stops. Compatible services in the same transit category can
share tracks, including at pass-through stations. Use the same physical
platform group where the services share a station; independent groups
are not silently merged. To change back, edit the saved section and
choose Automatic. Save the game to retain the setting. Existing
custom Loop / Travel Path itineraries use their own editor; this control
does not modify those itineraries.

Explicit sharing uses the physical network model instead of specialized
source-informed track cross-sections when necessary. Scene grades and
structures remain illustrative.

### Alignment maintenance

Open **Follow Existing Tracks** and expand **Alignment maintenance** to see
all currently stale saved sections across the network. The submenu opens
automatically when warnings exist. **Review** loads the saved section when
its service can still be edited. **Remove** deletes that stale section only;
**Remove all stale** requires confirmation and clears the listed warnings
without removing valid alignments, stations, service stops, or transfers.
Save the game to keep the cleanup. A new warning after cleanup can be reviewed
separately; the game does not automatically delete additional sections.

### Loop / Travel Path

Build your service stops normally, then use **Loop / Travel Path** in the
line controls. It is available for built-in lines, custom lines, connectors,
and express services. The editor shows the **ordered travel visits**, not
just the unique list of passenger stations.

- **Close to start** adds a closing segment to the first station.
- For a balloon loop, click or select the junction (a served station or a
  geometry-only point), then choose **Close via selected point & return**.
  This appends the return approach in reverse, including its passenger stops.
- To place a non-station junction, select the point before the desired
  segment and click the map, or use **Split next segment**. Reuse a point
  with **Existing point / Insert visit**. Move a selected track point with
  **Move track point**; every occurrence of that point on the draft moves.
  Move up/down and remove visits to shape double-ended loops, figure-eights,
  partial-loop paths, and multiple circuits. Crossings do not create a
  passenger transfer merely because paths cross.
- **Copy existing track section** inserts a selected portion of another
  service in either direction. On a closed circuit, **Use other arc across
  loop seam** chooses the opposite arc. Copy multiple sections for complex
  paths; point IDs are reused for physical shared-edge drawing. A station
  that is not in this service's unique stop list remains pass-through.
- For a directional split with a turnaround at a served station, select that station and check **Designate selected station as a terminus**. This marks its terminal bullet even when the itinerary passes through it using different approaches. When two distinct approaches meet there, curved tracks automatically leave the station in the same direction to show the turnaround. Uncheck the option to restore the through curve. A retraced single stem already has the terminal shape; ambiguous junctions with more than two approaches keep their existing geometry. A simple closed circle retains its smooth ring where other services branch onto or off it. When a balloon route shares exactly three approaches at a virtual junction with a simple circle and uses both stem approaches, the game automatically displays a triangular railway wye. Each trip follows the appropriate side, with no extra station or change in travel direction. The original editable junction remains in the saved travel path; no manual migration is needed. Junctions with competing or ambiguous geometry keep their original shape.
- Choose **Both directions**, **Forward only**, or **Reverse only** and
  **Apply path**. The draft must include all of the service's assigned stops
  and must start and finish at a served station. Any number of intermediate
  station/junction visits is permitted.
- **Discard draft** reloads the last committed itinerary. **Restore automatic
  route** removes the explicit path and reactivates the previous automatic
  and manual track-alignment rules. Remove individual repeated visits to
  open a custom path without discarding its remaining points.

In Trip Trace, choose Entire line / connector. Closed itineraries offer a
starting station, allowed direction(s), and one circuit or continuous
circuits. The return leg follows the actual track and pauses at served stops
again. Open itineraries are run end-to-end. One-way service direction also
applies to between-station route finding.

Explicit itineraries save in the optional per-line `loop_path` field.
Existing saves do not need migration. The station list remains unique and
ridership and transfers stay station-based. Building beyond the nearest
unambiguous terminal, away from its existing approaches, extends the route
instead of diverting an existing edge. A closed itinerary adds a retraced
stem, including at a marked internal turnaround; an open itinerary extends
its endpoint. The terminal indication moves to the new stop, and the
remaining itinerary and travel direction stay intact. A newly created stop
between existing track points still subdivides the edge in other explicit
itineraries without adding a stop to those services. Adding service to an
already-existing station instead adjusts only the selected service; it
never inserts extra visits into other routes. Automatic service edits
remember whether the station was already a pass-through or a newly
introduced detour, so removing the service restores the appropriate geometry
even after saving and reloading. Unmarked circular
routes continue inserting stops into their ring. Deleting a station removes
its ordinary track point from all affected itineraries, reconnecting the
neighboring stops rather than leaving an invisible bend. An emptied return
excursion is also trimmed automatically. Actual junctions and independent
authored waypoints remain. Removing only one service preserves geometry
where other services still use the same physical track, but reconnects an
unshared ordinary stop. Travel order, direction and surviving transfers are
preserved. On load, older saves with inactive-station coordinates left on
ordinary track sections or abandoned retraced branches are cleaned up
automatically. For other
legacy cases (such as a stop removed from just one shared service), select
**Trim empty branches** in the Loop / Travel Path editor, preview the draft,
and choose **Apply path** or **Discard draft**. For an old accidental shared
detour to an active station (rather than a deleted station), select its
non-served visit in the travel sequence and choose **Reconnect shared detour**.
Applying reconnects that exact approach/visit/departure sequence on other
explicit paths too, only when every served stop can be retained. Discarding
the draft leaves all paths unchanged. A line with fewer than two
stops reverts to automatic routing.

The track-copy tool captures the currently drawn reference point sequence,
rather than creating a continuously linked, editable dependency. For
subsequent route realignments, recopy the relevant section or update the
itineraries independently. Existing alignment locks are retained while an
explicit itinerary is active, but the explicit path takes precedence.
