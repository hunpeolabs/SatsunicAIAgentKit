#!/usr/bin/env python3
"""Run the packed new-project picker in a real POSIX terminal, with isolated projects."""
import argparse, hashlib, json, os, pathlib, pty, select, shutil, signal, subprocess, tempfile, time

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--archive", required=True, type=pathlib.Path)
parser.add_argument("--node", default=shutil.which("node"))
parser.add_argument("--output", type=pathlib.Path)
parser.add_argument("--cache", type=pathlib.Path)
args = parser.parse_args()
BASE = args.output or pathlib.Path(tempfile.mkdtemp(prefix="aak-picker-terminal-"))
BASE.mkdir(parents=True, exist_ok=True)
ARCHIVE = args.archive.resolve()
NODE = str(pathlib.Path(args.node).resolve())
ENV = dict(os.environ, PATH=str(pathlib.Path(NODE).parent)+os.pathsep+os.environ["PATH"],
           npm_config_cache=str(args.cache or BASE/"npm-cache"), npm_config_audit="false")
ENV.pop('AI_AGENT_KIT_LANGUAGES',None)
def repo(name):
    root=BASE/name;root.mkdir(exist_ok=True);subprocess.run(['git','init','-q',str(root)],check=True);return root

def run_pty(name, root, command, stages, timeout=180):
    pid, fd=pty.fork()
    if pid==0:
        os.chdir(root);os.execvpe(command[0],command,ENV)
    content=b'';stage=0;start=time.monotonic();status=None
    try:
        while time.monotonic()-start < timeout:
            if select.select([fd],[],[],0.1)[0]:
                try: chunk=os.read(fd,65536)
                except OSError: chunk=b''
                content+=chunk
                if stage<len(stages) and stages[stage][0].encode() in content:
                    marker, keys=stages[stage]
                    if 'before continuing' in marker: assert not (root/'.ai-agent-kit').exists()
                    os.write(fd,keys);stage+=1
            waited, raw=os.waitpid(pid,os.WNOHANG)
            if waited: status=os.waitstatus_to_exitcode(raw);break
        if status is None:
            os.killpg(pid,signal.SIGTERM);os.waitpid(pid,0);raise AssertionError(f'{name} did not exit without extra input')
    finally:
        os.close(fd);(BASE/(name+'.log')).write_bytes(content)
    assert stage==len(stages),(name,stage,content[-1000:])
    return dict(scenario=name,exit_code=status,elapsed_seconds=round(time.monotonic()-start,2),log=name+'.log',terminal='POSIX PTY',stdin_closed_to_finish=False),content.decode(errors='replace')

root=repo('new-npm-project')
r,output=run_pty('npm-new-multiple',root,['npm','install','--foreground-scripts',str(ARCHIVE)], [('Select at least one language.',b'\r'),('Select at least one language before continuing.',b' \x1b[B \r')])
assert r['exit_code']==0,output[-2000:]
meta=json.loads((root/'.ai-agent-kit/installation.json').read_text())
assert meta['languageSelection']['requested_languages']==['python','typescript']
assert meta['languageSelection']['profiles']==['python','typescript-javascript']
assert not (root/'.ai/quality-profiles/rust.yaml').exists()
assert 'Language SDKs installed: none' in output
r['status']='PASSED';rows=[r]
cli=root/'node_modules/@hunpeolabs/ai-agent-kit/dist/bin/ai-agent-kit.mjs'
cancel=repo('cancel-project')
r,output=run_pty('cancel-no-writes',cancel,[NODE,str(cli),'bootstrap','--agents','codex'], [('Select at least one language.',b'\x03')],30)
assert r['exit_code']==1 and not (cancel/'.ai-agent-kit').exists();r['status']='PASSED';rows.append(r)
existing=repo('existing-python-project');(existing/'app.py').write_text('print("Existing")\n')
r,output=run_pty('existing-auto-no-picker',existing,[NODE,str(cli),'bootstrap','--agents','codex'],[],60)
assert r['exit_code']==0 and 'Choose languages for this project' not in output
assert json.loads((existing/'.ai-agent-kit/installation.json').read_text())['languageSelection']['profiles']==['python']
r['status']='PASSED';rows.append(r)
noninteractive=repo('new-unattended-project')
result=subprocess.run([NODE,str(cli),'bootstrap','--agents','codex'],cwd=noninteractive,env=ENV,capture_output=True,text=True,timeout=30)
assert result.returncode==1 and 'Language selection required' in result.stderr and not (noninteractive/'.ai-agent-kit').exists()
rows.append(dict(scenario='unattended-new-without-choice',status='PASSED',exit_code=1,kit_files_written=False))
background=repo('new-background-npm-project')
result=subprocess.run(['npm','install',str(ARCHIVE)],cwd=background,env=ENV,capture_output=True,text=True,timeout=180)
(BASE/'npm-background-no-choice.log').write_text(result.stdout+result.stderr)
assert result.returncode!=0 and 'Language selection required' in result.stdout+result.stderr and not (background/'.ai-agent-kit').exists()
rows.append(dict(scenario='npm-background-without-choice',status='PASSED',exit_code=result.returncode,kit_files_written=False,log='npm-background-no-choice.log'))
result=subprocess.run(['npm','install',str(ARCHIVE)],cwd=background,env=dict(ENV,AI_AGENT_KIT_LANGUAGES='rust'),capture_output=True,text=True,timeout=180)
(BASE/'npm-background-recovery.log').write_text(result.stdout+result.stderr)
assert result.returncode==0,result.stdout+result.stderr
assert json.loads((background/'.ai-agent-kit/installation.json').read_text())['languageSelection']['profiles']==['rust']
rows.append(dict(scenario='npm-background-explicit-choice-recovery',status='PASSED',exit_code=0,profiles=['rust'],log='npm-background-recovery.log'))
record=dict(status='PASSED',archive_sha256=hashlib.sha256(ARCHIVE.read_bytes()).hexdigest(),node=subprocess.check_output([NODE,'--version'],text=True).strip(),platform=os.uname().sysname,architecture=os.uname().machine,scenarios=rows)
(BASE/'result.json').write_text(json.dumps(record,indent=2)+'\n');print(json.dumps(record,indent=2))
