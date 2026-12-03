# Asset Forge: cumulative material library — first implementation slice

Extends the existing Windows Asset Forge worker, Blender builders and viewer. It preserves the existing model/edit/photo/map entry points, task-based naming, queue and Auto Build behavior. This is a material-library foundation, not the entire realism roadmap.

## What changes

- Persistent `public/generated/Asset Forge Library/` with the requested resource categories, dynamically named material subfolders, build recipes and regional usage records.
- Immutable `Materials/<category>/<resource>/vN/resource.json` manifests and map files. A serialized, atomically replaced index holds review state, favorites, archives, use counts and version references. Files are SHA-256 checked; downloads also require provider checksums. Identical content/scale/license combinations deduplicate; changed content or coverage creates a new version.
- Legacy cache migration keeps all original files, restores actual provider width and height instead of the old 12-meter clamp, and introduces migrated resources as candidates. Unknown source dimensions are held out. Existing photographed foliage-atlas use is retained separately.
- Explicit material requirements in plans. Approved, active local resources resolve first, including older approved versions when the latest is pending. Matching uses metadata and material-family checks; it is not visual or embedding similarity. Jobs save exact IDs, versions and map hashes in `library-lock.json` and retain them on retry.
- Poly Haven acquisition through its official API, with HTTPS host/redirect restrictions, byte budgets, hashes, provenance, source URLs, authors, license, download date and original provider metadata. Default maps are capped at 1K; High uses 2K and explicitly selected Hero uses 4K. No 8K default. Unknown licenses remain reference-only; unimplemented project-specific license policies do not silently pass.
- Shared Blender PBR helper: base color in sRGB; roughness, OpenGL normal, metallic, AO, opacity and height in Non-Color. AO uses glTF's occlusion group. Height remains a Blender displacement channel and is not claimed as glTF displacement. Missing optional maps are reported, not invented.
- Physical UVs use each material slot's width and height, transformed world coordinates and the scene meter scale. They are applied after final geometry transforms. Repeating architectural/planar surfaces are supported; curved assets can need tailored UVs and should be held for targeted correction if validation fails.
- Completion QA reopens the .blend, checks image decoding, tracked node connections, finite geometry and physical UV edge lengths, and checks the GLB container. Only actually used, validated versions contribute. Failure preserves the export and holds library ingestion. Aesthetic quality is explicitly separate.
- Completed successful jobs record resource use, a build-composition recipe and optional regional history. Regions reflect requested context; they do not certify that a material was surveyed in that location.
- Library UI: search, category/region/resolution/status filters, previews, metadata/source/license inspection, version selection, favorite, approve/reject, archive/restore, open folder on the PC, pin into a new job, acquisition, saved build recipes and default quality/offline settings. The job's Material Plan shows local reuse, acquisition and unresolved reconstruction requirements.
- Provenance shipping gate: every resource now gets an internal READY / REVIEW / BLOCK audit based on source type, source/license evidence, commercial-use flags and generated-model metadata. The Library shows badges and can export a machine-readable `Provenance Reports/shipping-audit-latest.json`. This is an internal release gate, not a legal opinion.

## Main files

`library.mjs`: disk model, versioning, migration, license and integrity gates.

`materials.mjs`: requirements, local resolution and Poly Haven acquisition.

`library_blender.py`: reusable PBR construction, physical mapping and Blender QA.

`library-jobs.mjs`: completion validation and library contribution.

`worker.mjs`, `map_detail.py`, `main.js`, `materials-ui.js`: integration into existing worker, builders and UI.

## Recovery and reproducibility

The installer compares the live files against the inspected hashes before mutation, refuses active workers and saves a dated backup. It does not remove models, jobs, maps or prior cache files. Stop only the idle Asset Forge worker to restore backed-up source files, then relaunch it. Library files and old exports can remain intact.

Do not edit an immutable resource folder in place. Reingest a changed resource as a new version. Archive removes a resource from future automatic resolution but keeps pinned historical versions. Reject likewise prevents future selection; existing locked jobs retain their resource evidence. The source images and helper copy used by newly generated generic jobs remain available for retries.

A process interrupted while holding `.write-lock` fails closed. Confirm no writer is alive and inspect the index/resource manifests before removing that lock directory. Orphaned version folders from an interrupted commit are deliberately not overwritten. This first slice does not implement an automatic crash-repair tool or transactional database.

## Verification

Run `node --test tests/library.test.mjs`. Integration evidence and screenshots are in `verification/` in this update package, and `library-verification/` on the PC. Tests use real Blender and a real queued Auto Build job in addition to isolated regression fixtures. Both real Auto Build jobs completed: the first acquired Brown Planks 09 v1, the second reused it without downloads, and both saved build recipes. Nine Node regressions, desktop/mobile UI checks, real Blender scale/PBR/export tests and an existing Bull Creek map-data regression passed. Deliberately wrong UV scale and a miswired roughness map were rejected. The material close-up still shows repeating knots, so anti-tiling variation remains future work. Refer to the verification report for details; a successful export alone is not a photorealism claim.

## Source policy checked 2026-10-04

Poly Haven assets: https://polyhaven.com/license

Poly Haven API and attribution/User-Agent requirements: https://polyhaven.com/our-api

Provider texture dimensions are returned in millimeters: https://github.com/Poly-Haven/Public-API/blob/master/swagger.yml

ambientCG license researched: https://docs.ambientcg.com/license/ — its CC0 catalog is a suitable next adapter, but acquisition is not implemented here. No arbitrary image-search results are downloaded as production textures.

## Deliberately later slices

Decal/detail/environment ingestion, texture capture/photogrammetry, automatic weathering masks, reusable geometry extraction, learned recipe selection, appearance-based duplicate detection, full reference/render comparison and targeted autonomous repair, per-camera texel-density budgets, high-to-low baking, atlases, trim sheets, LOD/HLOD and collision generation. The categories and metadata can expand toward these without replacing the job system.
