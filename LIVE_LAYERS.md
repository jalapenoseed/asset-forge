# Workspace live layers (Asset Forge 0.4)

Open Workspace and choose **+ Grass layer** or **+ Rock layer**. On a narrow screen, find these in Assets; selecting a layer opens Edit below the live viewport.

- Drag Height, Density, Width multiplier, Patch width/depth, Patchiness, Size variation or Ground offset. The local preview changes immediately; release to save through the existing scene store.
- Preview, Saving and Saved messages distinguish temporary changes from persisted edits. A failed save restores the last known saved view and offers Retry/Discard. Concurrent agent edits produce a revision conflict rather than a silent overwrite.
- Seed repeats the same placement. Increasing density adds candidates without reshuffling existing ones. Patchiness leaves coherent gaps. Painted masks can reduce the visible count.
- Paint area starts a painted region inside the layer's rectangular footprint. Drag in the scene; release saves one undo step. Erase area removes patches. Finish painting restores camera/object controls. Fill rectangular patch clears the mask.
- Undo/Redo, duplicate, scene reload and JSON preserve the recipe and brush marks. Move/rotate/scale operate on the whole layer; height labels describe unscaled local geometry.
- My assets > Scatter this model uses an imported static GLB from the existing shelf. Source shape, materials and provenance are retained. Instances vary in size, width and rotation; this does not synthesize new species or branch topology.
- Export GLB expands the exact preview placements into ordinary meshes for consumers without an instancing extension. Recipe and provenance are included as metadata. Keep scene JSON for editable recipes.

## Limits and ownership

These are flat patches, not terrain-following layers. Grass uses a small built-in blade mesh; rocks use deterministic faceted geometry. No AI, generated Python, download or Blender invocation is needed for these edits. Existing source search, license review, acquisition, worker, MCP bridge and human visual approval remain authoritative.

Maximum eight layers, 1,000 built-in instances or 256 imported instances per layer, reduced further by a 50,000-triangle layer budget. Imported sources require 1–32 static mesh parts; skinning, morphs, nested instances and mirrored transforms are rejected. Brush history is capped at 128 marks. Caps and visible instance/triangle counts appear in Edit. Export expands instances and can be larger or slower for complex sources; no universal FPS guarantee is claimed.

Use existing forge_workspace_get then forge_workspace_edit with the current revision, kind scatter and structured scatter parameters. No new production scheduler or MCP server was introduced. The shared validator in scripts/workspace/scatter.mjs rejects unknown/executable parameters and bounds work.

Terrain/mountains, slope-aware scattering, biological branching and region-specific species catalogs are separate future slices. An imported tree can be scattered now, but its species is supplied by that source asset, not inferred or geographically verified.

## Verification and recovery

node scripts/harness/cli.mjs verify runs automated regressions and an isolated build. node tests/scatter-browser-host.mjs uses temporary data, fresh Edge profile and separate ports to exercise desktop/mobile controls, paint, conflict, failed saves, reload, model import and GLB export. It does not use historical production jobs.

Source checkpoint before this slice: checkpoint/pre-live-layers. Verification and review evidence live under .forge/engineering; screenshots under .forge/scatter-ui. Restart the widget normally if an older running backend reports missing live-layer capability; preserve active work first. This change does not deploy or restart the production worker, and technical success never means human visual approval.
