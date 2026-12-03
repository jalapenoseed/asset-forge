# Lighting and procedural environments — October 5, 2026

Open PROCEDURAL ENVIRONMENT on the home screen. Choose meadow, woodland or rocky hills, scene width, relief and an optional walking trail. The job label names the export; terrain geometry follows the controls. Seed values reproduce the same terrain and placement given the same pinned resource pack.

Lighting presets: clear daylight, golden hour, soft overcast and moonlight. Performance profiles: light/phone, balanced/desktop and high. Density zero suppresses vegetation and ground detail. Slope limits exclude steep ground; roads, buildings, water and map edges are excluded from added scenery. Geometry is bounded and batched; library models retain shared mesh data and original atlas UVs.

REAL-WORLD MAP offers the same lighting and scenery controls. Completed maps can be rebuilt with those controls while retaining their source bounds and previous GLB/Blender exports. Real elevation is not replaced with procedural noise. Staged rural scenes also receive the default lighting recipe.

Resources are resolved from the existing approved library first. Procedural scenes request ground, gravel, stone, bark and forest surfaces and reuse model candidates from resource packs. Actual use and triangle budgets are recorded in map-build-report.json. Material-pack.json and library-lock.json retain provenance and versions. Missing ground detail uses original procedural grass and rocks, clearly identified in the report.

Lighting lives in the Blender scene and environment-recipe.json. The Asset Forge viewer approximates the recipe using its own sun, ambient light, background and exposure. Other engines should read the recipe; GLB downloads contain geometry and PBR textures rather than Blender's sky shader. No animated wind, runtime LOD/streaming, HDRI acquisition, photogrammetry reconstruction or photoreal quality guarantee was added.

Verification: 16 Node tests passed; Blender 4.4.3 exported and rendered a material-backed landscape; lighting presets and road/slope exclusions checked; desktop and 390px phone browser controls and model loading passed without runtime errors. The end-to-end test used 16 material entries (15 cached plus retained foliage atlas), 8 model candidates, and generated a 6.1 MB phone preview. The job remains awaiting the owner's visual review.

The installed update has an automatic source backup under .forge/environment-backup-* on the host PC. Existing jobs, source geography and previous exports were preserved.
