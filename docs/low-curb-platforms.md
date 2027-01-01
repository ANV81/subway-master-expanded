# Low curb platforms

Optional per-group `design.height` (low/high; absent is automatic) is
validated, saved and exported to both the connected physical network and
served/pass-through station visits. Automatic height is low for light rail
except the Staten Island Railway (SIRR), which defaults to high even when
labeled light rail. Other categories default high. Explicit low/high
choices override the automatic default for that physical group.
It is independent of the existing side/island plan, relative station grade,
track count, platform length and terminal type.

The model uses an illustrative low deck at 0.59 m above the track datum,
or 0.35 m above the 0.24 m rendered rail head. The existing high deck is
unchanged at 1.14 m. Low-platform context: Transportation Research Board,
*Light Rail Transit News*, Vol. 14 No. 1, "Progress Report: Hudson-Bergen
Light Rail," pp. 6–7 (1999), describes the 350 mm low-floor area and
vertically aligned boarding platforms:
https://www.trb.org/publications/lrtnews/lrtv14no1.pdf#page=6

Platform cross-sections, warning strips, retaining/deck slabs and
neighboring placed groups use their actual height for collision and
rendering checks. People, signs, furniture, railings and open-air shelters
are deck-relative; tunnel overhead structures remain unchanged.
Ordinary surface fencing does not block the low curb boarding edge.
Mesh regression checks actual vertex elevations and prop footings, not
just the saved field. No route paths, service orders, train model or
boarding logic are changed. This is a visual simulator dimension, not
a surveyed or certified accessible platform design.


## Driving stop boards

Keep station-centre chainages for rendered track geometry, elevation and
station plans. Compute separate directional cab stopping chainages from
platform spans adjacent to the actual selected rail. Boards sit near the
departure edge with an inset, respect neighboring station distances and
buffer clearance, and share one target with the HUD, manual door
interlock, automatic driving and AI arrivals. Internal reversing noses
retain their protected anchor; clearance-constrained platforms fall back
to the original anchor when no safe departure-edge location is available.
Complete loops share the same departure board across the lap seam.
Returning AI uses the opposite platform end rather than the outbound
stop marker. No map coordinates, authored track paths or save topology
are rewritten.
