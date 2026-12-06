# Campus floor map

`web/campus-data.json` is a local snapshot of the floor geometry published by
https://campussy-alpha.vercel.app/ (retrieved 2026-09-28). Coordinates are schematic
drawing units, not metres. Source descriptions and restrictions are retained per
floor. No runtime dependency on Campussy. There are 19 corpus floors plus two
shared entrance floors, with 320 spaces in total.
The sixth floor of corpus 3 follows the source's eighth-floor-based plan; the
source marks its dimensions approximate. Do not infer missing room numbers.

## Layers

- `campus-data.json`: versioned building/floor records, room polygons, doors,
  corridors, local navigation nodes/edges and known inter-building connections.
- `campus-model.js`: floor and room indexes, search, geometry bounds. No DOM.
- `campus-map.js`: SVG rendering and viewport, room selection, building/floor
  controls. Rotation for narrow screens changes presentation only.
- `campus.css`: theme variables inherited from the portal.
- `campus-routing.js`: a graph built from corridor edges and explicit doors,
  Dijkstra search, route stages, and floor transition instructions.
- `campus-navigator.js`: endpoint search and room actions, mode selection,
  validation, manual previous/next step controls.

## Navigator

Room `key` is stable and globally unique: `building:floor:roomId`. Room number
alone is not an identity: two laboratories have number 3510, and amphitheatres
have separate entrances on adjacent floors. Keep these as separate endpoints.

`floor.navigation.nodes` maps local node IDs to coordinates. `edges` holds
explicit traversable connections from the source. Each room has `door` and
`access`, or multiple `doors` with separate access nodes. `routable:false`
excludes a room from normal routes. Source graph edges must not be synthesized
across visible gaps or between nearest rooms.

Top-level `connections` stores explicit inter-building passages with floor and
node references, including passages between DIFFERENT floor numbers. Adjacent
vertical connections reference room doors, generated from the source's matching
stair connectors and lift shaft IDs. Connections through the shared entrance and
internal courtyard are retained. The exterior-only staircase on corpus 3 floor 1
does not connect directly to the ground-floor hall.

The router namespaces local nodes by floor and adds independent door nodes.
Multiple classroom doors are not connected through the classroom: they can only
serve as alternate query endpoints. Closed spaces and emergency exits are excluded.
Stair/lift preferences filter edge types, with an explicit no-route response when
the requested path is unavailable. A lift-only route is not an accessibility claim.

Consecutive changes in one stairwell or lift shaft collapse into one instruction.
The map renders floor-local segments only; it never draws straight lines across
different floors. Floor navigation is manual; there is no indoor position tracking.
Weights rank schematic paths, not walking metres or times. No calibrated shortest
walking time or accessibility guarantee is claimed.
