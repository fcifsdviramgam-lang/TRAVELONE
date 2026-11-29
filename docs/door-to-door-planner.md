# Door-to-door planner

The homepage opens a single planner. An exact plan starts with two confirmed locations:
select an address result, use a map pin, or use GPS for pickup. City or street
centerpoints from address results open the map rather than acting as entrances.
For early research, use **Explore by city only**; those are labeled area estimates.
The form does not start a search until the traveler asks. Exact locations go in
the search request body, not a shareable URL. Explicit address lookup still
uses Photon; map imagery uses OpenStreetMap.

Exact journeys preserve the first pickup and final drop-off coordinates. Local
searches in the same supported hub area do not use intercity train/bus estimates.
For intercity searches, modeled rides to and from the station, terminal or airport
are part of the time and fare. Partner city-level boarding locations still need
confirmation. Return searches reverse the selected doors. Multi-city searches
require confirmed locations per stage and review each stage separately.

TravelOne's route map is a schematic, not road navigation. Schedules, road
distances, transfer time and fares are estimates unless marked as listed.
No availability check reserves seats, books a ride, or charges anyone.
Travelers check and approve each booking with the operator.

**Provider and map limits:** Listed partner inventory is not date-specific.
Confirm the boarding point, departure, and final fare directly with the operator.
The [Photon public endpoint](https://github.com/komoot/photon#demo-server) is
rate-limited and best-effort. For a private address, look up a nearby public
landmark, then move and label the pin. [OpenStreetMap tiles](https://operations.osmfoundation.org/policies/tiles/)
receive the map area but no address text. Before sustained high-volume use,
move both services to capacity-appropriate providers.

**Pickup and drop-off providers:** Review a journey to see Uber, Ola, and Rapido
options directly under eligible pickup and final drop-off legs. The same
options are available for direct rides and unfinished saved ride legs.
Copy individual details or the whole leg before opening a provider. The links
do not pass addresses, pin coordinates, booking references, or scheduled
times. The traveler picks one provider and checks city coverage, ride type,
fare and scheduling in that provider. Uber Reserve and Ola Outstation are
separate resources, and Rapido advance scheduling is not verified by TravelOne.
