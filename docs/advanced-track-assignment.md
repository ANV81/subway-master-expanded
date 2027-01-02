# Advanced track assignment

This is an optional physical station layout. It does not add or remove
passenger stops, edit the route's order, or connect unrelated lines on the map.

## Build a station

1. Build the passenger routes and add the same station to each service that
   should stop there. For a service that must pass without stopping, use its
   existing track alignment instead.
2. Open the station's **Edit** button. Assign the relevant services to one
   physical platform group. Add separate groups with different levels for
   independent or stacked corridors.
3. Choose **Advanced track assignment** under the group's layout. Select
   1–12 physical tracks, optional track labels, and a station bearing.
   The bearing is the direction in which you look along the station:
   0 = north, 90 = east, 180 = south, 270 = west. Tracks are numbered left
   to right when looking in that direction. End A is behind you, End B ahead.
4. Set each rail's A and B end. **Auto** joins an existing assigned service
   approach, or provides a buffer when the end has no approach. **Buffer**
   explicitly closes an unused end. **Open rail** extends that end without
   buffers or an onward service connection. **Merge into track N** joins an
   actually connected track at the same station end, beyond the platform.
   Keep used service approaches on Auto. To continue a service, add its
   onward stops in the route editor, not by setting an open rail.
5. Select the platform gaps. For six tracks, gaps 1/2, 3/4 and 5/6 give
   three separate island platforms. The leftmost/rightmost checkboxes
   provide side platforms. These choices override the legacy platform type.
6. In **Advanced track assignments**, choose a track for each direction of
   each available service. The destination appears above the dropdown.
   Multiple services can share one track. A service that ends here and
   reverses must use the same berth in both directions.
7. Choose platform height, environment, optional minimum platform length
   and lateral offset as needed. Automatic length uses the longest configured
   train that serves the group. Existing map geometry still limits the
   space available; the simulation reports a clearance constraint if a deck
   cannot attain the requested length.
8. Apply groups. Reopen Edit to review or adjust the saved design. Run the
   service in both directions and check the assigned track indicator, platform
   clearance, stop marker, and approaches. No changes are made until Apply.

## Example recipes

| Example | Groups | Rail allocation | Platform gaps |
| --- | --- | --- | --- |
| Hoyt-Schermerhorn | One six-track group (bearing about 107° on the tested map) | P 1/6, A/C 2/5, G 3/4; other independent services in their own groups | 1/2, 3/4, 5/6 |
| Utica Avenue | Upper group of four (about 100°), lower group of four (about 330°, level -1) | Upper A/C family uses the desired local/express pairs; lower P and W use separate pairs | 1/2, 3/4 on each level |
| Hempstead | Six-track HRT group (about 90°), separate LIRR group | East-side terminating services on 1/2, west-side terminating services on 5/6; 3/4 can serve onward through routes if the route editor connects them | 1/2, 3/4, 5/6 |

These bearings are starting points, not universal requirements. Which of
each pair is the forward track depends on the route's own direction shown
in the editor. For opposite-end stubs: put buffers behind the east-side
arrivals and ahead of the west-side arrivals; keep their actual approaches
on Auto. Unused physical tracks are not scheduled passenger routes.

A service's assigned platform track is honored in a 3D drive in either
direction. A same-berth terminating train can reverse in place without a
scissors crossover. The existing simulated leading train remains live,
with the arrival held until the returning train has cleared the conflict.

## Current limits

* Independent physical groups on different levels are supported.
* Advanced assignments presently require a non-loop service visiting the
  station once. The existing automatic and loop layouts remain available.
* A through service must enter and leave the opposite ends of its chosen
  station track. Adjust the station bearing or map alignment if an approach
  arrives across the station or turns back on the same side.
* A merge into an unconnected rail or an occupied end configured as a buffer
  is rejected by geometry validation. Open rail is a physical extension,
  not a new route or an independently dispatched train.
* The simulator still runs the selected service and its normal leading train,
  not a full timetable of all services. Track assignments are physical,
  not dynamic interlocking or dispatch schedules.
* A platform group uses one compatible transit category. Keep unrelated
  corridors or incompatible vehicle categories in separate groups.
* Existing maps and legacy layout settings remain unchanged unless you
  select the advanced layout. Restore automatic removes the saved design.
