# Shape approach on map

When **Apply groups** reports divergent station approaches for an Advanced
track layout with automatic bearing, choose the incoming or outgoing route
section beside the warning and click **Auto-shape approach**. The track
editor opens directly on that section with an automatic curve preview.
Click **Apply & return** to save the selected track section and return to
your station draft. Check the remaining approaches, then Apply groups.

The automatic fitting uses the compatible platform axis and the direction
of the service's other approach when available. It reserves straight track
for the longest selected consist and the station fan, and fits an arc with
the transit category's radius target, checking the proportional spline as
well. The proposed curve may detour farther than a manually plotted point.
If there is insufficient space, no geometry is replaced. These are simulator
design targets, not surveyed railway clearances or a guarantee of real-world
track construction feasibility.

If you already applied a station bearing or have a short hand-plotted
approach, use **Check & auto-shape approaches** inside its Advanced group.
The choices prioritize divergent or short station leads. You can preview
an existing independent custom path, flip an ambiguous approach side, or
restore the original points before saving.

For manual control, choose **Shape approach on map**. Click empty map space
in order from From to To to align the end of the curve with the intended
station axis, or click Generate curve to try an automatic suggestion.

Click **Apply alignment**, then **Return to station**. The original station
draft is retained and the approach is checked again. Apply the groups only
after the geometry is correct. Returning without applying discards the
waypoint draft, but does not undo alignments already applied.

An exact healthy custom path is reopened with its saved waypoints. Larger
or shared alignments and explicit travel paths must be edited in their own
editor to avoid replacing unrelated geometry. No passenger stops are added,
and no new save format is required.
