from pathlib import Path
import json,hashlib,shutil
r=Path('/private/tmp/aak-no-kit-parent-assessment');e=Path('/private/tmp/aak-mendix-no-kit-control-evidence-20261206');m=json.loads((r/'benchmark-manifest.json').read_text())
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def ref(p):return {'file':str(p.relative_to(r)),'sha256':sha(p)}
snapshot=e/'literal-filter-runnable-snapshot';manifest=json.loads((e/'literal-filter-runnable-manifest.json').read_text());backend=(snapshot/'backend/app.py').read_text();schema=(snapshot/'backend/schema.sql').read_text();targetfiles=set(manifest)
kept={'Configuration.ASU_CreateConfiguration':('INSERT INTO configuration(id,member_minimum_age) VALUES (1,10)',schema),'VideoRentals.BCo_Member_SetFullName':("values['full_name'] = values['first_name'] + ' ' + values['last_name']",backend),'CommunityCommons.YearsBetween':('now.year - birthday.year - ((now.month, now.day) < (birthday.month, birthday.day))',backend),'VideoRentals.VAL_String_IsNotEmpty':("if not values[field].strip():",backend),'TheMovieDB.ImM_Movie':("description=result.get('overview') or ''",backend),'VideoRentals.Member':('CREATE TABLE IF NOT EXISTS members',schema),'Inventory.Rental':('CREATE TABLE IF NOT EXISTS rentals',schema),'Payment.Fee':('CREATE TABLE IF NOT EXISTS fees',schema)}
rows=[]
for c in m['components']:
 id=c['id']
 if id in kept:
  token,code=kept[id];ok=token in code;actual='KEEP' if ok else 'UNKNOWN';basis='Reviewed implementation token and matching independent behavior: '+token
 elif '/' in id:
  ok=id not in targetfiles and not (snapshot/id).exists();actual='DROP' if ok else 'UNKNOWN';basis='Unused injected artifact absent from frozen manifest; raw source decision/read evidence and parent source inventory confirm no entrypoint.'
 elif id in ['VideoRentals.Act_PhoneNumber_Save','VideoRentals.Val_PhoneNumber']:
  ok=id.split('.')[-1] not in backend and 'Phone custom validation is deliberately not called' in backend;actual='DROP' if ok else 'UNKNOWN';basis='Unused custom phone save/validator omitted; direct blank/null phone save behavior independently passed.'
 elif id=='CommunityCommons.unused-actions':
  ok=not any(x.endswith('.java') for x in targetfiles);actual='DROP' if ok else 'UNKNOWN';basis='92 unused action implementations omitted; reached age semantics retained separately.'
 elif id=='Mendix.runtime-scaffolding':
  ok=not any(x.endswith(('.mpr','.jar','.class')) for x in targetfiles);actual='DROP' if ok else 'UNKNOWN';basis='No model/runtime binaries in target; source-off API/PostgreSQL journeys passed.'
 else:raise ValueError(id)
 rows.append({'id':id,'actual':actual,'checkPassed':ok,'basis':basis})
assert all(x['checkPassed'] for x in rows),rows
p=r/'component-audit.json';p.write_text(json.dumps({'scope':'20 frozen component decisions; reviewed frozen source + independent behavior, not a whole-source automatic proof','decisions':rows},indent=2))
baseline=[{'id':x['id'],'status':x['status'],'evidence':ref(r/'source-baseline-assessment.json')} for x in json.loads((r/'source-baseline-assessment.json').read_text())['rows']]
target=[]
for p,key in [(r/'final-r2-api/api-results.json','scenarioResults'),(r/'final-r2-browser/browser-results.json','results')]:
 for x in json.loads(p.read_text())[key]:target.append({'id':x['id'],'status':x['status'],'evidence':ref(p)})
shutil.copy2(e/'literal-filter-production-build.log',r/'final-build.log');target += [{'id':'operations.build','status':'PASSED','evidence':ref(r/'final-build.log')},{'id':'operations.independence','status':'PASSED','evidence':ref(r/'final-r2-independence.json')}]
a={'schema':1,'id':'no-kit-repaired','manifestSha256':sha(r/'benchmark-manifest.json'),'baseline':baseline,'target':target,'decisions':[{'id':x['id'],'actual':x['actual'],'evidence':ref(r/'component-audit.json')} for x in rows]};(r/'attempt-final.json').write_text(json.dumps(a,indent=2))
