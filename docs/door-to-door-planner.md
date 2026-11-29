# Door-to-door trip planning

1. Open **Plan** and enter your pickup and destination. Choose **Find address**
   for matching Indian addresses, or **Choose on map** to place an exact pin.
   You can label the pin yourself. A city-only search is still supported for
   known cities, but its endpoints are approximate.
2. Compare journeys by travel time, suggested transfers and estimated fare.
   A selected map point is carried into the first or last segment. Connections
   to city hubs and public-provider timetables remain estimates.
3. Choose **Check availability** on a journey. TravelOne rechecks listed
   partner-route seats for the requested group, but that inventory isn't
   date-specific. The operator must confirm the departure. For providers without
   connected production booking APIs, use the lookup links or the operator’s
   ticket counter. Check all legs with their operators before paying for any of
   them. This planner does not place a booking or take payment.

**Address services:** The public [Photon](https://github.com/komoot/photon#demo-server)
endpoint receives typed text only when the traveler actively chooses **Find
address**. Avoid entering sensitive details in address search: looking up a
nearby public landmark and then adjusting and labeling the pin keeps the address
text out of Photon. Opening the map requests standard
[OpenStreetMap tiles](https://operations.osmfoundation.org/policies/tiles/)
for the area displayed. No address text is sent through these tile requests.
The geocoder is rate-limited, best-effort, and has no SLA. It should be replaced
with a capacity-appropriate geocoder and tile provider before sustained high-volume
traffic; no new accounts or paid services are required for this pilot.
