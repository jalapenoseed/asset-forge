# Local Builders (Asset Forge 0.4)

Open **Local Builders — No AI** on Home. Choose material samples, a foliage pack, or a simple building. Adjust the controls and choose **Build locally**. Uncheck immediate building to inspect the plan first. Progress uses the existing job view and Recent Jobs. After technical validation, inspect the model and explicitly approve its appearance.

These are small, original starter presets: three solid PBR swatches, up to 24 seeded low-poly conifers, or a gabled exterior shed. Material samples are not baked texture maps. No AI request, web acquisition, extra package or paid service is used in this path. Geometry, materials and export run in installed Blender. A versioned JSON recipe accompanies the GLB and Blender source. Same seed and settings reproduce the design, not necessarily byte-identical files across Blender versions.

Use **Change local settings** on a local job to create a variation. The original job and exports remain intact. Local jobs do not interpret free-text geometry instructions. Use New Asset for that workflow. Approved geometry can still be saved using the existing resource/rights review. Presets do not automatically install skills or promote resources into the library.

## Existing API and MCP

Use forge_create_job with mode local and localOptions:
```json
{"prompt":"Pine starter pack","mode":"local","autoBuild":true,"localOptions":{"kind":"foliage","size":4,"count":6,"seed":1935,"color":"#48764a"}}
```
Existing get/build/cancel/retry/validate/export tools apply. Size limits are 0.25–4 m for swatch diameter, 0.5–12 m for tree height limit, and 2–20 m for building width. Counts are three for materials, one for a building, and 1–24 for foliage. The worker rejects unknown options, file paths and script input. Local code is source-controlled trusted code; this is not a replacement for the generated-code security gate.

## Feedback and activation

The form checks worker capability, disables submission while pending, announces submission and errors, reports slow acknowledgement, and links into persisted job progress. Connection failures ask the user to check Recent Jobs before retrying; network uncertainty is not presented as guaranteed failure. Submission is not automatically repeated. Key existing job controls also show immediate pending labels.

Installation does not restart the production worker. The UI shows a restart-needed message if an older worker is still running. Reloading a browser does not restart the worker, and the launcher leaves an already-running worker alone. Complete active jobs before restarting the worker through its process/terminal manager, then launch Asset Forge normally. Historical jobs are preserved.

## Verification

- npm run harness:verify: regression tests plus isolated frontend build.
- node --test tests/local-builders.test.mjs: bounded inputs, actual local Blender exports with an AI trap, cancellation/retry and restart, explicit review gate.
- node tests/local-browser-host.mjs: Windows Edge desktop/mobile, real isolated job, delayed failure, duplicate-click guard, settings reuse and old-worker message. Evidence is under .forge/local-ui; test data is isolated from production.
