# Drive 3D fleet foundation and detailed models

In the **Drive 3D** route planner, select a service and choose **Drive 3D fleet**.
The menu shows appropriate fixed formations for that transit category (and SIR).
The length and vehicle count appear beneath it. Choosing a fleet assigns it to
the selected route; save your game normally to persist the assignment. A
connector inherits the main line's choice until you choose its own. Choose
Classic train to opt out, or choose inheritance on a connector to follow its
parent again. AirTrain services can select the JFK or Newark vehicle below;
unassigned services keep the original train. Existing maps remain opt-in.

The original car count and 16.65 m pitch remain the fallback for maps/snapshots
without fleet metadata. Unknown or category-incompatible IDs safely fall back
to the classic train. Deleted slots cannot retain their previous fleet.

The registry has 56 selectable formations. It distinguishes coupling
pitch, body envelope, door positions, side, leaf count, bogies, cab and
trailer/locomotive roles, two-deck vehicles, articulated sections, platform
type, approximate power/brake characteristics and both consist orientations.
One 5-section LRV is one vehicle, not five conventional railcars. A coach train
includes its locomotive in its length; reversing the train reverses the
ordered units rather than replacing the locomotive with a cab. AI traffic
currently operates the selected service's same fleet and formation.

The renderer, dispatch, collision envelope, camera trailing position and
terminal geometry now read the same actual consist length and section poses.
Platform auto heights use the selected sill height; explicit physical
platform group overrides retain priority. Longer inferred platforms gain
room where track geometry permits; authored short platform and terminal
geometry is not guaranteed to accommodate an arbitrary long train.

## Detailed model pass

All 56 selectable formations now use 61 role/section-specific rigid unit
definitions with original, reference-informed visual profiles. No existing game
models or downloaded photographic textures are used. The classic fallback stays
unchanged. Models distinguish old and new subway faces and seat styles, PA5,
Kinki Sharyo articulated LRVs, M3/M7/M8/M9 and Arrow III families, Shoreliner,
Comet V, C3 and MultiLevel coaches, and the configured commuter locomotives.
Individual window openings, tinted transparent panes, physical sliding door
leaves, shaped car ends, saloon furniture, cab desk/partition suggestions,
lighting, window/door information panels, luggage racks, bogies and roof
equipment replace the initial proxy bodies. Subway route markers use the
existing original BNS sign atlas.

Open-gangway and articulated vehicles have a continuous aisle inside each
coupled set. The renderer sweeps accordion connections between actual rigid
vehicle end poses, including on curves. Boundaries between independently
coupled sets have cab ends, not walk-through corridors. Car identity and
orientation are retained through a turnback; head/marker lamps and door
animation follow the direction and correct platform side.

**Inspect the interior:** Select a fleet, launch Drive 3D, and click
**Interior** in the camera bar. Choose a passenger car or articulated section
with the adjacent selector. Double-deck coaches have Lower, Upper and
Vestibule views. The locomotive is excluded from passenger views. This camera
moves with the actual rigid car and preserves the chosen physical vehicle
during reversals. The classic fallback disables Interior. The driver controls
remain available; this is not a separate passenger game mode.

Detailed geometry is cached per unit/role, door position and end connection
and transformed on the moving vehicle. The local cache is bounded to 24 MiB;
glazing is rendered in a separate blend pass after opaque geometry.

**Limits:** This is the first detailed procedural art pass, not a fully
measured museum-grade replica. Many door positions, seating capacities,
section lengths, interior layouts, livery details, and nose proportions are
representative until verified against dimensioned drawings and per-vehicle
interior photos. Not every fleet variant or historic vehicle is in the current
catalog. Accurate working cab controls, passenger walking/boarding, collision
within saloons, functional bathrooms, exact low-floor steps and traps,
operating overhead catenary, door-by-door platform coverage and traction/loading
gauge checks are future work. Selecting a long or wide fleet is not an
engineering certification of track or structure clearance. No saved map is
silently assigned a fleet.

## Airport people movers

Both authentic vehicle families are selectable on **AirTrain** category lines:
JFK ART 200 (one, two, three or four independent double-ended cars) and Newark
Von Roll Mk III (one permanently coupled six-car train). JFK uses the vehicle
manufacturer's 17.602 m coupling pitch, 3.20 m overall width, 3.810 m
top-of-rail height, 1.118 m floor, two 1.83 m doors per side and 12 m truck
centres. Automatic station height uses that floor. Door positions and body/
saloon fittings are representative. Its rail mesh includes a centre LIM
reaction strip and steel-wheel trucks.

Newark's existing 100 ft (30.48 m) six-car configuration has seven bogies,
including five shared between cabins, and separate passenger compartments
rather than open gangways. Its short white/burgundy cars use red seating,
glazed cab ends, one door per side per car and rubber-tired bogies above a
straddle beam. The overall consist length and seven-bogie configuration are
documented; individual section pitches, width, height, floor, door dimensions,
guideway cross section and speed/brake profile are nominal estimates. The
guideway is rendered as a beam on the selected corridor, including curved
network lanes, without steel running rails/ties. Unrelated network lanes
continue to render conventional rail. The existing track, clearance and
signalling solver remains shared; realistic rotary beam switches, dedicated
platform screen door synchronization, and exact platform horizontal gaps are
not simulated by this fleet patch.

Both are driverless reference models, so there is no fictitious cab furniture.
Use Auto drive for unattended operation or manual simulator controls. The
Interior camera offers Saloon and, on cars with panoramic ends, Panorama.
JFK and EWR choices are saved per service/connector and never auto-assigned to
an existing map. Newark's planned replacement is not modeled before service.

* [Bombardier JFK ART technical sheet](https://www.yumpu.com/en/document/view/50946445/advanced-rapid-transit-system-bombardier);
  [TRB Light Rail to the Airport](https://www.trb.org/publications/lrtnews/lrtv14n2.pdf);
  [Mineta Transportation Institute JFK AirTrain case study](https://transweb.sjsu.edu/sites/default/files/pdfs/research/2503-cs2-jfk-airtrain.pdf).
* [Port Authority EWR program briefing book, existing system](https://www.panynj.gov/content/dam/port-authority/business-opportunities/pdf/airtrain-ewr-program-briefing-book.pdf);
  [EWR replacement final environmental assessment](https://www.panynj.gov/content/dam/port-authority/about/studies-and-reports-pdfs/EWR-AirTrain-Replacement-Program-Final-EA.pdf);
  [Newark interior photo](https://commons.wikimedia.org/wiki/File:EM_Air_Train_Interior_(3627268609).jpg);
  [Port Authority redevelopment schedule](https://www.panynj.gov/redevelopment/us/en/ewr.html).

### Reference basis

* NYC Metro Fleet Master Reference (January 2027); [NYC Subway car interiors](https://www.nycsubway.org/wiki/Car_Interiors).
* [R211T interior reference photo and introduction](https://www.planetizen.com/news/2024/02/127433-new-york-city-debuts-roomier-subway-cars).
* [PA5 interior photo](https://commons.wikimedia.org/wiki/File:PATH_Kawasaki_PA5_5126_Interior.jpg) and [2009 ERA Bulletin, PATH introduction](https://erausa.org/pdf/bulletin/2000s/2009/2009-08-bulletin.pdf).
* [Kinki Sharyo NJ Transit manufacturer sheet](https://www.kinkisharyo.com/wp-content/uploads/2015/08/NJT3.pdf) and [NCS equipment FRA filing](https://downloads.regulations.gov/FRA-2000-7335-0001/attachment_1.pdf).
* [MTA 20-Year Needs Assessment, passenger vehicles](https://future.mta.info/documents/20-YearNeedsAssessment_ReportandAppendix.pdf), [M8 interior description in Connecticut testimony](https://www.cga.ct.gov/2010/exndata/tmy/2010SJ-00019-R000316-James%20Cameron-TMY.PDF).
* [NJ Transit 2014 commuter fleet guide](https://content.njtransit.com/sites/default/files/pdfs/njt_commuter_rail_fleet2014.pdf) and [NJ Transit MultiLevel interior design](https://www.njtransit.com/press-releases/new-multilevel-rail-cars-dedicated-9-new-jersey-communities).

Regression coverage: full catalog lengths, single/double LRV formations,
coach/locomotive reversal, route/category fallback and mode-specific platform
heights, real mixed-length collision envelopes, renderer vertex finiteness, model geometry and glazing, platform-side door motion, interior cameras and physical orientation, connected-set boundaries,
planner selection and inheritance, save fields and legacy regression suites.
