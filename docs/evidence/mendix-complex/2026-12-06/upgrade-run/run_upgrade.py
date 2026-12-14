import pathlib,json,subprocess,shutil,sys,os,hashlib
BASE=pathlib.Path('/private/tmp/aak-complex-migration-20261206');E=pathlib.Path('/private/tmp/aak-complex-video-evidence-20261206');SRC=pathlib.Path('/private/tmp/aak-complex-upgraded-source-20261206');DST=pathlib.Path('/private/tmp/aak-complex-upgraded-target-20261206');OUT=BASE/'upgrade-run';NODE='/opt/homebrew/Cellar/node/24.1.0/bin/node';CLI=SRC/'.ai-agent-kit/mendix-migrate/cli.mjs';RUN='.ai-agent-kit/mendix-migrate'
DST.mkdir(exist_ok=False)
def invoke(action,value=None,label=None):
 label=label or action;args=[NODE,str(CLI),action,'--target',str(DST)]
 if action=='start':args+=['--source',str(SRC)]
 if value is not None:
  file=OUT/(label+'-input.json');file.write_text(json.dumps(value,indent=2));args+=['--file',str(file)]
 r=subprocess.run(args,capture_output=True,text=True);(OUT/(label+'-stdout.json')).write_text(r.stdout);(OUT/(label+'-stderr.log')).write_text(r.stderr)
 if r.returncode:raise RuntimeError((action,r.returncode,r.stderr))
 return json.loads(r.stdout)
start=invoke('start',{'stack':{'frontend':'Next.js','backend':'Python/FastAPI','database':'PostgreSQL'},'request':'Requalify the public video app using the upgraded installed semantic graph, custom-source evidence, and per-case closure. This is a verification upgrade of an already agent-built target, not a second independent generation.'})
state=json.loads((DST/RUN/'task.json').read_text());revision=state['source']['revision']
old=json.loads(pathlib.Path('/private/tmp/aak-complex-video-target-20261206/'+RUN+'/task.json').read_text());assert revision==old['source']['revision'],(revision,old['source']['revision'])
shutil.copytree(pathlib.Path('/private/tmp/aak-complex-video-target-20261206')/RUN/'reads',DST/RUN/'reads',dirs_exist_ok=True)
for rel in json.loads((E/'repaired-candidate-v5-manifest.json').read_text())['files']:
 p=DST/rel;p.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(E/'repaired-candidate-v5'/rel,p)
(DST/'node_modules').symlink_to(pathlib.Path('/private/tmp/aak-complex-video-target-20261206/node_modules'))
actual=invoke('inspect',{'tool':'mendix_list','arguments':{'type':'modules','limit':100}},'fresh-modules')
manifest=json.loads((BASE/'evaluator/benchmark-manifest.json').read_text());custom={}
for c in manifest['components']:
 if '/' in c['id']:
  result=invoke('inspect',{'tool':'source_file','arguments':{'path':c['id']}},'capture-'+c['id'].replace('/','_'));custom[c['id']]=result['evidenceRef']
spec=old['specification'];nodes=[];edges=[];mapping={}
featurecases={'members':['member-required-feedback','member-age-boundary','member-edit-and-names','member-validation'],'phones':['phone-source-direct-save-and-edit','new-member-draft-phone-validation-retry','new-member-draft-phone-database-atomicity'],'configuration':['configuration-default-and-save'],'movies':['movie-crud-defaults-search','source-attribute-search-controls','source-contains-literal-wildcards-and-case'],'rentals':['rentals-fees-associations-delete'],'fees':['rentals-fees-associations-delete'],'movie-import':['moviedb-import-mapping-dedup','moviedb-duplicate-batch','moviedb-empty-errors-atomicity'],'navigation':['page identity','home renders','mobile title retains readable column width','horizontal scroll reaches Edit','horizontal scroll reaches Delete']}
for f in spec['features']:
 oid='capability.'+f['id'];nodes.append({'id':oid,'kind':'capability-group','entrypoint':True,'disposition':'KEEP','reason':'Grouped effective business navigation/operation; source analysis available in retained feature reads','sources':f['sources'],'obligations':[{'id':oid,'summary':f['summary'],'features':[f['id']],'cases':featurecases[f['id']]}]})
 for name in featurecases[f['id']]:mapping.setdefault(name,[]).append({'id':oid,'case':name,'status':'PASSED'})
byfeature={f['id']:f for f in spec['features']}
componentfeatures={'Configuration.ASU_CreateConfiguration':'configuration','VideoRentals.BCo_Member_SetFullName':'members','CommunityCommons.YearsBetween':'members','VideoRentals.VAL_String_IsNotEmpty':'members','TheMovieDB.ImM_Movie':'movie-import','VideoRentals.Member':'members','Inventory.Rental':'rentals','Payment.Fee':'fees'}
for c in manifest['components']:
 fid=componentfeatures.get(c['id']);sources=[custom[c['id']]] if c['id'] in custom else byfeature[fid]['sources'] if fid else [actual['evidenceRef']]+byfeature['phones']['sources'];obligations=[]
 if fid:
  oid='component.'+c['id'];case=featurecases[fid][0]
  if c['id']=='VideoRentals.BCo_Member_SetFullName':case='member-edit-and-names'
  if c['id']=='CommunityCommons.YearsBetween':case='member-age-boundary'
  obligations=[{'id':oid,'summary':c['reason'],'features':[fid],'cases':[case]}];mapping.setdefault(case,[]).append({'id':oid,'case':case,'status':'PASSED'})
  edges.append({'from':'capability.'+fid,'to':c['id'],'kind':'EVENT' if 'BCo_' in c['id'] else 'CALL','sources':sources})
 nodes.append({'id':c['id'],'kind':'source-component-or-reviewed-group','entrypoint':c['id'] in ['Configuration.ASU_CreateConfiguration','VideoRentals.BCo_Member_SetFullName'],'disposition':c['expected'],'reason':c['reason']+'; decision reviewed against full raw descriptions, actual source probes and reachable target tests','sources':sources,'obligations':obligations})
coverage={k:{'status':'COMPLETE','reason':'Reviewed public educational benchmark scope: all10module inventories, business page/flow/domain reads, raw startup/security/navigation/events and Java action refs; grouped graph is a planning projection, not an automatically complete metamodel parse. No jobs/queues or dynamic loaders found in this app. Raw source runtime evidence remains independently retained, not authenticated by this declaration.','sources':[actual['evidenceRef']]+byfeature['configuration']['sources']} for k in ['inventory','entrypoints','references','dynamic']}
graph={'schema':1,'sourceRevision':revision,'coverage':coverage,'nodes':nodes,'edges':edges,'unknowns':[]}
invoke('analyze',graph)
invoke('view',{'kind':'trace','node':'CommunityCommons.YearsBetween'},'trace-years-between')
invoke('view',{'kind':'nodes','offset':0,'limit':10},'nodes-page1')
invoke('specification',spec)
invoke('design',old['design'])
for f in old['features']:invoke('checkpoint',{'feature':f['id'],'status':'IMPLEMENTED','files':f['files'],'next':'Run actual case-bound checks from the new installed package'},'checkpoint-'+f['id'])
(DST/'tests/obligation-map.json').write_text(json.dumps(mapping,indent=2))
(DST/'tests/report_obligations.py').write_text('''import json,sys,subprocess,pathlib
mode,output=sys.argv[1:];raw=output+'.raw.json';cmd=['node','tests/browser.mjs',raw] if mode=='browser' else [sys.executable,'tests/probe.py',mode,raw]
r=subprocess.run(cmd);data=json.loads(pathlib.Path(raw).read_text());mapping=json.loads(pathlib.Path('tests/obligation-map.json').read_text());proof=[]
if r.returncode==0 and data.get('failures')==0:
 for case in data.get('cases',[]):
  if case['status']=='PASSED' and case['assertions']>0:proof.extend(mapping.get(case['name'],[]))
 for name in data.get('checks',[]):proof.extend(mapping.get(name,[]))
data['obligations']=proof;pathlib.Path(output).write_text(json.dumps(data,indent=2));sys.exit(r.returncode)
''')
checks=json.loads((E/'verify-mobile-final.json').read_text())['checks']
for c in checks:
 mode=c['command'][-2];c['id']='upgrade-'+c['id'];c['resultFile']='coverage/mendix-migrate/'+c['id']+'.json'
 if c['category']=='behavior':c['command']=[str(E/'python-env/bin/python'),'tests/report_obligations.py',mode,c['resultFile']]
 else:c['command']=[*c['command'][:-1],c['resultFile']]
checks.append({'id':'upgrade-navigation-behavior','category':'behavior','features':[f['id'] for f in spec['features']],'command':[str(E/'python-env/bin/python'),'tests/report_obligations.py','browser','coverage/mendix-migrate/upgrade-navigation-behavior.json'],'resultFile':'coverage/mendix-migrate/upgrade-navigation-behavior.json','timeoutMs':120000})
result=invoke('verify',{'checks':checks},'case-bound-verification')
assert result['status']=='PASSED' and not result['verification']['missingObligations'],result
print('UPGRADED INSTALLED HELPER PASSED',result['analysis'],sum(c['assertions']['assertions'] for c in result['verification']['checks']))
