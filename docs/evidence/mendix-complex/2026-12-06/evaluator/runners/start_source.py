import urllib.request,json,base64,pathlib
out=pathlib.Path('/private/tmp/aak-complex-migration-20261206/evaluator');calls=[]
def call(action,params={}):
 req=urllib.request.Request('http://127.0.0.1:8891/',data=json.dumps({'action':action,'params':params}).encode(),headers={'Content-Type':'application/json','X-M2EE-Authentication':base64.b64encode(b'benchmark-local-only').decode()})
 with urllib.request.urlopen(req,timeout=120) as r:b=json.load(r)
 calls.append({'action':action,'response':b});print(action,str(b)[:1400],flush=True);return b
try:
 cfg=json.loads(pathlib.Path('/private/tmp/aak-complex-migration-20261206/baseline-original/deployment/model/config.json').read_text());runtime=cfg['Configuration'];runtime.update(BasePath='/bench/baseline-original/deployment',RuntimePath='/bench/runtime-cache/runtime8/8.18.1.13528/runtime',DTAPMode='D',DatabaseName='default',DatabaseType='HSQLDB',ApplicationRootUrl='http://127.0.0.1:8890/',MicroflowConstants=cfg['Constants'])
 actions=call('get_admin_action_info')['feedback']['action_info']
 if 'update_configuration' not in actions:
  assert call('update_appcontainer_configuration',{'runtime_port':8080,'runtime_listen_addresses':'0.0.0.0'})['result']==0
  call('start')
 assert call('update_configuration',runtime)['result']==0
 r=call('start')
 if r['result'] in [2,3]:
  assert call('execute_ddl_commands')['result']==0
  assert call('start')['result']==0
 else:assert r['result']==0
 status=call('runtime_status');assert status['feedback']['status']=='running'
finally:(out/'source-start-contract-r2.json').write_text(json.dumps(calls,indent=2))
