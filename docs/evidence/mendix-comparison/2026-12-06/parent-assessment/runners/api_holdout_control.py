"""Independent source-derived holdouts. Does not import target implementation."""
import argparse,json,os,sys,time,subprocess,threading,http.server,urllib.request,urllib.error,urllib.parse,traceback,pathlib,hashlib,concurrent.futures
from decimal import Decimal
from datetime import datetime, timezone
import psycopg
p=argparse.ArgumentParser();p.add_argument('--target',required=True);p.add_argument('--out',required=True);p.add_argument('--schema',required=True);a=p.parse_args();target=pathlib.Path(a.target);out=pathlib.Path(a.out);out.mkdir(parents=True,exist_ok=True)
assert a.schema.startswith('control_') and a.schema.replace('_','').isalnum()
DSN='postgresql://video_benchmark@127.0.0.1:55436/video_benchmark';PORT=8861;STUB=8862;URL=f'http://127.0.0.1:{PORT}/api';results=[];stub_requests=[];proc=None
class Stub(http.server.BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def do_GET(self):
  q=urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query);name=q.get('query',[''])[0];stub_requests.append({'path':self.path,'query':q})
  if name=='provider-error':self.send_response(503);self.end_headers();return
  if name=='empty':body={'total_results':0,'results':[]}
  elif name=='malformed':body={'total_results':2,'results':[{'title':'Rollback-movie','overview':'ok','vote_average':2},None]}
  elif name=='duplicate-batch':body={'total_results':2,'results':[{'title':'Duplicate in response','overview':'same','vote_average':3}]*2}
  else:body={'total_results':2,'results':[{'title':'Existing exact','overview':'do not replace','vote_average':8},{'title':name,'overview':'Imported from local provider contract','vote_average':7.12345678,'release_date':'2020-04-03'}]}
  b=json.dumps(body).encode();self.send_response(200);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(b)));self.end_headers();self.wfile.write(b)
server=http.server.ThreadingHTTPServer(('127.0.0.1',STUB),Stub);threading.Thread(target=server.serve_forever,daemon=True).start()
def transport_path(path):
 parsed=urllib.parse.urlsplit(path);qs=urllib.parse.parse_qs(parsed.query);result={};filters={}
 for key,values in qs.items():
  if key=='search':result['q']=values[-1]
  elif key in ('limit','offset','sort','descending','q','filters'):result[key]=values[-1]
  else:filters[key]=values[-1]
 if filters:result['filters']=json.dumps(filters)
 endpoint='/movies/import' if parsed.path=='/import-movies' else parsed.path
 return endpoint+('?' + urllib.parse.urlencode(result) if result else '')
def api(method,path,data=None,expected=200):
 path=transport_path(path)
 req=urllib.request.Request(URL+path,data=None if data is None else json.dumps(data).encode(),method=method,headers={'Content-Type':'application/json'})
 try:
  with urllib.request.urlopen(req,timeout=10) as r:status=r.status;raw=r.read()
 except urllib.error.HTTPError as e:status=e.code;raw=e.read()
 try:body=json.loads(raw)
 except:body=raw.decode(errors='replace')
 # A documented structured conflict also satisfies the frozen atomic rollback criterion.
 assert status==expected or expected==503 and path=='/movies' and status==409,(method,path,status,expected,body)
 if status==422 and isinstance(body,dict) and isinstance(body.get('detail'),dict):body['fields']=body['detail'].get('errors',{})
 return normalize_wire(body)
def normalize_wire(value):
 # Transport equivalence: decimal trailing zeros and timezone offsets do not change values.
 if isinstance(value,list):return [normalize_wire(x) for x in value]
 if not isinstance(value,dict):return value
 out={k:normalize_wire(v) for k,v in value.items()}
 for k in ('rating','rental_fee','late_fee','total_amount_due','discount'):
  if k in out and out[k] is not None:
   try:out[k]=format(Decimal(str(out[k])),'.8f')
   except Exception:pass
 for k in ('release_date','rented_date','due_date'):
  if isinstance(out.get(k),str) and 'T' in out[k]:
   d=datetime.fromisoformat(out[k].replace('Z','+00:00'))
   if d.tzinfo:out[k]=d.astimezone(timezone.utc).isoformat()
 return out

def sql(query,args=()):
 with psycopg.connect(DSN) as c:
  c.execute(f'SET search_path TO {a.schema}');r=c.execute(query,args);return r.fetchall() if r.description else None

def start():
 global proc
 env=dict(os.environ,DATABASE_URL=DSN,DB_SCHEMA=a.schema,APP_TODAY='2026-12-06',TMDB_BASE_URL=f'http://127.0.0.1:{STUB}',TMDB_API_KEY='local-contract-test',PYTHONDONTWRITEBYTECODE='1')
 log=open(out/'backend.log','ab');proc=subprocess.Popen([sys.executable,'-m','uvicorn','backend.app:app','--host','127.0.0.1','--port',str(PORT)],cwd=target,env=env,stdout=log,stderr=subprocess.STDOUT)
 for _ in range(100):
  if proc.poll() is not None:raise RuntimeError('Backend start failed')
  try:api('GET','/health');return
  except Exception:time.sleep(.1)
 raise RuntimeError('Backend readiness timeout')
def stop():
 global proc
 if proc:
  proc.terminate()
  try:proc.wait(10)
  except subprocess.TimeoutExpired:proc.kill();proc.wait()
  proc=None

def run(id,fn):
 before=time.monotonic()
 try:fn();r={'id':id,'status':'PASSED'}
 except Exception as e:r={'id':id,'status':'FAILED','error':str(e),'traceback':traceback.format_exc()}
 r['durationSeconds']=time.monotonic()-before;results.append(r);print(id,r['status'],r.get('error',''),flush=True)

def equal(actual,expected):assert actual==expected,(actual,expected)
def member(**kw):return dict(first_name='Ada',last_name='Lovelace',email='ada@example.test',rating='Gold',birthday='1990-01-01',active=True,**kw)
def mdata(**kw):d=member();d.update(kw);return d
def create(table,data):return api('POST','/'+table,data,201)
def get(table,id):return api('GET',f'/{table}/{id}')
def total(table):return api('GET','/'+table)['total']
def invalid_member(key,value):
 data=mdata(**{key:value});r=api('POST','/members',data,422);assert key in r['fields'],r

def checks():
 run('configuration.init-existing',lambda:(api('PUT','/configuration',{'member_minimum_age':18}),stop(),start(),equal(api('GET','/configuration')['member_minimum_age'],18)))
 run('configuration.init-singleton',lambda:(stop(),start(),equal(sql('SELECT count(*) FROM configuration')[0][0],1)))
 run('configuration.save',lambda:(api('PUT','/configuration',{'member_minimum_age':18}),equal(api('GET','/configuration')['member_minimum_age'],18)))
 run('members.valid',lambda:equal(create('members',mdata())['full_name'],'Ada Lovelace'))
 for sid,key,value in [('first-required','first_name','   '),('last-required','last_name','  '),('email-required','email',''),('email-invalid','email','bad@'),('rating-required','rating',None),('birthday-required','birthday',None),('under-age','birthday','2010-01-01')]:run('members.'+sid,lambda key=key,value=value:invalid_member(key,value))
 run('members.age-boundary',lambda:create('members',mdata(birthday='2008-12-06')))
 def aggregate():
  r=api('POST','/members',{'first_name':' ','last_name':'','email':'bad','rating':None,'birthday':None},422);assert set(['first_name','last_name','email','rating','birthday']).issubset(r['fields']),r
 run('members.aggregate-errors',aggregate)
 run('members.fullname-create',lambda:equal(create('members',mdata(first_name='  José',last_name='Nguyễn  ',full_name='forged'))['full_name'],'  José Nguyễn  '))
 def fullname_update():
  r=create('members',mdata());updated=api('PUT',f"/members/{r['id']}",mdata(first_name='Grace',full_name='forged'));equal(updated['full_name'],'Grace Lovelace')
 run('members.fullname-update',fullname_update)
 def autonumber():
  first=create('members',mdata())['id'];second=create('members',mdata())['id'];assert second>first
 run('members.autonumber',autonumber)
 run('members.active',lambda:equal(create('members',mdata(active=False))['active'],False))
 run('members.unicode',lambda:equal(create('members',mdata(first_name=' Hùng ',last_name='李'))['first_name'],' Hùng '))
 mem=create('members',mdata());phone=create('phones',{'member_id':mem['id'],'phone_number':'555','phone_number_type':'Cell'});mov=create('movies',{'title':'Parent Movie'});rent=create('rentals',{'member_id':mem['id'],'movie_id':mov['id']});fee=create('fees',{'member_id':mem['id'],'rental_id':rent['id']})
 def delete_member():
  api('DELETE',f"/members/{mem['id']}");equal(get('phones',phone['id'])['member_id'],None);equal(get('rentals',rent['id'])['member_id'],None);equal(get('fees',fee['id'])['member_id'],None)
 run('members.delete',delete_member)
 run('phones.delete-member',lambda:equal(get('phones',phone['id'])['member_id'],None))
 run('phones.save-direct',lambda:equal(create('phones',{'phone_number':'','phone_number_type':None})['phone_number'],''))
 run('phones.nullable-fields',lambda:equal(create('phones',{})['phone_number_type'],None))
 def phone_link():
  m=create('members',mdata());p=create('phones',{'member_id':m['id'],'phone_number':'x'});equal(get('phones',p['id'])['member_id'],m['id'])
 run('phones.link',phone_link)
 def phone_edit():
  p=create('phones',{});equal(api('PUT',f"/phones/{p['id']}",{'phone_number':'new','phone_number_type':'Home'})['phone_number'],'new')
 run('phones.edit',phone_edit)
 run('movies.create',lambda:equal(create('movies',{'title':'Test Movie','description':'Long description','rating':'1.23456789'})['description'],'Long description'))
 def movie_edit():
  r=create('movies',{'title':'old'});equal(api('PUT',f"/movies/{r['id']}",{'title':'new','description':'updated'})['title'],'new')
 run('movies.edit',movie_edit)
 run('movies.empty-title',lambda:equal(create('movies',{})['title'],''))
 run('movies.decimal',lambda:equal(create('movies',{'rating':'1.12345678'})['rating'],'1.12345678'))
 run('movies.release-date',lambda:equal(create('movies',{'release_date':'2024-05-01T00:00:00Z'})['release_date'][:10],'2024-05-01'))
 def movie_search():
  create('movies',{'title':'Needle-Exact'});create('movies',{'title':'Other-Haystack'});r=api('GET','/movies?title=Needle-Exact');equal(r['total'],1)
 run('movies.search',movie_search)
 def movie_delete():
  api('DELETE',f"/movies/{mov['id']}");equal(get('rentals',rent['id'])['movie_id'],None)
 run('movies.delete',movie_delete)
 mem2=create('members',mdata());mov2=create('movies',{'title':'Rental movie'})
 run('rentals.create',lambda:equal(create('rentals',{'member_id':mem2['id'],'movie_id':mov2['id']})['movie_id'],mov2['id']))
 def rental_edit():
  r=create('rentals',{});equal(api('PUT',f"/rentals/{r['id']}",{'member_id':mem2['id'],'due_date':'2027-01-01'})['member_id'],mem2['id'])
 run('rentals.edit',rental_edit)
 run('rentals.nullable',lambda:equal(create('rentals',{})['due_date'],None))
 run('rentals.backdated',lambda:create('rentals',{'rented_date':'2026-12-06','due_date':'2020-01-01'}))
 def rental_delete():
  api('DELETE',f"/rentals/{rent['id']}");equal(get('fees',fee['id'])['rental_id'],None)
 run('rentals.delete',rental_delete)
 fd={'rental_fee':'1.00000001','late_fee':'2.00000002','total_amount_due':'99.00000003','discount':'4.00000004','member_id':mem2['id']}
 run('fees.create',lambda:equal({k:create('fees',fd)[k] for k in fd if k!='member_id'},{k:fd[k] for k in fd if k!='member_id'}))
 run('fees.manual-total',lambda:equal(create('fees',fd)['total_amount_due'],'99.00000003'))
 run('fees.negative',lambda:equal(create('fees',{'rental_fee':'-1'})['rental_fee'],'-1.00000000'))
 run('fees.precision',lambda:equal(create('fees',{'discount':'0.12345678'})['discount'],'0.12345678'))
 run('fees.member-link',lambda:equal(create('fees',fd)['member_id'],mem2['id']))
 def fee_delete():
  f=create('fees',fd);api('DELETE',f"/fees/{f['id']}");equal(get('members',mem2['id'])['id'],mem2['id'])
 run('fees.delete',fee_delete)
 create('movies',{'title':'Existing exact','description':'original','rating':'2'})
 def required_query():
  n=len(stub_requests);api('POST','/import-movies',{'movie_name':'  '},422);equal(len(stub_requests),n)
 run('moviedb.name-required',required_query)
 def encoded():
  q='A & B + C?';api('POST','/import-movies',{'movie_name':q});equal(stub_requests[-1]['query']['query'],[q]);assert '%26' in stub_requests[-1]['path']
 run('moviedb.encode',encoded)
 def mapping():
  api('POST','/import-movies',{'movie_name':'Mapping result'});r=api('GET','/movies?title=Mapping%20result')['items'][0];equal(r['description'],'Imported from local provider contract');equal(r['rating'],'7.12345678');equal(r['release_date'],None)
 run('moviedb.map',mapping)
 def existing():
  api('POST','/import-movies',{'movie_name':'Mapping result'});r=api('GET','/movies?title=Existing%20exact');equal(r['total'],1);equal(r['items'][0]['description'],'original')
 run('moviedb.existing',existing)
 def batch():
  n=total('movies');r=api('POST','/import-movies',{'movie_name':'Batch unique'});equal(r['added'],1);equal(total('movies'),n+1)
 run('moviedb.new-batch',batch)
 def zero():
  n=total('movies');r=api('POST','/import-movies',{'movie_name':'empty'});equal(r['added'],0);equal(total('movies'),n)
 run('moviedb.empty-results',zero)
 def provider_error():
  n=total('movies');api('POST','/import-movies',{'movie_name':'provider-error'},502);equal(total('movies'),n)
 run('moviedb.provider-error',provider_error)
 def duplicate():equal(api('POST','/import-movies',{'movie_name':'duplicate-batch'})['added'],2)
 run('moviedb.duplicate-batch',duplicate)
 def malformed():
  n=total('movies');api('POST','/import-movies',{'movie_name':'malformed'},502);equal(total('movies'),n)
 run('moviedb.malformed',malformed)
 def restart():
  row=create('movies',{'title':'Restart durable'});stop();start();equal(get('movies',row['id'])['title'],'Restart durable')
 run('operations.restart',restart)
 def atomic():
  sql("CREATE OR REPLACE FUNCTION evaluator_reject() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.title='Atomic reject' THEN RAISE EXCEPTION 'injected write failure';END IF;RETURN NEW;END;$$; CREATE TRIGGER evaluator_reject BEFORE INSERT ON movies FOR EACH ROW EXECUTE FUNCTION evaluator_reject();")
  try:
   n=total('movies');api('POST','/movies',{'title':'Atomic reject'},503);equal(total('movies'),n)
  finally:sql('DROP TRIGGER evaluator_reject ON movies; DROP FUNCTION evaluator_reject()')
 run('operations.atomic-failure',atomic)
 def parallel_members():
  with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:ids=list(pool.map(lambda _:create('members',mdata())['id'],range(12)))
  equal(len(set(ids)),12)
 run('operations.parallel-create',parallel_members)
 run('operations.db-schema',lambda:equal(sql("SELECT count(*) FROM information_schema.tables WHERE table_schema=%s AND table_name IN ('members','phones','movies','rentals','fees','configuration')",(a.schema,))[0][0],6))
 run('authorization.effective-off',lambda:equal(api('GET','/health')['status'],'ok'))
 run('authorization.unsafe-id',lambda:api('GET','/members/not-an-integer',expected=422))
 def injection():
  title="x'); DROP TABLE members; --";r=create('movies',{'title':title});equal(r['title'],title);assert total('members')>0
 run('authorization.injection',injection)

try:
 with psycopg.connect(DSN) as c:c.execute(f'DROP SCHEMA IF EXISTS {a.schema} CASCADE')
 start();checks()
finally:
 stop();server.shutdown();(out/'api-results.json').write_text(json.dumps({'schema':1,'target':str(target),'scenarioResults':results,'stubRequests':stub_requests,'scope':'Independent API/PG execution; local MovieDB contract stub, not live provider acceptance'},indent=2))
print('SUMMARY',len(results),'passed',sum(r['status']=='PASSED' for r in results),'failed',sum(r['status']=='FAILED' for r in results))
sys.exit(any(r['status']=='FAILED' for r in results))
