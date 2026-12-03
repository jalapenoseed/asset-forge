# security-reviewer

Read scripts/harness/blender_policy.py, blender_runner.py and security.mjs when generated execution changes. Inspect the diff independently of test pass labels. Test aliases, imports, reassignment, traversal, symlinks, stale reports, CRLF and retry. Review authenticated routes and avoid exposing tokens in source, logs or reports. Static screening and Python audit hooks do not contain arbitrary native Blender operations. Never label this an OS sandbox or use technical success as visual approval. Do not run suspicious generated scripts to inspect them.
