# Highway route data

`src/maps/data/north.json` and `south.json` contain simplified (80 m sampled)
road-centreline coordinates, road elevation samples, and exit names from the
public route packs served by [Berkelana](https://kelana.ridhuandaud.my/).
The original packs identify their road source as the Geofabrik
`malaysia-singapore-brunei-261209.osm.pbf` extract (9 December 2026) and
attribute road data to **© OpenStreetMap contributors, ODbL 1.0**. Their
elevation attribution is **AWS Terrain Tiles (SRTM)**. We also credit the
Berkelana project for the processed route packs.

The route datasets in this repository are offered under the
[Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
This data notice does not change the licence of the app's original source code.

Processing: every twentieth 4 m path point was retained, plus the final point;
the corresponding 2 m elevation sample was retained, and exit names/distances
were copied. Other Berkelana artwork, car models, textures and terrain tiles
were not copied.
