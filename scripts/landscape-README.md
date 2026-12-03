# Pagosa Landscape Batch 01

Production job: `ba7c578d-2912-4f91-9280-52cca39b643e`.

Open Asset Forge at http://localhost:5290/?job=ba7c578d-2912-4f91-9280-52cca39b643e or Skydancer at http://localhost:8089/ on the connected PC. Refresh Skydancer after installation. The phone equivalents use the PC's LAN address and the same ports.

## Delivered

- 18 reusable landscape modules, each exported as Hero, Game and Background GLBs: roads, two- and four-lane highways, a T junction, a bend, gravel track, shoulder, sidewalk, curb, driveway, grass yard, dry yard, fence, water tile, shore bank, guardrail, culvert and garden path.
- Blender source library and combined preview scene.
- 1,137 clipped road sections covering approximately 584.1 km of centerlines, including 270 CDOT segments for US 160 and US 84.
- 105 mapped lake polygons with inferred level water and terrain basins.
- 707 candidate yard envelopes. Runtime rejects unsafe or unsuitable fragments; actual placed yard and driveway counts are recorded in the browser report.
- Permanent **ROADS / YARDS / WATER** Asset Forge workflow: prepare, build, preview, install and reinstall.

## How the game uses the assets

The exported GLBs are reusable modular assets. Map-wide road surfaces, yard patches and lake polygons are generated from the same material/profile recipe and geographic manifest, rather than placing rigid straight GLBs along curved streets. Road and garden heights update against the currently visible terrain triangles. Lake terrain shaping is included in both the main terrain kernel and its worker. The existing airplane, character, rope and control code is preserved.

Surface meshes are grouped into 1 km cells. Fine shoulders, markings and yards are hidden at distance. Roads and lakes retain a larger viewing range. The airport safety area is excluded. Source building footprints remain intact; gardens are trimmed around buildings, roads and water. Existing rivers are retained from the prior map layer.

## Provenance and limitations

Highway geometry and lane counts: Colorado Department of Transportation, published by the Colorado State Basemap, detailed highway layer 39:
https://gis.colorado.gov/public/rest/services/OIT/Colorado_State_Basemap/MapServer/39

Local roads and lakes: the existing Skydancer OpenStreetMap snapshot. Attribution: © OpenStreetMap contributors, ODbL. Elevation: existing Mapzen / Tilezen terrain grid from USGS sources. Housing: existing Colorado State Basemap building import; footprint source metadata dates it to March 2023.

The saved highway GeoJSON contains the original attributes. This build uses CDOT lane counts and mapped routes, with conservative inferred widths and markings. The optional local-road tag refresh was unavailable during development; the production request explicitly retained the existing local-road classes. No current aerial-image classification or parcel survey was performed.

Yards, driveway routing, untagged road material/width, line markings, lake elevations and basin depths are inferred game scenery. They are not surveyed property boundaries or engineering designs. Four-lane, sidewalk, fence, guardrail and culvert kit pieces do not imply those features were placed everywhere. Individual bridge decks, traffic, road vehicles, swimming and full western housing coverage are outside this batch.

## Installation and recovery

The requested batch is already installed on the connected PC. The install receipt records its exact backup folder and revision. Asset Forge validates data and all 54 model hashes, preserves versioned asset files, backs up the game sources and live HTML, then rebuilds a staged HTML file. Failed builds restore the source backups.

To install the pipeline on the same project after restoring an older Forge copy: copy `forge/scripts` into Asset Forge's scripts folder, `forge/src/surface-ui.js` into its source folder, and `game/*.js` into `scripts/surface-adapter/`. Run `install_pipeline.py` and restart the idle Forge worker. Use the new workshop to prepare a batch. The patch script verifies its expected integration points and makes backups.

To restore the game to before this batch, close the game, copy the files from the first successful installation's `landscape-backups` folder to their original locations (`index.html` and `build.py` in web; JavaScript files in web/src), then reopen the game. The previous build.py does not reference the new surface modules, so unused versioned assets can remain safely on disk.

## Verification

See `verification/browser-report.json` and its screenshots for the final observed counts and visual checks. Validation includes GLB structure, finite geometry, triangle budgets, hashes, clipping at map edges, the actual Forge install button, game startup, road-to-terrain alignment and Lake Pagosa's basin with the terrain worker active. Screenshots use a separate inspection camera and daylight lighting. No paid model-generation service was used.
