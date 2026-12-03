# Asset Forge worker API v1

Base: `http://127.0.0.1:5292/v1`. Every request needs
`Authorization: Bearer <contents of .forge/token>`. The widget proxy injects it;
MCP reads it locally. Tokens never appear in job/export responses. Legacy unversioned
routes remain available but require the same authentication.

| Method | Route | Purpose |
| --- | --- | --- |
| GET | /health | Provider, API version, queue limits, active and queued IDs |
| GET | /setup | Dependency checks and effective runtime settings |
| POST | /setup | Save paths, ports and concurrency; restart required |
| GET | /jobs | Most recent 30 persisted jobs |
| POST | /jobs | Submit a planning request |
| GET | /jobs/:id | Job state, plan, quality target, report and artifact paths |
| POST | /jobs/:id/build | Approve build-ready plan and queue Blender |
| POST | /jobs/:id/cancel | Cancel with saved files preserved |
| POST | /jobs/:id/retry | Retry failed/cancelled planning or build |
| POST | /jobs/:id/validate | Revalidate an existing export without rebuilding |
| POST | /jobs/:id/review | `{approved: boolean, note?: string}` after actual inspection |
| POST | /jobs/:id/save-resource | `{rightsConfirmed: true}` saves approved geometry as candidate |
| POST | /jobs/:id/auto-build | `{enabled: boolean}` |
| GET | /jobs/:id/logs | Last 12 KB of each process log |
| GET | /jobs/:id/events | Last 300 persisted stage changes |
| GET | /jobs/:id/exports | Export links, report links and quality state |
| GET | /library | Versioned resources and review states |
| POST | /library/resources/:id | Existing approve/reject/favorite/archive actions and version |

Create body example:

```json
{"prompt":"A weathered wooden crate, one meter wide","mode":"new","autoBuild":false,"qualityTarget":{"profile":"standard","maxTriangles":20000,"maxTextureSize":2048,"dimensionsMeters":[1,1,1]}}
```

Supported generic modes: new, edit, photos, map. `edit` requires a source path on the
host PC; sources are copied before changes. Photos require a previously imported
batch and currently support reference-guided modeling, not photogrammetry reconstruction.
The archived game-specific batch routes remain for existing jobs.

`librarySelections` pins approved material `{id,version,role}` entries. `previousJob`
includes a previous plan for refinement; input geometry is edited only in `edit` mode.

Job states: queued, planning, plan_ready, build_queued, generating, building,
validating, review_required, complete, error, cancel_requested, cancelled.
`complete` in the new flow means technical validation and explicit visual approval passed.
Legacy completed jobs keep their historical state until explicitly revalidated.

Download a returned `/generated/...` artifact through the widget origin, or through
`http://127.0.0.1:5292/files/generated/...` with the bearer header. Paths are confined
to generated output roots. MCP `forge_job_exports` adds authenticated download URLs.

Long work returns 202 and a job ID; poll GET /jobs/:id. Build/cancel actions are queue-aware.
Create requests are not idempotent; if a response is lost, inspect recent jobs before
resubmitting. Errors use `{ok:false,error:string}` with an HTTP error status.

## 0.4 engineering additions

GET `/harness/audit`, GET `/harness/catalog`, POST `/harness/context` with `{capability: string}`, and GET `/harness/learning` are read-only operations under the existing authentication. MCP exposes `forge_harness_audit`, `forge_harness_catalog`, `forge_harness_context` and `forge_harness_learning`. Context retrieval loads exactly one catalog entry; it cannot read arbitrary files. Learning responses are bounded to 20 candidates.

`forge_create_job` additionally accepts existing `mode: environment` and `environmentOptions`. Original job/workspace tools and routes remain. Generated job execution records `job.security` with attempt ID, source hash, findings and status. An allowed inspection is neither an OS security guarantee nor visual approval. See HARNESS.md for source safety, verification and explicit procedure promotion.
