"""Conservative generated-code inspection. This is NOT an OS sandbox."""
import ast
import hashlib
import os
import re

VERSION = 'forge-blender-policy-v1'
IMPORTS = {'bpy', 'bmesh', 'mathutils', 'math', 'random', 'json', 'os', 'sys',
           'pathlib', 'collections', 'itertools', 'functools', 'statistics', 'library_blender',
           'array', 'struct', 'copy', 'hashlib'}
FORBIDDEN = {'eval', 'exec', 'compile', '__import__', 'getattr', 'setattr', 'delattr',
             'globals', 'locals', 'vars', 'breakpoint', 'input', 'memoryview'}
DESTRUCTIVE = {'unlink', 'rmdir', 'rmtree', 'rename', 'chmod',
               'chown', 'symlink', 'popen', 'spawn', 'fork', 'execv',
               'execve', 'startfile', 'load_library', 'driver_add', 'driver_namespace'}

def inside(value, roots):
    try:
        value = os.path.normcase(os.path.realpath(os.fspath(value)))
        return any(os.path.commonpath([value, os.path.normcase(os.path.realpath(r))]) ==
                   os.path.normcase(os.path.realpath(r)) for r in roots)
    except (ValueError, TypeError, OSError):
        return False

def inspect_source(source, *, read_roots, write_roots, filename='build.py'):
    findings = []
    def flag(node, rule, message):
        item = {'line': getattr(node, 'lineno', 0), 'rule': rule, 'message': message}
        if item not in findings:
            findings.append(item)
    try:
        tree = ast.parse(source, filename=filename)
    except (SyntaxError, ValueError, RecursionError) as exc:
        tree = ast.Module(body=[], type_ignores=[])
        flag(None, 'syntax', str(exc))
    aliases, values, counts, uncertain = {}, {}, {}, set()
    parents = {child: node for node in ast.walk(tree) for child in ast.iter_child_nodes(node)}
    def name(n):
        if isinstance(n, ast.Name):
            return aliases.get(n.id, n.id)
        if isinstance(n, ast.Attribute):
            return name(n.value) + '.' + n.attr
        return ''
    def value(n, seen=None):
        seen = set() if seen is None else seen
        if isinstance(n, ast.Constant):
            return n.value
        if isinstance(n, ast.Name) and n.id in values and n.id not in seen and n.id not in uncertain:
            return value(values[n.id], seen | {n.id})
        if isinstance(n, (ast.List, ast.Tuple)):
            return [value(x, seen) for x in n.elts]
        if isinstance(n, ast.Attribute) and n.attr == 'parent':
            v = value(n.value, seen)
            if isinstance(v,str): return os.path.dirname(v)
        if isinstance(n, ast.BinOp):
            a, b = value(n.left, seen), value(n.right, seen)
            if isinstance(a, str) and isinstance(b, str):
                if isinstance(n.op, ast.Add): return a+b
                if isinstance(n.op, ast.Div): return os.path.join(a,b)
        if isinstance(n, ast.Call):
            args = [value(a, seen) for a in n.args]
            if all(isinstance(a, str) for a in args) and args:
                fn = name(n.func)
                if fn in {'pathlib.Path', 'str', 'os.fspath'}: return args[0]
                if fn == 'os.path.join': return os.path.join(*args)
                if fn == 'os.path.dirname': return os.path.dirname(args[0])
                if fn == 'os.path.abspath': return os.path.abspath(args[0])
        return None
    # Aliases are normalized before checking attributes as well as calls.
    for n in ast.walk(tree):
        if isinstance(n, ast.Import):
            for a in n.names:
                aliases[a.asname or a.name] = a.name
                if a.name not in IMPORTS: flag(n, 'import', 'Unexpected import: '+a.name)
        elif isinstance(n, ast.ImportFrom):
            if n.level or n.module not in IMPORTS:
                flag(n, 'import', 'Unexpected import: '+str(n.module))
            for a in n.names:
                aliases[a.asname or a.name] = str(n.module)+'.'+a.name
                if a.name == '*': flag(n, 'import', 'Wildcard imports require explicit names')
        elif isinstance(n, ast.Assign):
            for target in n.targets:
                for binding in ast.walk(target):
                    if isinstance(binding,ast.Name) and isinstance(binding.ctx,ast.Store):
                        values[binding.id] = n.value
                        counts[binding.id] = counts.get(binding.id,0)+1
        elif isinstance(n, ast.arg): uncertain.add(n.arg)
        elif isinstance(n, (ast.AugAssign,ast.AnnAssign,ast.NamedExpr)):
            if isinstance(n.target,ast.Name): uncertain.add(n.target.id)
        elif isinstance(n,(ast.For,ast.comprehension)):
            for target in ast.walk(n.target):
                if isinstance(target,ast.Name): uncertain.add(target.id)
    uncertain.update(k for k,v in counts.items() if v>1)
    def os_or_sys(n,q):
        if q.startswith('os.') and not (q.startswith('os.path') or q in {'os.makedirs','os.fspath','os.sep'}):
            flag(n,'os-access','Unexpected OS operation: '+q)
        if q.startswith('sys.') and q not in {'sys.path','sys.path.insert','sys.path.append','sys.dont_write_bytecode'}:
            flag(n,'sys-access','Unexpected interpreter access: '+q)
    def dangerous(n, q):
        leaf = q.rsplit('.',1)[-1]
        # Blender collections routinely link/unlink objects and remove nodes.
        return leaf in DESTRUCTIVE and not (leaf=='unlink' and q.endswith(('.objects.unlink','.children.unlink')))
    def check_path(n, expr, write=False):
        p = value(expr)
        if not isinstance(p, str):
            flag(n, 'unresolved-path', 'File path must be statically resolvable; rewrite or review this operation')
        elif not inside(p, write_roots if write else read_roots):
            flag(n, 'path-boundary', 'Write outside job/output roots' if write else 'Read outside job/library roots')
        elif write and ('.security' in p.replace('\\','/').split('/') or p.lower().endswith(('.py','.pyc','.exe','.dll','.pyd'))):
            flag(n,'protected-file','Cannot overwrite code or security evidence')
    for n in ast.walk(tree):
        if isinstance(n, ast.Name) and (n.id in FORBIDDEN or n.id.startswith('__')):
            if n.id not in {'__name__', '__file__'}: flag(n, 'dynamic-code', 'Dynamic execution/introspection is not allowed')
        if isinstance(n,ast.Name):
            os_or_sys(n,name(n))
            if name(n) in {'bpy','bpy.data','bpy.ops','os','sys'} and isinstance(n.ctx,ast.Load) and not isinstance(parents.get(n),ast.Attribute):
                flag(n,'capability-alias','Use explicit module calls; do not alias or pass module capabilities')
        if isinstance(n, ast.Attribute):
            q = name(n)
            os_or_sys(n,q)
            parent=parents.get(n)
            direct=(isinstance(parent,ast.Call) and parent.func is n) or (isinstance(parent,ast.Attribute) and parent.value is n)
            if q.startswith('bpy.ops') and not direct:
                flag(n,'capability-alias','Do not alias Blender operators; use explicit inspected calls')
            if q.startswith('bpy.data') and q.count('.')<=2 and not direct:
                flag(n,'capability-alias','Do not alias Blender data collections; use explicit inspected calls')
            if q.startswith('bpy.data.') and q.endswith(('.load','.write','.save','.save_render')) and not direct:
                flag(n,'capability-alias','Do not alias Blender file operations')
            if n.attr.startswith('__') or dangerous(n,q):
                flag(n, 'dangerous-attribute', 'Unsafe attribute: '+n.attr)
            if q.startswith('os.') and not (q.startswith('os.path') or q in {'os.makedirs', 'os.fspath', 'os.sep'}):
                flag(n, 'os-access', 'Unexpected OS operation: '+q)
            if q.startswith('sys.') and not (q == 'sys.path' or q in {'sys.path.insert', 'sys.path.append','sys.dont_write_bytecode'}):
                flag(n, 'sys-access', 'Unexpected interpreter access: '+q)
            safe_pref = q in {'bpy.context.preferences','bpy.context.preferences.filepaths','bpy.context.preferences.filepaths.save_version'}
            if q.startswith(('bpy.app', 'bpy.utils', 'bpy.ops.script', 'bpy.data.texts')) or (q.startswith('bpy.context.preferences') and not safe_pref):
                flag(n, 'blender-code', 'Blender code/configuration access is not allowed')
            if q.startswith('bpy.ops.wm.') and q not in {
                'bpy.ops.wm.read_factory_settings', 'bpy.ops.wm.save_as_mainfile',
                'bpy.ops.wm.open_mainfile', 'bpy.ops.wm.obj_import', 'bpy.ops.wm.obj_export'}:
                flag(n, 'blender-wm', 'Unexpected window-manager operation: '+q)
        if isinstance(n, (ast.Assign, ast.AnnAssign, ast.AugAssign)):
            targets = n.targets if isinstance(n, ast.Assign) else [n.target]
            for target in targets:
                if name(target).startswith(('sys.', 'os.', 'bpy.app')) and not (name(target)=='sys.dont_write_bytecode' and value(n.value) is True):
                    flag(n, 'runtime-mutation', 'Do not change the interpreter or OS configuration')
                if isinstance(target, ast.Attribute) and target.attr in {'filepath','filepath_raw','directory'}:
                    check_path(n, n.value, True)
        if not isinstance(n, ast.Call): continue
        q = name(n.func)
        leaf = q.rsplit('.',1)[-1]
        if q in FORBIDDEN or dangerous(n,q) or q=='os.system':
            flag(n, 'execution', 'Dynamic code, process execution or destructive operation')
        if q in {'sys.path.insert','sys.path.append'}:
            # Legacy builds add the job helper directory; imports are preloaded by the runner.
            check_path(n, n.args[-1] if n.args else None)
        if q in {'open', 'os.makedirs'}:
            expr = n.args[0] if n.args else next((k.value for k in n.keywords if k.arg in {'file','name'}), None)
            mode = value(n.args[1]) if len(n.args)>1 else 'r'
            mode = next((value(k.value) for k in n.keywords if k.arg=='mode'),mode)
            if q=='open' and not isinstance(mode,str): flag(n,'unresolved-mode','File mode must be explicit')
            check_path(n,expr,q=='os.makedirs' or not isinstance(mode,str) or any(x in mode for x in 'wax+'))
        if leaf in {'read_text','read_bytes','write_text','write_bytes','mkdir','open','iterdir','glob','rglob','resolve','home','cwd'} and isinstance(n.func,ast.Attribute) and not q.startswith('bpy.'):
            if q not in {'os.makedirs','open'}:
                check_path(n,n.func.value,leaf in {'write_text','write_bytes','mkdir','open'})
        # Blender C-level IO does not reliably emit Python audit events.
        if q.startswith('bpy.'):
            file_op = ((q.startswith('bpy.data.') and q.endswith(('.load','.write'))) or
                       q.startswith(('bpy.ops.import_', 'bpy.ops.export_')) or
                       q in {'bpy.ops.wm.save_as_mainfile','bpy.ops.wm.open_mainfile','bpy.ops.wm.obj_import','bpy.ops.wm.obj_export'})
            if file_op:
                expr = next((k.value for k in n.keywords if k.arg=='filepath'), n.args[0] if n.args else None)
                check_path(n,expr,'export' in q or 'save_' in q or q.endswith('.write'))
            for k in n.keywords:
                if k.arg in {'filepath','directory'} and not file_op: check_path(n,k.value,True)
    return {'schema': VERSION, 'sha256': hashlib.sha256(source.encode('utf8')).hexdigest(),
            'allowed': not findings, 'findings': findings[:100],
            'scope': 'AST screening and canonical path checks; not an OS sandbox',
            'visualApproved': False}
