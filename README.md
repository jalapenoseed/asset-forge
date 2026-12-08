# Asset Forge

Asset Forge is a local workshop for building and inspecting 3D game assets. Generate a Blender model from a prompt, turn real-world map data into scenery, or assemble a scene from reusable parts. Review each build in the browser and export the model as GLB or a Blender file.

This is the 0.4 core. The 0.5 generator pack is a separate local edition. The core ships with the viewer, worker, map and environment builders, material library, scene workspace and engineering harness. Supply your own reference images, jobs and asset collections. Optional Skydancer integration uses the directory set in `ASSET_FORGE_SKYDANCER_WEB`.

## Downloadable 3D models

The Penny Pusher Wars pack includes 35 textured Tripo models and four solid gameplay discs. Install the pack to browse the pieces under Workspace → Assets → My assets, or open the included four-cabinet showroom. [Preview and download the models](TRIPO_ASSETS.md).

## Install on another computer

1. Install Node.js 22+ and Blender (4.4 is the tested version).
2. Install the Codex CLI and sign into your own account. Planning/build-script generation
   still uses that CLI; connecting a different agent does not replace the planner.
3. Extract the source, open a terminal there, and run `npm install`.
4. Run `npm run doctor`. Set missing paths in `forge.config.json` or launch and open Setup.
5. Run `npm run smoke`. This exports a small cube without calling an AI model.
6. Run `npm start` (or double-click `launch_widget.bat` on Windows).

`npm run dev` starts the widget alone; `npm run worker` starts the worker alone.
The viewer is a Vite application. `npm run build` checks the frontend bundle but
its runtime API still requires the worker and development middleware; a static
`dist` folder alone is not the complete application.

## Setup and storage

Open **SETUP & AGENT CONNECTION**. Blender is detected on PATH and at standard
Windows/macOS install locations. The Codex CLI script is detected where supported;
set its full `codex.js` path if detection fails. Limits default to one planner and
one Blender process. Maximum configurable limits are two planners and four builds.

Configuration keys: `blender`, `codex`, `dataRoot`, `port` (5292), `widgetPort`
(5290), `planConcurrency`, `buildConcurrency`. Paths resolve relative to this app.
Environment overrides: `ASSET_FORGE_BLENDER`, `ASSET_FORGE_CODEX`,
`ASSET_FORGE_DATA_ROOT`, `ASSET_FORGE_JOBS`, `ASSET_FORGE_PUBLIC`,
`ASSET_FORGE_PORT`, `ASSET_FORGE_TOKEN`.

The default data folder is the app directory, preserving existing installations.
It holds `jobs`, `imports`, and `public/generated`, including the production library.
Stop the app and copy those folders before changing `dataRoot`; settings do not
move files automatically. Existing job scripts/material packs can contain absolute
paths. Moving *historical jobs* between machines is not yet a supported migration;
new jobs use the current settings. Do not move active jobs.

## Workflow and quality

Create → planning → review plan → build → technical validation → visual review.
Auto Build skips the plan button for build-ready plans without open questions.
It never skips visual review. Quality profiles are budgets, not promises of
photorealism. Targets include triangles, maximum texture resolution and optional
`dimensionsMeters: [x,y,z]` (Blender axes, meter units; 5%/5 mm tolerance).

Technical checks import the actual exported GLB into Blender and inspect geometry,
finite vertices, scene bounds, image decoding, texture limits, UV warnings and triangle
budgets including instances. Reports do not establish attractiveness, topology suitability
for every engine, rig quality, collision readiness or photorealism.

Inspect the 3D viewer from several angles and at close range before **APPROVE APPEARANCE**.
Failed checks preserve exports with a report. Use **RECHECK EXPORT** after repairing a
file, or submit a revision. Materials stay candidates until explicit approval in Library.
Existing resource approvals are preserved. Older completed jobs are not reclassified;
call the validate endpoint before using the new approval flow on them.

After approving a job, **SAVE AS REUSABLE ASSET** records immutable GLB/.blend
versions after confirmation of reuse rights. Inspect and approve the candidate in Library.
**EDIT A COPY** starts a new job from it without altering the saved version. Approved
materials resolve automatically during planning; automatic geometry composition,
decal/scan ingestion and similarity search remain future work.

## Reliable jobs

Job state and bounded stage history are saved in `jobs/<id>/job.json`; process logs,
plans and generated scripts remain alongside it. Queued jobs resume after restart.
Interrupted automatic jobs resume supported stages; interrupted manual jobs offer retry.
Generic Blender scripts rerun from the saved script; the existing environment builder
can resume its saved stages. This is not arbitrary instruction-level Blender resumption.

Cancel stops the current process tree or removes queued work. Network fetches finish
or time out before the next cooperative checkpoint; cancellation may therefore take time.
Retry is blocked while the previous attempt is still stopping. A jobs-folder lease
prevents two workers from executing the same queue. A persisted child PID protects
against immediately re-running an orphaned process after a crash. Do not delete live locks.

## Agent connection

Use any MCP client that supports stdio and the 2025-11-25 MCP protocol family:

```json
{"mcpServers":{"asset-forge":{"command":"node","args":["/absolute/path/to/asset-forge/scripts/mcp-server.mjs"]}}}
```

On Windows use `C:/path/to/asset-forge/scripts/mcp-server.mjs`.
The adapter reads local settings and its bearer token automatically. See `API.md`.
Only the host's current Codex CLI does planning and script generation. External agents
can submit, inspect, build, cancel, retry, revalidate and retrieve exports through MCP.
They do not get an arbitrary shell tool or a tool to approve appearance blindly.

## Private-network use

The worker binds to loopback and authenticates every request. `npm start` also opens
the widget to your private network; `npm run dev` alone remains loopback-only.
Show the pairing code in Setup on the host PC at http://127.0.0.1:5290.
Enter it on the phone's pairing screen. The code is stored in `.forge/token` and should
never be committed, bundled or shared publicly. Pairing over plain HTTP is intended
only for trusted private networks; use an authenticated HTTPS tunnel for remote use.
This release is not ready to expose as a public hosted service: generated Blender Python
executes under the local user's permissions, not in an OS sandbox.

## Verification

`npm test`: material rules, checksums, deduplication, version pinning, approval,
scheduler limits, auth, portable settings, real HTTP cancellation/retry/restart,
duplicate-worker protection, and a stdio MCP call. The HTTP test uses a deterministic
mock planner, isolated storage, and no AI service. `npm run smoke` uses real Blender.

## Phone previews

On touch devices or screens below 700 px, completed jobs prepare a cached viewing
copy with textures capped at 512 px, merged draw calls, simplified geometry and
quantized attributes. Original GLB and Blender exports remain unchanged. Progress,
retry and memory errors appear in the viewer. Preview preparation shares the build
queue and does not change the job's approval. Preview files must fit 30 MiB and
600,000 triangles; assets exceeding those limits offer the original download.

The first visit queues optimization; later visits use the cached preview. `RELOAD`
retries a failed preview. Changing an export invalidates its preview automatically.
The PC must stay running, and the phone must share its network.

## Asset Forge 0.4: selective engineering harness

See HARNESS.md for the Git checkpoint, nine project workflows, on-demand engineering roles, generated Blender Python inspection, verification evidence, recipe learning and audit. Run `npm run harness:audit` and `npm run harness:verify` from the project directory. Existing production services, stored jobs and visual approval remain in place. Changes activate on the next normal worker start; verification does not deploy.

## License

Original Asset Forge core source is available under the [MIT License](LICENSE). Dependencies retain their own licenses. For imported models, textures and geographic data, follow the terms recorded by their providers.
