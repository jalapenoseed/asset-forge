import {loadRuntime,checkRuntime} from './runtime.mjs';
const report=await checkRuntime(await loadRuntime());
for(const c of report.checks)console.log((c.ok?'PASS':'FAIL')+' '+c.name+': '+c.detail);
console.log('Codex must be signed in separately. Run npm run smoke to verify Blender export without AI charges.');
process.exitCode=report.ok?0:1;
