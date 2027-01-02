# Mixed through / terminal stations

Use the station popup's **Edit** button. Assign the continuing and terminating
services to the same physical platform group, then select **Mixed through /
terminal**. The passenger route and stopping itinerary are not changed.

| Setting | Result |
| --- | --- |
| Physical tracks: 3, center | One bidirectional terminating berth between two through tracks |
| Physical tracks: 3, outer | One bidirectional terminating berth outside the through pair |
| Physical tracks: 4, center | Two central berths with the through tracks outside |
| Physical tracks: 4, outer | Two outer berths alongside the inner through pair |
| End at buffers | Buffer stops only on terminating berths |
| Continue and merge | Unbuffered rails extend beyond the platform and join the existing through alignment |

Automatic or island platforms serve the center berths. The physical station is
built consistently for both directions and for the selected through or ending
service. Set track labels in physical order. The current implementation uses
one primary bidirectional ending berth per mixed group; the additional berth
in a four-track group is physical trackwork, not a separate passenger route.

The automatic platform target takes the longest configured serving consist into
account. A manually entered platform length is a minimum design preference;
the actual mapped approaches can still constrain the deck or prevent the
requested throat fitting. The 3D status shows a layout fallback/constraint
when geometry cannot support the requested design. An explicitly positioned
mixed station expects its ending approaches on one side of a through pair.
A station with independent corridors should use separate physical groups.

A three-track stub uses its shared lead for reversing traffic, without
scissors crossovers. A terminal with a usable opposite-direction track uses a
physical turnback where possible; otherwise the train reverses on its occupied
rail. On a single-track return, an opposing train must be held clear until a
passing route is available. Trains do not vanish or jump sideways at the cab
change. Loops keep their existing authored reversal behavior.

Settings are optional and saved per platform group. Older maps without
these settings continue to use automatic inference.
