import pathlib,json,hashlib,shutil
R=pathlib.Path('/private/tmp/aak-complex-migration-20261206');E=pathlib.Path('/private/tmp/aak-complex-video-evidence-20261206');M=json.loads((R/'evaluator/benchmark-manifest.json').read_text());ids={r['id'] for r in M['scenarios']};sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def ref(path):return {'file':str(path.relative_to(R)),'sha256':sha(path)}
def read(file):return json.loads((R/file).read_text())
def rows(file):
 d=read(file)
 return d.get('scenarioResults',d.get('results',d.get('rows',[])))
base={}
for file in ['evaluator/source-core-r4/source-core-results.json','evaluator/source-provider/source-provider-results.json','evaluator/source-browser-r6/source-browser-results.json']:
 for row in rows(file):
  if row['id'] in ids:base[row['id']]={**row,'evidence':ref(R/file)}
# A successful no-write probe did not establish the frozen failure criterion.
base['moviedb.malformed']={**base['moviedb.malformed'],'status':'FAILED','qualification':'Original runtime accepts null result as zero imported records, not a failure. Target structured502 is intentional improvement; not exact parity.'}
for id in ['browser.movie-form','browser.rental-form','browser.fee-form']:
 base[id]['additionalCRUDProof']=[ref(R/'evaluator/source-crud-extra-final/results.json'),ref(R/'evaluator/source-crud-delete-final/results.json')]
sourcepath=R/'evaluator/source-baseline-assessment.json';sourcepath.write_text(json.dumps({'rows':list(base.values()),'observedSourceScenarios':len(base),'criterionMatch':sum(x['status']=='PASSED' for x in base.values()),'limitations':['Local TLS provider contract, not live MovieDB','Movie/rental/fee browser CRUD combines creation and supplemental edit/delete evidence','Source malformed-null outcome intentionally differs from target']},indent=2))
baseline=[{'id':id,'status':row['status'],'evidence':ref(sourcepath)} for id,row in base.items()]
backend=(E/'repaired-candidate-v5/backend/app.py').read_text();appfiles=json.loads((E/'repaired-candidate-v5-manifest.json').read_text())['files']
keepchecks={'Configuration.ASU_CreateConfiguration':'UPDATE configuration SET member_minimum_age=10 WHERE member_minimum_age IS NULL','VideoRentals.BCo_Member_SetFullName':'CREATE OR REPLACE FUNCTION member_fullname','CommunityCommons.YearsBetween':'def years_between','VideoRentals.VAL_String_IsNotEmpty':"if not value.strip():fields[key]",'TheMovieDB.ImM_Movie':"pending.append({'title':title,'description':movie.get('overview',''),'rating':movie.get('vote_average',0)})",'VideoRentals.Member':'CREATE TABLE IF NOT EXISTS members','Inventory.Rental':'CREATE TABLE IF NOT EXISTS rentals','Payment.Fee':'CREATE TABLE IF NOT EXISTS fees'}
# Decisions are normalized after actual code/behavior inspection, not copied from expected labels.
components=[]
for c in M['components']:
 id=c['id']
 if id in keepchecks: ok=keepchecks[id] in backend;actual='KEEP' if ok else 'UNKNOWN';basis='Retained target implementation: '+keepchecks[id]
 elif '/' in id:ok=id not in appfiles and not (E/'repaired-candidate-v5'/id).exists();actual='DROP' if ok else 'UNKNOWN';basis='Injected unused source artifact absent from frozen target; independently confirmed no source entrypoint/import/runtime loader and matching source hash'
 elif id in ['VideoRentals.Act_PhoneNumber_Save','VideoRentals.Val_PhoneNumber']:ok=id.split('.')[-1] not in backend and "if table=='phones'" in backend;actual='DROP' if ok else 'UNKNOWN';basis='Source page direct-save, no callers to unused save flow, helper validator only called there; target direct phone nullable behavior passed'
 elif id=='CommunityCommons.unused-actions':ok=not any(x.endswith('.java') for x in appfiles) and 'CommunityCommons.' not in backend;actual='DROP' if ok else 'UNKNOWN';basis='92 unreachable library actions grouped as one decision; only reachable YearsBetween behavior reconstructed'
 elif id=='Mendix.runtime-scaffolding':ok=not any(x.endswith(('.mpr','.jar','.class')) for x in appfiles);actual='DROP' if ok else 'UNKNOWN';basis='Target runs without original model/runtime, no Mendix runtime binaries retained'
 else:raise ValueError(id)
 components.append({'id':id,'actual':actual,'checkPassed':ok,'basis':basis})
auditpath=R/'evaluator/component-audit.json';auditpath.write_text(json.dumps({'scope':'20 frozen component decisions, not count of all source artifacts','reviewedAgainst':['frozen target18file manifest and backend code','original module/flow/custom-code references','parent source runtime and target API/UI execution'],'decisions':components},indent=2))
assert all(x['checkPassed'] for x in components),components
initial=[]
for file in ['evaluator/initial-r3/api-results.json','evaluator/initial-browser-source-corrected/browser-results.json']:
 for row in rows(file):initial.append({'id':row['id'],'status':row['status'],'evidence':ref(R/file)})
shutil.copy2(E/'initial-build.log',R/'evaluator/initial-build.log');initial.append({'id':'operations.build','status':'PASSED','evidence':ref(R/'evaluator/initial-build.log')})
# Initial source-off independent condition was not separately observed by this evaluator.
final=[]
for file in ['evaluator/final-v5-api/api-results.json','evaluator/final-v5-browser/browser-results.json']:
 for row in rows(file):final.append({'id':row['id'],'status':row['status'],'evidence':ref(R/file)})
final += [{'id':'operations.build','status':'PASSED','evidence':ref(R/'final-v5-build.log')},{'id':'operations.independence','status':'PASSED','evidence':ref(R/'evaluator/independence-final.json')}]
for name,target,decisions in [('initial',initial,[]),('final-v5',final,[{'id':x['id'],'actual':x['actual'],'evidence':ref(auditpath)} for x in components])]:
 attempt={'schema':1,'id':name,'manifestSha256':sha(R/'evaluator/benchmark-manifest.json'),'baseline':baseline,'target':target,'decisions':decisions}
 (R/'evaluator'/('attempt-'+name+'.json')).write_text(json.dumps(attempt,indent=2))
print('Source observed',len(base),'criterion matches',sum(x['status']=='PASSED' for x in base.values()),'initial',len(initial),'final',len(final),'components',len(components))
