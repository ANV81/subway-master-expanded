# Drive 3D fleet foundation (geometry previews)

In the **Drive 3D** route planner, select a service and choose **Drive 3D fleet**.
The menu shows appropriate fixed formations for that transit category (and SIR).
The length and vehicle count appear beneath it. Choosing a fleet assigns it to
the selected route; save your game normally to persist the assignment. A
connector inherits the main line's choice until you choose its own. Choose
Classic train to opt out, or choose inheritance on a connector to follow its
parent again. AirTrain and unassigned services keep the original train.

The original car count and 16.65 m pitch remain the fallback for maps/snapshots
without fleet metadata. Unknown or category-incompatible IDs safely fall back
to the classic train. Deleted slots cannot retain their previous fleet.

The initial registry has 51 selectable formations. It distinguishes coupling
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

**Preview limitations:** Model bodies are original dimensioned procedural
proxies, not accurate replicas yet. Many body envelope, door positions,
section lengths, bogie and performance values are nominal/illustrative.
Passenger walkable geometry, real interior fittings/cab layout, precise
open gangways, articulation bellows, working steps/traps, door-by-door
platform coverage, loading gauge/traction compatibility and overhead catenary
are still future development. Selecting a long or wide fleet is not an
engineering certification that the user's map provides enough platform or
structure clearance. All existing saved maps remain opt-in. Research basis:
NYC Metro Fleet Master Reference (January 2027); Kinki Sharyo 3-section
manufacturer dimensions, NJDOT NLR engineering summary, NJT 2014 commuter
fleet strategy, NYCT model references and LIRR/MNR public fleet information.

Regression coverage: full catalog lengths, single/double LRV formations,
coach/locomotive reversal, route/category fallback and mode-specific platform
heights, real mixed-length collision envelopes, renderer vertex finiteness,
planner selection and inheritance, save fields and legacy regression suites.
