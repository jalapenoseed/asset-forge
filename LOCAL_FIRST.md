# Local-first production — phase 1

Implemented on the existing `feat/0.4-engineering-harness` branch, starting at `2bb39cc`. This is an extension of the existing worker, scheduler, job JSON files, local builders, Blender QA, authenticated widget and library approval system. No second queue, database, model service or cloud agent was introduced.

## Use it

Open Asset Forge at http://<host-lan-address>:5290/ on the PC's trusted LAN and choose **LOCAL PRODUCTION**. Existing phone pairing still applies. The dashboard submits 1–24 local jobs with successive seeds, shows job state, measured launches/processes/retries, and offers pause, explicit resume, cancel and batch cancellation. Open a job to inspect the existing interactive GLB preview, technical report and downloads.

The Cloud AI Kill Switch defaults to ON and persists under the configured data root. It blocks new worker model CLI launches, including launches that were waiting on prompt preparation. It does not stop an already-running model process; cancel that job to terminate its process tree. It cannot control ChatGPT Work conversations, other applications, or account-level usage.

Foliage produces six trees per default job; seed changes affect geometry. Material and building presets currently repeat the same design across seeds. This slice preserves the existing starter-art quality, not a new realism pass.

Demo batch: `9b4be67e-6bb5-46f4-9cfd-e922afb9a3d0`. Three foliage jobs, seeds 1935–1937, 18 trees total. All passed export QA, with **zero model launches**. Their appearance remains unapproved. No demonstration asset was promoted into Skydancer.

## Ownership and recovery

- `scripts/worker.mjs` still owns all job creation, persistence, scheduling, process execution, cancellation and review.
- `scripts/local-first.mjs` adds policy, structured routing and accounting; it is not a scheduler.
- Existing local modes (local, environment, map, surfaces, buildings) cannot invoke the worker's cloud client. Unsupported creative requests remain cloud-capable and pause when cloud is disabled.
- Pending local jobs use existing recovery. Cloud-capable interrupted/queued jobs pause after restart, regardless of Auto Build. Canceled and explicitly paused jobs remain stopped.
- Resume is explicit and does not reset spent budgets. Failed retries reuse existing build checkpoints where supported.
- Cancellation removes queued work and terminates the active job process tree. Batch cancellation reaches all unfinished members. Widget and game preview servers are preserved.
- Every batch child is saved before scheduling. A crash during submission may leave a partial, recoverable batch; request-level idempotency and dependency ordering are not implemented yet.

## Limits and measurement

Default per-job limits: 3 model CLI launches, 6 observed AI turns, 40 observed provider tool events, 24 subprocesses, 2 retries, 2 identical failure fingerprints, and 20 minutes accumulated subprocess execution. Per-process timeouts use the remaining execution budget. Manual retries have exponential backoff capped at 60 seconds; there is no automatic model retry loop. Repeated errors pause the job.

Authenticated `POST /jobs/:id/limits` allows explicit budget changes while a job is idle. Spent counters and failures are retained. Cloud concurrency is separately limited to one by default, configurable to two via `POST /operations/policy`.

Counters are **worker-local measurements**, not account usage. One CLI launch is not necessarily one underlying provider HTTP request. Turn/tool caps act on reported CLI events; the CLI may already have started the event when it is observed. Token totals exist only for completed provider usage reports, so interrupted calls may lack token data. Dollar cost, account usage, CPU utilization and GPU utilization are unknown, not zero. A non-null dollar cap blocks cloud execution because pricing is not available. Execution time currently covers subprocesses, not queue wait or every in-process operation.

The local recipe now records generator source SHA-256, options, seed, provenance and quality target. Existing original-source and user-rights rules remain authoritative.

## QA and promotion

The existing validator checks GLB integrity and dependencies, imports the actual export in Blender, validates finite vertices, dimensions, triangle/texture budgets, texture decoding and missing UV candidates. The normal interactive preview and optional mobile optimization remain available.

Technical success leaves the job at `review_required`. Human appearance approval is separate. Existing library ingestion still requires approval and explicit rights confirmation. The disposable integration test exercises this full approval-to-library gate; live demo assets remain waiting for the user.

## Audit findings

- Asset Forge already had local procedural building, persistent jobs, queue lanes, subprocess cancellation, technical QA, mobile previews, reusable library resources and engineering evidence.
- The old restart path could automatically resume cloud-capable queued work. That behavior is now explicitly paused.
- Node, Python 3.12, Blender 4.4 and Ollama are available on the PC. Ollama lists Qwen coder/general models and MiniLM; they were not invoked or reconfigured.
- Asset Forge has local Git history and no configured remote. Changes are committed locally, not represented as pushed to GitHub.
- Skydancer integration checkout: `the optional Skydancer checkout`, branch `feat/charles-gameplay-integration`, inspected HEAD `450d9a5`. Existing asset importers, autumn export/validation tools, grip audit and game QA scripts are available. They were not replaced or modified.
- The pumpkin/trellis generator has its own clean main checkout and GitHub remote. Existing Skydancer and autumn phone previews were preserved.
- No GitHub workflow directory was found in the inspected Asset Forge and Skydancer integration checkouts. A repository-wide remote CI audit is pending.
- Untracked Mixamo work was preserved and excluded from this commit.

## Evidence

Local, ignored evidence:
- `.forge/local-first-baseline.json`: old worker from the baseline Git commit, real Blender/QA and a recording tripwire in place of Codex. Six trees: 0 model launches.
- `.forge/local-first-demo.json`: new worker, same six-tree workload: 0 model launches; three-job batch: 0.
- No savings percentage is claimed: the existing local builder was already cloud-free.
- `.forge/local-first-preview/report.json`: desktop dashboard, 390x844 mobile viewport and interactive model view opened without JavaScript exceptions. Screenshots inspected. Physical iPhone Safari is not verified.
- `.forge/local-first-verify.json`: current required regression/build report.
- Integration tests cover real local Blender generation/QA, approval gates, blocked cloud requests, batch cancellation, active process-tree cancellation, persisted pause/resume and canceled-state recovery. All model test executions are local fixtures; no paid model call is required.

Independent code/security review is pending, as required by HARNESS.md. No engineering promotion or artistic approval is claimed.

## Next bounded slice

1. Add job dependencies/priority, idempotent batch submission and explicit batch manifests to the existing scheduler/job store.
2. Add wall-clock and semantic no-progress checkpoints; strengthen provider-native limits when supported.
3. Connect the existing pumpkin/trellis generator and Mixamo retargeting tools through reviewed structured adapters. Preserve PC/console/mobile profiles.
4. Add deterministic rig/animation and tool-grip checks, topology/intersection candidates, and automated contact sheets/turntables. Escalate ambiguous art issues.
5. Benchmark a narrowly scoped Ollama code-fix route before enabling it.
6. Add Skydancer promotion receipts only after technical validation, provenance checks and human visual approval.

Do not restart broad repository discovery. Read this file, the relevant adapter and focused diffs first. Keep cloud disabled unless a specific task needs it; no additional agents by default.
