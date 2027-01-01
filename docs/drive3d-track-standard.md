# Drive 3D track design standard

Drive 3D is a schematic simulator. The map and its legal service paths
are authoritative for connectivity. Dimensions are visual design targets,
not surveyed railway engineering specifications.

## Shared metric policy

The map and Drive 3D load `js/track-standard.js`. The map displays
schematic coloured service strokes (not scale-width rails); its underlying
controls and 3D route snapshots use the same metric curvature targets.
Rail gauge is 1.435 m between the inside running faces of the railheads.
Ordinary paired track centres are 4 m apart; express/platform layouts retain
their separate, wider clearances. These values are game defaults, not a
certification of actual railway design. Controls stay within 32% of the
shorter adjoining segment and grow on bends when the target radius calls
for it. Drive 3D samples those map curves at approximately 3 m intervals
and subdivides physical meshes more finely on sharp bends. Speed limits
use the tightest sampled local physical radius in each limit interval.

## Station and curve rules

- Prefer a straight station tangent, with the turnout or curve beginning
  outside the platform. The target platform lengths are 176 m for subway,
  210 m for commuter rail and 84 m for light rail and AirTrain. Shorten
  the deck where the available alignment or running-track clearance demands it.
- Maintain a 4 m centre-to-centre spacing on ordinary paired tracks.
  Use a common tangent and continuous curve for reciprocal station approaches.
  Render a shared portion once, without deleting either legal service path.
- At reciprocal light-rail junctions, derive both sides of the station
  throat from the connected, bidirectional legal movement graph. This
  covers Y and multi-arm fans without a station-name exception. A shared
  all-ending light-rail hub with geographically compatible approaches
  can receive a common two-track terminal and buffers. Separate one-way
  and disconnected corridors retain their own topology.
- At a reciprocal three-arm AirTrain junction, identify the common stem
  from the permitted connections, keep the station on a shared two-track
  lead, then diverge outside it. A one-way track must not acquire an invented
  opposite rail. Existing independent balloon and express/local layouts
  retain their specialized geometry.
- New inferred station transitions are tangent-matched cubic curves.
  The minimum target radius in the preflight check is 70 m for subway,
  100 m for commuter rail and 45 m for light rail and AirTrain. If the
  available approach cannot fit, the reciprocal light-rail fitter tries
  alternate tangent headings and shorter platform leads, then lower
  radius targets (25 m and 12 m) with curvature-based speed restrictions.
  If no supported geometry fits, retain the existing alignment rather
  than move stops, reorder the itinerary or invent a connection. These are
  simulator targets, not claims about minimum permitted real-world radii.
- Platform faces and props must clear every connected running track.
  A visual improvement must not change stop order, station distances,
  route direction, passenger transfers or the authored map.

## Terminal configuration

Open a station's **Edit** dialog and choose a terminal layout for each
physical group. The selected value is saved with the group; Apply keeps the
dialog open. Older saves without a layout retain automatic behavior.

| Layout | Intended use |
| --- | --- |
| Automatic | Infer from connected paths and available room. |
| Through station | A corridor with a continuing route. |
| Single-track stub | A physical dead end reached by one approach. Arrival and departure share one buffered rail. |
| Two-track stub | A dead end with two track berths, where approaches and train length allow. |
| Mixed through / terminal | Continuing and terminating services in the same physical corridor; preserve the through rails. |

The editor checks the requested layout against the authored paths before
applying. Drive 3D independently checks physical geometry. Incompatible or
unsupported arrangements retain safe automatic geometry and display a layout
fallback, rather than adding a buffer to a continuing running track.
A saved terminal choice takes precedence over the generic loop-terminal
track-count control when supported. Special reference-based A-line scenery
continues to use its existing geometry; an override is not guaranteed there.
A mixed layout does not create an extra pair of rails just because one
service ends at an otherwise shared through platform.

## Reference calibration

The following user-supplied DJ Hammers Transport front-window references
can guide future route-specific scenery reviews:
- [7 Express toward Manhattan](https://www.youtube.com/watch?v=ukOHqdPbYYg)
- [J toward Jamaica Center](https://www.youtube.com/watch?v=raudr5dlEfo)

Record station and direction, observed running track count, platform type,
merge location, grade and scenery, then compare to the actual map and
available public station records. Footage illustrates appearances and is
not a survey; do not infer precise curves or dimensions from a frame alone.
Use synthetic regression fixtures for shared junctions and terminal
layouts; keep private saved maps out of the repository and CI artifacts.
