# Procedural autumn pack integration

Skydancer autumn 0.2.2 contributes 57 locally generated model candidates and three material candidates to the existing persistent library. No previous resource, job or worker was removed. The source package is `web/assets/autumn/v0.2.2 in the optional game checkout`.

`node scripts/register-procedural-pack.mjs ABSOLUTE_PACK_FOLDER` checks original-source metadata, GLB/glTF validation receipts, dependency paths, hashes, count and byte budgets, then uses the existing library transaction/index. Candidates remain pending human visual approval. Each stores a closed glTF dependency set, portable GLB, actual rendered thumbnail, physical dimensions, quality tier and technical evidence. The generator and presets are inert versioned files in `Procedural Generators/autumn/`.

Library cards now support local thumbnails and GLB links as well as the existing material/provider previews. Existing model ingestion, worker, MCP, queue and review owners are unchanged. Imported code is never executed by this registration command.

Verification: 45 tests passed, one skipped, zero failed; Vite build passed. Final report: `.forge/engineering/verification-310d47ed-0d95-4daa-b20b-1cf9c937e513/report.json`. The added regression checks reject traversal and oversized asset counts before any library state is created. All 57 model imports passed Blender 4.4.3 validation and existing library dependency validation. Registration receipts are in `.forge/engineering/autumn-registration.json`.

The engineering implementation is reviewable. Independent code/security review and user visual approval remain pending; no harness promotion is claimed. Existing untracked Mixamo files were preserved.

Phone preview on the PC's LAN: http://<host-lan-address>:8135/autumn.html . Physical iPhone Safari and console tests remain unverified. Full implementation and evidence: Skydancer `docs/AUTUMN_SYSTEM.md` and `docs/autumn-evidence/`.
