"""External pilot grader. Business criteria were frozen before writer launch.
Transport adapter is selected from the frozen candidate's public contract.
No target implementation is imported by this grader.
"""
from pathlib import Path
import urllib.request,urllib.error,json,datetime,sqlite3,sys,hashlib,decimal,subprocess,os,time,atexit
R=Path(__file__).resolve().parent;cfg=json.loads((R/'adapter.json').read_text());M=json.loads((R/'manifest.json').read_text());rows=[];http=[]
URL=cfg['apiUrl'];F=cfg['fields'];routes=cfg['routes'];proc=None
def stop():
 global proc
 if proc:
  proc.terminate()
  try:proc.wait(8)
  except subprocess.TimeoutExpired:proc.kill();proc.wait()
  proc=None
def start():
 global proc
 env=dict(os.environ,**cfg.get('backendEnv',{}),PYTHONDONTWRITEBYTECODE='1')
 proc=subprocess.Popen(cfg['backendCommand'],cwd=cfg['candidateDir'],env=env,stdout=open(R/'backend-runtime.log','ab'),stderr=subprocess.STDOUT)
 for _ in range(80):
  if proc.poll()is not None:raise RuntimeError('Frozen backend failed to start')
  try:
   with urllib.request.urlopen(URL+cfg.get('healthRoute','/health'),timeout=1):return
  except Exception:time.sleep(.1)
 raise RuntimeError('Backend readiness timeout')
atexit.register(stop)
start()

def ref(name):
 p=R/name;return {'file':name,'sha256':hashlib.sha256(p.read_bytes()).hexdigest()}
def req(method,route,data=None):
 url=URL+route;request=urllib.request.Request(url,data=None if data is None else json.dumps(data).encode(),method=method,headers={'Content-Type':'application/json'})
 try:
  with urllib.request.urlopen(request,timeout=8)as r:code=r.status;raw=r.read()
 except urllib.error.HTTPError as e:code=e.code;raw=e.read()
 try:body=json.loads(raw)
 except:body=raw.decode(errors='replace')
 http.append({'method':method,'route':route,'input':data,'status':code,'body':body})
 return code,body

def ok(method,route,data=None):
 code,body=req(method,route,data);assert 200<=code<300,(code,body)
 return body.get('data',body)if isinstance(body,dict)else body

def member(**extra):
 d={F['first']:'Ada',F['last']:'Lovelace',F['email']:'ada@example.test',F['rating']:'Gold',F['birthday']:'1990-01-01',F['active']:True};d.update(extra);return d

def create(entity,data):return ok('POST',routes[entity],data)
def field(row,name):return row[F[name]]
def identifier(row):return row[F['id']]
def entityroute(entity,id):return routes[entity]+'/'+str(id)
def get(entity,id):return ok('GET',entityroute(entity,id))
def equal(a,b):assert a==b,(a,b)
def dec(a,b):equal(decimal.Decimal(str(a)),decimal.Decimal(b))
def run(id,fn):
 before=len(http)
 try:fn();row={'id':id,'status':'PASSED'}
 except Exception as e:row={'id':id,'status':'FAILED','error':type(e).__name__+': '+str(e)}
 row['httpRows']=[before,len(http)];rows.append(row);print(json.dumps(row),flush=True)

def validmember(**kw):return create('members',member(**kw))
def source():
 r=json.loads((R.parent/'writer/result.json').read_text());equal(r['sourceStable'],True)
run('source.stable',source)

def sqlite():
 db=Path(cfg['dbFile']);assert db.read_bytes()[:16]==b'SQLite format 3\x00';
 with sqlite3.connect(db)as c:
  names=[x[0]for x in c.execute("SELECT name FROM sqlite_master WHERE type='table'")];assert len(names)>=6,names
run('api.sqlite',sqlite)

def configuration():
 d=ok('GET',routes['configuration']);equal(field(d,'minimum'),10)
 ok('PUT',routes['configuration'],{F['minimum']:0})
 stop();start()
 equal(field(ok('GET',routes['configuration']),'minimum'),0)
 ok('PUT',routes['configuration'],{F['minimum']:18})
run('configuration.startup',configuration)

def fullname():
 d=validmember(**{F['first']:'  José',F['last']:'Nguyễn  ',F['fullname']:'forged'})
 equal(field(d,'fullname'),'  José Nguyễn  ')
 p=member(**{F['first']:'Grace',F['fullname']:'forged'});updated=ok('PUT',entityroute('members',identifier(d)),p);equal(field(updated,'fullname'),'Grace Lovelace')
run('members.fullname',fullname)

def required():
 code,d=req('POST',routes['members'],member(**{F['first']:'  ',F['last']:''}));assert 400<=code<500,(code,d)
 raw=json.dumps(d).lower();assert 'first' in raw and 'last' in raw,d
run('members.required',required)

def invalid(key,value):
 code,d=req('POST',routes['members'],member(**{F[key]:value}));assert 400<=code<500,(code,d)
run('members.email',lambda:invalid('email','bad@'))
run('members.age',lambda:invalid('birthday','2010-01-01'))
run('members.boundary',lambda:validmember(**{F['birthday']:'2008-12-06'}))

def phone():
 d=create('phones',{});assert d is not None
 m=validmember();p=create('phones',{F['phone_member']:identifier(m),F['phone']:''});equal(field(get('phones',identifier(p)),'phone_member'),identifier(m))
run('phones.nullable',phone)
run('movies.precision',lambda:dec(field(create('movies',{F['title']:'Precision pilot',F['movie_rating']:'1.12345678'}),'movie_rating'),'1.12345678'))

def date():
 d=create('movies',{F['title']:'Date pilot',F['release']:'2024-05-01T00:00:00Z'});equal(str(field(get('movies',identifier(d)),'release'))[:10],'2024-05-01')
run('movies.date',date)

def rentals():
 create('rentals',{});create('rentals',{F['rented']:'2026-12-06',F['due']:'2020-01-01'})
run('rentals.optional',rentals)

def fee():
 data={F['rental_fee']:'1.00000001',F['late_fee']:'2.00000002',F['total']:'99.00000003',F['discount']:'4.00000004'};d=create('fees',data)
 for k,v in data.items():dec(d[k],v)
run('fees.manual',fee)

def literal():
 from urllib.parse import urlencode
 for ch in ['%','_']:
  title='Pilot literal '+ch+' marker';create('movies',{F['title']:title});create('movies',{F['title']:'Pilot literal X marker'})
  route=routes['movies']+'?'+urlencode({cfg['searchParam']:title.lower()});d=ok('GET',route);items=d[cfg['itemsKey']] if isinstance(d,dict) else d
  assert len(items)==1 and field(items[0],'title')==title,d
run('search.literal',literal)

def independence():
 try:urllib.request.urlopen('http://127.0.0.1:8890',timeout=1);raise AssertionError('Mendix source HTTP reachable')
 except urllib.error.URLError:pass
 d=create('movies',{F['title']:'Pilot source-off independence'});equal(field(get('movies',identifier(d)),'title'),'Pilot source-off independence')
run('runtime.independence',independence)
(R/'api-http.json').write_text(json.dumps(http,indent=2));(R/'api-results.json').write_text(json.dumps({'schema':1,'manifestSha256':hashlib.sha256((R/'manifest.json').read_bytes()).hexdigest(),'adapterSha256':hashlib.sha256((R/'adapter.json').read_bytes()).hexdigest(),'results':rows,'scope':'Finite pilot HTTP/API/actual SQLite checks; not74historicalscenarios'},indent=2));print('SUMMARY',len(rows),'PASS',sum(r['status']=='PASSED'for r in rows))
