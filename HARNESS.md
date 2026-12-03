# Asset Forge 0.4 engineering harness

This is a selective, project-specific engineering layer inspired by [ECC](https://github.com/affaan-m/ECC). No upstream package, global hooks, agent fleet or additional dependencies were installed. The original worker, scheduler, MCP adapter, Blender builders, technical QA, checkpointing, workspace, library and job storage remain their owners.

## Audited starting point

The live project had no Git repository. Baseline source was committed as `5728e4d`, tagged `checkpoint/pre-0.4`, and bundled into `.forge/pre-0.4-source.bundle`. Work is on `feat/0.4-engineering-harness`. A source-only ignore policy excludes user jobs, generated outputs, imports, workspace documents, backups, settings and tokens. There were 28 jobs-folder entries, 1,788 generated files and eight top-level backup directories at inspection. The existing 22 tests passed when invoked directly. The test launcher now enumerates files explicitly for portability. This remote shell was also missing ComSpec, which caused npm scripts to fail before launching Node; setting it to the installed cmd.exe for the verification process resolved that environment issue without changing global settings.

## Engineering entry points

Run from the project directory:

- `npm run harness:audit`: inspect ten control categories; save `.forge/harness-audit.json`.
- `npm run harness:verify`: run regression tests and a Vite build into a unique `.forge/engineering/verification-*/` folder. It does not deploy or replace the running widget.
- `npm run harness -- catalog`: list nine roles and nine workflows.
- `npm run harness -- context security-reviewer`: load one bounded capability.
- `npm run harness -- start "Request" "implementer"`: start an engineering evidence record.
- `npm run harness -- status RUN_ID`: inspect its next required stage.
- `npm run harness -- record RUN_ID evidence.json`: append evidence with optimistic revision checking.
- `npm run harness -- learning`: inspect repeated Build Recipe candidates.
- `npm run harness -- promote CANDIDATE_ID "reviewer" "Substantive review note"`: explicitly promote an eligible procedure.

The engineering sequence is research → architecture → plan → implementation → tests → independent code review → security review → technical validation → performance review → visual review → learning. This records engineering work; it does not create a second production scheduler or automatically spawn agents.

Example evidence file:

```json
{
  "stage": "code-review",
  "actor": "independent-reviewer",
  "revision": 5,
  "summary": "Reviewed the current diff and regression evidence; findings recorded in the attached report.",
  "artifacts": [".forge/engineering/review.md"]
}
```

Test evidence must include a successful current `harness:verify` report. Downstream evidence becomes stale when source changes. Review actor names are local attestations, not an authentication/identity system. The code reviewer must differ from the implementation author. If no independent reviewer is available, leave the stage pending.

For an asset visual-review stage, supply `jobId`; the harness checks the existing job's technical result, human visual approval and completion state. For a code-only change with no visual deliverable, use `notApplicable: true` with an explanation. This never changes an asset's approval. Other review stages require saved evidence; the harness does not pretend to judge prose automatically.

## Production bridge and reuse

The original job and workspace MCP tools remain. Four additive read-only tools use the same authenticated worker:

- `forge_harness_audit`
- `forge_harness_catalog`
- `forge_harness_context({capability})`
- `forge_harness_learning`

The create-job schema also exposes the already-supported `environment` mode and `environmentOptions`. No MCP tool grants visual approval, promotes resources, runs arbitrary shell commands, or installs skills.

Generic planning now inspects up to 12 relevant approved resource summaries and up to three explicitly promoted procedures before requesting a new plan. Existing material resolution still owns version selection and material locks. Recipes and reference text are explicitly treated as data, not executable instructions.

The nine workflows are project-local under `.agents/skills/`; engineering roles live under `harness/roles/`. Each is loaded by exact catalog name only. Nothing loads all role/skill bodies into every prompt.

## Generated Blender Python gate

The existing worker's `processRun` wraps generated `jobs/<id>/build.py` execution, including retries, with a trusted runner. It reads exact bytes, verifies the queued hash, parses Python AST before execution, validates approved read/write roots and material-pack paths, and writes a unique attempt-bound report in the job's `.security/` folder. A missing, stale or malformed report fails closed. Inspection findings and status are available in `forge_get_job`; the full report and process log remain with the job.

The policy screens unexpected imports, OS/interpreter access, dynamic execution/introspection, subprocess/network capabilities, destructive calls, suspicious Blender script operations, ambiguous file paths, and reads/writes outside approved roots. Inspected file operations and audited Python writes are restricted to that job and its output directory; library resources are read-only within those checks. Protected code/evidence paths cannot be written through inspected operations.

A runtime Python audit hook supplements the static check. A source-controlled library helper is preloaded rather than trusting a job-local helper import. Blender's shipped glTF dependency initialization is performed before the audit hook so ordinary exports keep working. Blender subprocesses also receive `--disable-autoexec`, including existing trusted map/environment/QA builders.

**This is heuristic screening plus selected Python runtime checks, not filesystem containment or an OS sandbox.** Native Blender operations, imported .blend dependencies and extensions can perform IO outside Python audit events; AST analysis is deliberately incomplete and conservative. Do not treat an allowed report as proof that arbitrary hostile Python is safe. Trusted repository builders remain trusted code. A separate restricted OS user/container/VM is the next step for an untrusted hosted service.

Historical scripts are preserved. Some old scripts use dynamic file paths, unusual imports, or Blender script-text operations and may require a reviewed rewrite before retrying. Inspect findings rather than blanket-allowing old files. Existing artifacts stay available.

## Learning and promotion

Learning reads existing successful Build Recipes, matching exact normalized procedure steps and pinned resource versions. A candidate needs three distinct source jobs with current technical success and explicit human visual approval. Promotion requires a reviewer and substantive note, checks pinned resource approval, and writes a new immutable JSON receipt under `Build Recipes/promoted/`.

It does not overwrite historical recipes, alter resource reviews, install Python, or synthesize executable skills automatically. Reuse rechecks source-job eligibility and resource approval; revocation stops automatic suggestion. Reviewed procedures can later become source-controlled skills through normal engineering review. This slice uses exact matching, not embeddings or an autonomous learning model.

## Recovery and operating limits

The running production worker is not restarted by installation or verification. Start/restart Asset Forge normally when ready to use the source changes; do not interrupt active jobs. No historical job or asset is deleted by this harness.

A blocked build is an ordinary persisted job error with the original script/checkpoints retained. Retry uses the existing queue and re-inspects current bytes. Engineering receipts are separate atomic files with revision checking; an interrupted `.lock` requires inspecting ownership before manual recovery. Do not remove live worker/library locks.

Source can be recovered from the pre-0.4 Git tag or bundle. Preserve subsequent work before restoring individual source files. Never use `git clean -fdx`: ignored folders contain user data. Local Git and the source bundle are not off-device backups of the asset library.

The audit reports security and performance limits explicitly. Test/build durations and context sizes are measured; no GPU, FPS, memory or photorealistic-quality improvement is claimed without representative scene/device measurements.

If an automation shell cannot launch npm scripts because its Windows ComSpec is missing, use `node scripts/harness/cli.mjs audit` or `node scripts/harness/cli.mjs verify` directly. No global npm or Windows settings need to change.
