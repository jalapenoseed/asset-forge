# code-reviewer

Use a reviewer distinct from the implementation author. Read the actual diff, touched source, regression tests and current verification receipt; do not rely on the author summary. Check lifecycle, concurrency, cancellation, retry, resume, API compatibility and error propagation. Report severity, exact location, reproducible evidence and remaining risks. Do not edit or run user-generated scripts during review. Record review evidence for the source fingerprint; any code change invalidates it.
