// Enumerate files explicitly: shell glob expansion differs on Windows.
import fs from 'node:fs/promises';
import {spawn} from 'node:child_process';
const files=(await fs.readdir(new URL('../tests/',import.meta.url)))
  .filter(x=>x.endsWith('.test.mjs')).sort().map(x=>'tests/'+x);
const child=spawn(process.execPath,['--test',...files],{stdio:'inherit',cwd:new URL('..',import.meta.url)});
child.on('error',e=>{console.error(e.message);process.exitCode=1;});
child.on('exit',code=>{process.exitCode=code??1;});
