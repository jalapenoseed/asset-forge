import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash, randomUUID} from 'node:crypto';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const within = (file, root) => {const r=path.relative(root,file);return !r.startsWith('..'+path.sep)&&r!=='..'&&!path.isAbsolute(r);};

// Runs only for Blender in the existing processRun path; does not create another scheduler.
export async function guardedBlenderArgs(args,{root,jobDir,outputDir,libraryDir}) {
  const i=args.indexOf('--python');
  if(i<0 || !args[i+1] || args.includes('--python-expr') || args.includes('--enable-autoexec'))
    throw Error('Blender execution requires an explicit script and disabled auto-execution');
  const script=await fs.realpath(args[i+1]);
  const sourceRoot=await fs.realpath(path.join(root,'scripts'));
  const disabled=['--disable-autoexec',...args.filter(x=>x!=='--disable-autoexec')];
  if(within(script,sourceRoot)) return {args:disabled,scope:'trusted repository builder; auto-execution disabled'};
  const actualJob=await fs.realpath(jobDir);
  if(script!==path.join(actualJob,'build.py')) throw Error('Unexpected generated Blender entrypoint');
  await fs.mkdir(outputDir,{recursive:true});
  const actualOutput=await fs.realpath(outputDir);
  const securityDir=path.join(actualJob,'.security');
  await fs.mkdir(securityDir,{recursive:true});
  if(!within(await fs.realpath(securityDir),actualJob))throw Error('Security directory escapes job root');
  const helper=path.join(sourceRoot,'library_blender.py');
  const readRoots=[actualJob,actualOutput];
  try {readRoots.push(await fs.realpath(libraryDir));} catch(e){if(e.code!=='ENOENT')throw e;}
  const attemptId=randomUUID();
  const request={attemptId,script,sha256:hash(await fs.readFile(script)),helper,helperSha256:hash(await fs.readFile(helper)),
    readRoots,writeRoots:[actualJob,actualOutput],materialPack:path.join(actualOutput,'material-pack.json'),
    report:path.join(securityDir,attemptId+'-report.json')};
  const requestPath=path.join(securityDir,attemptId+'-request.json');
  await fs.writeFile(requestPath,JSON.stringify(request,null,2),{flag:'wx'});
  return {args:['--background','--factory-startup','--disable-autoexec','--python-exit-code','1','--python',
    path.join(sourceRoot,'harness/blender_runner.py'),'--',requestPath],attemptId,report:request.report,sha256:request.sha256,
    scope:'generated Python inspection and runtime audit; not an OS sandbox'};
}

export async function securityResult(gate) {
  if(!gate?.report)return null;
  try{const r=JSON.parse(await fs.readFile(gate.report,'utf8'));
    if(!r||r.schema!=='forge-blender-policy-v1'||r.sha256!==gate.sha256||r.attemptId!==gate.attemptId||typeof r.allowed!=='boolean'||!Array.isArray(r.findings)||r.visualApproved!==false)throw Error('Invalid security evidence');
    return r;}
  catch{return {allowed:false,sha256:gate.sha256,findings:[{rule:'missing-report',message:'Inspection did not produce a report'}]};}
}
