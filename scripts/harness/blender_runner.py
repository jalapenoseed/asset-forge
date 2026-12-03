"""Trusted Blender entrypoint. Inspect exact bytes before executing generated Python."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from blender_policy import inspect_source, inside

def run(request):
    source_path = Path(request['script']).resolve()
    raw = source_path.read_bytes()
    source = raw.decode('utf8')
    report_path = Path(request['report']).resolve()
    reads = request['readRoots']
    writes = request['writeRoots']
    report = inspect_source(source, read_roots=reads, write_roots=writes, filename=str(source_path))
    report['sha256'] = hashlib.sha256(raw).hexdigest()
    report['attemptId'] = request['attemptId']
    if report['sha256'] != request['sha256']:
        report['allowed'] = False
        report['findings'].append({'line':0,'rule':'changed-script','message':'Script changed after queue inspection'})
    # Trusted library helper must be the current source-controlled helper, not a job import.
    helper = Path(request['helper']).resolve()
    if hashlib.sha256(helper.read_bytes()).hexdigest() != request['helperSha256']:
        report['allowed'] = False
        report['findings'].append({'line':0,'rule':'changed-helper','message':'Library helper changed; retry with current source'})
    pack = request.get('materialPack')
    if pack and Path(pack).exists():
        def check_maps(x):
            if isinstance(x, dict):
                for k,v in x.items():
                    if k == 'path' and isinstance(v,str) and not inside(v,reads):
                        report['allowed']=False
                        report['findings'].append({'line':0,'rule':'material-path','message':'Material pack references an unapproved read path'})
                    check_maps(v)
            elif isinstance(x,list):
                for v in x: check_maps(v)
        check_maps(json.loads(Path(pack).read_text(encoding='utf8')))
    report_path.write_text(json.dumps(report,indent=2),encoding='utf8')
    print('ASSET_FORGE_SECURITY '+('allowed' if report['allowed'] else 'blocked'),flush=True)
    if not report['allowed']:
        rules = ', '.join(sorted({f['rule'] for f in report['findings']}))
        raise RuntimeError('Generated Blender script blocked: '+rules+'. Inspect '+str(report_path)+'; saved script/checkpoints preserved.')
    if request.get('inspectOnly'): return
    # Preload safe imports from Blender's installed modules, before generated sys.path changes.
    import bpy, bmesh, mathutils, math, random, collections, itertools, functools, statistics
    # Blender's shipped glTF add-on lazily initializes ctypes/native bindings on Windows.
    # Initialize these trusted dependencies before the generated-code audit hook.
    import io_scene_gltf2.blender.exp.export
    import io_scene_gltf2.blender.imp.blender_gltf
    spec = importlib.util.spec_from_file_location('library_blender',helper)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    sys.modules['library_blender'] = module
    # The helper's Blender C image loads also need a path check, including dynamically built entries.
    original_material = module.build_material
    def build_material(entry):
        for info in entry.get('maps',{}).values():
            if not inside(info.get('path'),reads): raise PermissionError('Material image outside approved roots')
        return original_material(entry)
    module.build_material = build_material
    installed = Path(bpy.app.binary_path).resolve().parent
    python_roots = [str(Path(sys.base_prefix).resolve()),str(installed)]
    protected = [str(report_path.parent)]
    def audit(event,args):
        if event == 'open':
            p = args[0]
            if isinstance(p,int): return
            mode,flags = args[1:3]
            writing = bool((isinstance(mode,str) and any(c in mode for c in 'wax+')) or
                           (isinstance(flags,int) and flags & (os.O_WRONLY|os.O_RDWR|os.O_CREAT|os.O_TRUNC|os.O_APPEND)))
            if writing and (inside(p,protected) or str(p).lower().endswith(('.py','.pyc','.pyd','.dll','.exe'))):
                raise PermissionError('Cannot overwrite code or security evidence')
            if not inside(p,writes if writing else reads+python_roots):
                raise PermissionError('Filesystem access outside approved roots')
        elif event in {'os.listdir','os.scandir'}:
            if not inside(args[0] if args else os.getcwd(),reads+python_roots):
                raise PermissionError('Directory access outside approved roots')
        elif event == 'os.mkdir':
            if not inside(args[0],writes): raise PermissionError('Directory creation outside job/output roots')
        elif event.startswith(('subprocess.', 'socket.', 'ctypes.')) or event in {
            'os.system','os.posix_spawn','os.fork','os.exec','os.spawn','os.startfile',
            'os.remove','os.rmdir','os.rename','os.link','os.symlink','os.chmod','os.chown',
            'os.chdir','os.putenv','os.unsetenv'}:
            raise PermissionError('Generated build runtime operation blocked: '+event)
    # Best effort Python runtime enforcement; native Blender/extensions are outside this boundary.
    sys.dont_write_bytecode = True
    code = compile(source,str(source_path),'exec')
    sys.addaudithook(audit)
    exec(code,{'__name__':'__main__','__file__':str(source_path)})

if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else sys.argv[1:]
    run(json.loads(Path(args[0]).read_text(encoding='utf8')))
