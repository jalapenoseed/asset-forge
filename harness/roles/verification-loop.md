# verification-loop

Run npm run harness:verify. It executes existing tests plus new regressions and builds into a unique .forge/engineering folder, without deployment. Inspect report.json and logs; a nonzero check or changed source means failure. Load build-error-resolver only for failures. After a fix rerun the relevant regression and then verification before recording current evidence. Stop optional testing once the concrete risks and gates are covered. Use forge_validate_job for exported assets; retain review_required until the user approves appearance.
