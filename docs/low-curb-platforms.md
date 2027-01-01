# Low curb platforms

Optional per-group `design.height` (low/high; absent is automatic) is
validated, saved and exported to both the connected physical network and
served/pass-through station visits. Automatic height is low for light rail
and high otherwise; an explicit choice affects only that physical group.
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
