# Configurable terrain transitions

Two consecutive physical stations with explicit, different environments now
form one continuous interstation terrain profile. Previously, the two local
station zones faded into the route's inferred grade. This could briefly
resurface an underground train before dropping it into an open cut.

The default is **Smooth ramp**. The ramp fits between protected station
approaches, begins and ends level, and never returns to the inferred
baseline in the middle. A real tunnel still ends at a portal: the rail grade
is smooth and daylight fades around that point. An exposed ramp below street
level remains in a trench until it clears the ground plane. Manual terrain
overrides in Drive 3D still take precedence. An Automatic station remains a
break in authored corridor inference.

## Choose the portal

1. In each station's **Edit** menu, select the desired environment for the
   service's physical platform group (for example, Underground and Open cut).
2. Open **Drive 3D**, choose the service, and select **Configure terrain
   transitions** in the route planner.
3. Choose the pair of consecutive physical stations. The listed names and
   environment types identify the section. The forward physical route order
   stays the same when you select reverse driving.
4. Choose **Smooth ramp** or **Hillside / compact portal**.
5. Move the **Portal / environment change point** slider. The percentage is
   measured along the sampled track from the first station, not in a straight
   line. The orange map marker displays the fitted point. **Locate point on
   map** centers the map there.
6. Set ramp length in metres, or leave 0 for automatic. The compact style
   automatically chooses a shorter grade transition and a shorter daylight
   fade; it is an illustrative terrain profile, not surveyed topography.
7. Review the fitted distance, approximate peak grade, and any clearance
   constraint. Actual 3D geometry/fleet selection can constrain the fit.
8. **Apply transition** saves only the physical terrain control, not a new
   waypoint, station, passenger stop, or service. **Reset section** restores
   its default, and **Clear all saved transitions** also clears stale entries.
   Unapplied edits are discarded if you leave the editor or change service.

## Example configurations

* Underground to open cut: use the default 50% smooth portal and automatic
  ramp for a continuous climb. Select a different percentage to place the
  actual tunnel exit.
* Underground to open cut on a hillside: select Hillside / compact portal
  when a more pronounced exit among the surrounding terrain is preferred.
  The marker can be shifted toward either station, with the ramp fitted to
  available clear track. The same control applies to reverse travel.

## Scope and compatibility

* Matching station environments still establish one uninterrupted corridor.
  A single authored station next to an Automatic station retains the existing
  local environment behavior.
* Settings belong to the selected service and are keyed by the two physical
  station IDs. They do not create a passenger link. If a station is inserted
  between them, the old pair is not silently transferred to a different
  segment. Repeated occurrences of an identical pair do not take a custom
  setting because the physical visit would be ambiguous.
* Shared rendered rails on the selected itinerary follow the same profile.
  A separately selected service has its own saved transition choices; use
  matching settings if overlapping services need the same customized portal.
* A requested portal or long ramp can be constrained by platform space and
  very short station spacing. The editor reports a fitted approximation.
* Existing save files need no migration. New settings are optional and
  saved with the service. No geographical elevation model is inferred.
