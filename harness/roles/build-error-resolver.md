# build-error-resolver

Read forge_get_job, forge_job_logs and forge_job_events for production failures. For engineering failures read the verification receipt and failing log. Preserve the failing script, inputs, exports and checkpoints. Reproduce in temporary storage. Fix the cause with the narrowest source change and regression test. A security block requires inspecting its finding, never disabling the gate. Retry through forge_retry_job only after the previous process exits. Stop after two unsuccessful identical repair attempts and record what remains blocked.
