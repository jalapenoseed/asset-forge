# Asset Forge Workspace

Open **WORKSPACE** on the Asset Forge home screen. The live editor runs in the existing widget (normally port 5290), using the existing phone pairing and bearer authentication.

## First session

1. Add a tree or import a GLB. Drag empty space to orbit; pinch or scroll to zoom.
2. Select an object in the viewport or Scene list. Use Move / Rotate / Scale handles, or enter exact transforms in Edit. Coordinates are meters; the UI displays rotation in degrees.
3. Try lighting, duplicate, undo and redo. Every committed change saves automatically on the host PC.
4. Find assets searches **arielshad/3d-asset-server**. Results display source, license, credits, and provider status. Review the linked license before importing.
5. My assets reuses downloaded models. Forge jobs copies completed GLB exports into the shelf. Source jobs are preserved.
6. Export GLB downloads visible geometry/materials; the environment recipe and model provenance remain in metadata. **Export Map ZIP** produces chunked GLBs plus world.json, provenance.json and editable scene.json. Snapshot captures the viewport. JSON saves an editable scene referencing this host's asset IDs.

On phones, Assets / Scene / Edit tabs keep the viewport above the selected panel. The renderer limits pixel density and disables real-time shadows on phones.

## Included / boundaries

- Live scene editing, object selection and transform gizmos, primitive trees/shapes, lighting/ground controls, multi-scene save/load, persisted undo/redo, reusable imported assets, GLB export, chunked Map ZIP export, snapshots, JSON import/export.
- Grass layers use dense instanced tufts (up to 16,000 preview instances per layer) instead of sparse single blades; large fields are still subject to a GPU/triangle safety budget.
- Browser and agent use the same command API and revision checks. Active scenes poll for agent edits every two seconds when not editing an input.
- Searches models, materials, HDRIs and packs. This first version imports direct free **GLB/glTF models** with companion files. Materials, HDRIs, archives, login-gated downloads and unsupported models link to the source site. It does not pretend those resources are already applied to the scene.
- Imports are capped at 64 MB and 500,000 triangles; scenes at 500 objects. These are admission limits, not an FPS guarantee. Large Forge maps should use a reduced GLB preview.
- Rigged geometry loads, but animation playback, terrain sculpting, game rules, physics and play mode are not implemented in this editor.
- Draco, meshopt-compressed and BasisU-required inputs must be converted to ordinary GLB first. Imported animations are not included by this static scene exporter.
- GLB does not reproduce Three.js tone mapping or atmosphere automatically in another engine. Apply the included lighting recipe there.
- JSON files are host-relative scene documents, not portable asset bundles. GLB is the portable geometry/material export.
- Models retain source/license metadata. Importing does not grant visual QA approval or change the existing production library approval workflow.

## Agent / MCP

The existing `node scripts/mcp-server.mjs` (or `npm run mcp`) now exposes:

- `forge_workspace_list`, `forge_workspace_create`, `forge_workspace_get`
- `forge_workspace_edit` — add, update, duplicate, delete, environment, rename, undo, redo
- `forge_workspace_assets`, `forge_workspace_import_job`
- `forge_asset_search`, `forge_asset_details`, `forge_asset_import`

Read the scene first and send its current `revision` with an edit. A 409 means someone else changed it; read it again before retrying. MCP rotations use radians. Model objects require a local shelf `assetId`, returned by import.

Example command arguments:

```json
{"sceneId":"<saved-scene-id>","revision":0,"command":{"op":"add","object":{"kind":"tree","name":"Pine","position":[4,0,2],"scale":[1,1,1]}}}
```

Workspace tools connect to `http://127.0.0.1:<widgetPort>/api/workspace` and use the existing local token. The widget must be running. `ASSET_FORGE_WORKSPACE_URL` can override the widget origin; remote overrides require HTTPS. Existing job tools still connect to the worker.

## Asset service

Default: `https://3d.shep.bot`. To run your own instance of https://github.com/arielshad/3d-asset-server, follow its README, then set `ASSET_FORGE_ASSET_SERVER_URL=http://127.0.0.1:8787` in the widget environment. Optional `ASSET_FORGE_ASSET_SERVER_KEY` stays on the host. Restart the widget after changing these variables.

The integration uses the documented REST API; it does not copy the upstream server or install arbitrary MCP servers. Asset Forge's own MCP exposes the integrated workflows. Search availability and results depend on upstream providers. Login, checkout and access restrictions are not bypassed.

## Persistence and validation

Scenes: `<dataRoot>/workspace/scenes/<id>.json`; imported assets and provenance: `<dataRoot>/workspace/assets/<id>/`. Atomic scene writes keep up to 30 undo steps. Existing jobs, maps and library resources are not overwritten.

Run `npm test` and `npm run build`. `tests/workspace.test.mjs` checks persistence, conflict handling, model validation, companion-file imports, public-download restrictions, and API round trips. Browser verification uses the host's Edge in `tests/workspace-browser-host.mjs` and stores screenshots/reports under `workspace-verification`.
