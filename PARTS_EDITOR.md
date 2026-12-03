# Workspace parts editor

Use the left **Tools** panel for selection, Move/Rotate/Scale, removal, Undo/Redo, primitives, grass/rocks, import and exports. **Assets** opens the existing shelf/search. On a phone, Tools and Assets open below the live viewport; Edit contains selection settings.

1. Place an imported GLB pack in Workspace.
2. Choose Tools > Parts and click a visible mesh, or choose a mesh/group in the searchable Pack parts list.
3. The selection label and outline identify the target. Move/Rotate/Scale use the gizmo; Edit also has numeric local position, rotation and scale.
4. Remove part hides that subtree in this scene copy and excludes it from GLB export. Undo brings it back. Removed entries remain in the list.
5. Restore / reset part clears that node's overrides, including its transforms. Restore all parts resets every part edit on the selected model.
6. Objects mode returns to editing the entire placed pack. Delete in Parts mode removes only the selected part; Delete in Objects mode deletes the scene object. These actions are undoable.

Changes autosave with revision checks. Failed saves report the failure and restore the last known saved view. Retry the edit after reconnecting. Scene JSON retains the override recipe; GLB contains visible edited geometry. The cached source model, license and other placed copies are unchanged.

## Boundaries

This edits existing mesh/group nodes, not vertices or triangles. If a pack was fused into one mesh, it remains one selectable part; split it in Blender first. Rigs/bones, mirrored local scales and unsupported node transforms are locked for part edits. Whole-object editing remains available, including for hierarchies deeper than the 64-level part-address limit. Whole-model exports clone skeleton references with their bones. Restoring a child does not restore a removed parent; choose its parent or Restore all parts.

Structural part addresses start at 0 and follow child indices, independent of duplicate names. They refer to the immutable imported model hierarchy, not disk paths. Up to 512 node overrides with bounded transforms are accepted. Search displays up to 150 matches at a time. The override limit is per model, not an aggregate scene/history memory budget; large packs and many edited copies can remain expensive. Grass/rock scatter layers remain whole layers with their existing paint controls.

Existing forge_workspace_edit accepts model changes.partEdits: an array of {path, removed?, position?, rotation?, scale?}. Send the full override list with the current scene revision. Rotation uses radians, positions use meters in parent-local space. An empty list resets all parts. Unsupported/missing paths block export with an error until reset. No new server, worker, executable code or dependency is introduced.

Verification: node scripts/harness/cli.mjs verify and node tests/parts-browser-host.mjs. Browser checks use temporary data, separate ports and a fresh Edge profile. Technical validation never grants human visual approval. No deployment or worker restart is included.
