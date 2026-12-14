import json,sys,subprocess,pathlib
mode,output=sys.argv[1:];raw=output+'.raw.json';cmd=['node','tests/browser.mjs',raw] if mode=='browser' else [sys.executable,'tests/probe.py',mode,raw]
r=subprocess.run(cmd);data=json.loads(pathlib.Path(raw).read_text());mapping=json.loads(pathlib.Path('tests/obligation-map.json').read_text());proof=[]
if r.returncode==0 and data.get('failures')==0:
 for case in data.get('cases',[]):
  if case['status']=='PASSED' and case['assertions']>0:proof.extend(mapping.get(case['name'],[]))
 for name in data.get('checks',[]):proof.extend(mapping.get(name,[]))
data['obligations']=proof;pathlib.Path(output).write_text(json.dumps(data,indent=2));sys.exit(r.returncode)
