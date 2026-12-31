# Highway route data

`src/maps/data/north.json` and `south.json` contain simplified (80 m sampled)
road-centreline coordinates, road elevation samples, and exit names from the
public route packs served by [Berkelana](https://kelana.ridhuandaud.my/).
The original packs identify their road source as the Geofabrik
`malaysia-singapore-brunei-261209.osm.pbf` extract (9 December 2026) and
attribute road data to **© OpenStreetMap contributors, ODbL 1.0**. Their
elevation attribution is **AWS Terrain Tiles (SRTM)**. We also credit the
[Berkelana project](https://kelana.ridhuandaud.my/) by Muhammad Ridhuan Daud for the processed route packs.

The highway camera modes take design inspiration from [Strada · Passo Sera](https://github.com/Leonxlnx/Strada)
by Leonxlnx and Strada contributors ([MIT](https://github.com/Leonxlnx/Strada/blob/main/LICENSE)).
The camera implementation here is original.

The route datasets in this repository are offered under the
[Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
This data notice does not change the licence of the app's original source code.

Processing: every twentieth 4 m path point was retained, plus the final point;
the corresponding 2 m elevation sample was retained, and exit names/distances
were copied. Other Berkelana artwork, car models, textures and terrain tiles
were not copied.

## Optional online data
KL–Karak and LPT1 are approximate OSRM driving routes between waypoints, not
surveyed expressway alignments. Road geometry and optional Overpass building
footprints: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright),
ODbL 1.0. Building heights are estimated when tags are absent. Elevation and
cross-sections use [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/)
(Terrarium, zoom 10; [source credits](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)).
These services receive route coordinates, not the player's device location.
