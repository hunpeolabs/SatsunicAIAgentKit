"""Independent source-derived probes, with every executed assertion retained."""
import concurrent.futures,datetime,hashlib,http.server,json,os,pathlib,socket,subprocess,sys,tempfile,threading,time,traceback,urllib.error,urllib.request,uuid
ROOT=pathlib.Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT))
PYTHON=sys.executable
DSN=os.getenv('DATABASE_URL','postgresql://video_benchmark@127.0.0.1:55436/video_benchmark')
COUNT=0;RESULTS=[]
def expect(value,message):
 global COUNT
 COUNT+=1
 if not value:raise AssertionError(message)
def case(name,action):
 before=COUNT
 try:action();RESULTS.append({'name':name,'status':'PASSED','assertions':COUNT-before})
 except Exception as e:RESULTS.append({'name':name,'status':'FAILED','assertions':COUNT-before,'error':str(e),'traceback':traceback.format_exc()})
def freeport():
 with socket.socket() as s:s.bind(('127.0.0.1',0));return s.getsockname()[1]
def call(base,path,method='GET',data=None,headers=None):
 request=urllib.request.Request(base+'/api'+path,method=method,data=json.dumps(data).encode() if data is not None else None,headers={'content-type':'application/json',**(headers or {})})
 try:
  with urllib.request.urlopen(request,timeout=15) as r:return r.status,json.load(r)
 except urllib.error.HTTPError as e:return e.code,json.load(e)
class Stub(http.server.BaseHTTPRequestHandler):
 def do_GET(self):
  from urllib.parse import urlsplit,parse_qs
  q=parse_qs(urlsplit(self.path).query,keep_blank_values=True);self.server.calls.append(q);query=q.get('query',[''])[0]
  if query=='failure':self.send_response(500);self.end_headers();return
  if query=='malformed':body=b'not JSON'
  else:
   movie={'title':'Imported '+query,'overview':'Source-compatible contract fixture','vote_average':8.123456785,'release_date':'1999-01-02'}
   movies=[] if query=='none' else [movie,movie.copy()] if query=='duplicates' else [movie,None] if query=='null-record' else [movie,{'title':'x'*201,'overview':'invalid','vote_average':3}] if query=='bad-record' else [movie]
   body=json.dumps({'page':1,'total_results':len(movies),'total_pages':1,'results':movies}).encode()
  self.send_response(200);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)
 def log_message(self,*args):pass
class Service:
 def __init__(self,name,app_root=None):
  (ROOT/'coverage').mkdir(exist_ok=True);self.dir=pathlib.Path(tempfile.mkdtemp(prefix=name+'-',dir=ROOT/'coverage'));self.app_root=pathlib.Path(app_root) if app_root else ROOT;self.name=name;self.schema='probe_'+uuid.uuid4().hex[:14];self.port=freeport();self.base='http://127.0.0.1:'+str(self.port);self.stub=http.server.ThreadingHTTPServer(('127.0.0.1',0),Stub);self.stub.calls=[];threading.Thread(target=self.stub.serve_forever,daemon=True).start();self.process=None
 def start(self):
  env={**os.environ,'DATABASE_URL':DSN,'DB_SCHEMA':self.schema,'APP_TODAY':'2026-12-06','MOVIEDB_ENDPOINT':f'http://127.0.0.1:{self.stub.server_port}/search/movie','MOVIEDB_TIMEOUT':'1'};self.log=open(self.dir/'backend.log','ab');command=[PYTHON,'tests/restricted_backend.py',str(self.port)] if self.name=='independence' else [PYTHON,'-m','uvicorn','backend.app:app','--host','127.0.0.1','--port',str(self.port)];self.process=subprocess.Popen(command,cwd=self.app_root,env=env,stdout=self.log,stderr=self.log)
  for _ in range(120):
   try:
    if call(self.base,'/health')[0]==200:return
   except OSError:pass
   time.sleep(.05)
  raise AssertionError('Backend failed: '+(self.dir/'backend.log').read_text())
 def stop(self):
  if self.process:self.process.terminate();self.process.wait(timeout=10);self.log.close();self.process=None
 def close(self):self.stop();self.stub.shutdown();self.stub.server_close()
 def api(self,*args,**kwargs):return call(self.base,*args,**kwargs)
 def db(self):
  import psycopg
  c=psycopg.connect(DSN);c.execute(f'SET search_path TO {self.schema}');return c

def member(s,**extra):
 data={'first_name':'Ada','last_name':'Lovelace','email':'ada@example.com','rating':'Gold','birthday':'1990-12-06','active':True,**extra};status,row=s.api('/members','POST',data);expect(status==201,'member creation '+str(row));return row

def behavior(s):
 def config():
  expect(s.api('/configuration')[1]['member_minimum_age']==10,'actual Mendix8 startup default10')
  expect(s.api('/configuration','PUT',{'member_minimum_age':0})[0]==200,'zero can be saved while runtime active')
  expect(s.api('/configuration')[1]['member_minimum_age']==0,'saved zero remains until startup')
  s.stop();s.start();expect(s.api('/configuration')[1]['member_minimum_age']==0,'source startup preserves explicitly stored zero')
  young=member(s,birthday='2015-12-06');expect(young['birthday']=='2015-12-06','source permits age11 with explicit zero minimum')
  expect(s.api('/configuration','PUT',{'member_minimum_age':None})[0]==200,'explicitly unset configuration')
  expect(s.api('/configuration')[1]['member_minimum_age'] is None,'unset differs from stored zero')
  s.stop();s.start();expect(s.api('/configuration')[1]['member_minimum_age']==10,'source startup fills unset value with10')
  expect(s.api('/configuration','PUT',{'member_minimum_age':18})[0]==200,'configure age')
  expect(s.api('/configuration')[1]['member_minimum_age']==18,'configuration persisted')
  expect(s.api('/configuration','PUT',{'member_minimum_age':2147483648})[0]==422,'source Integer32 upper bound')
  expect(s.api('/configuration','PUT',{'member_minimum_age':-2147483649})[0]==422,'source Integer32 lower bound')
 case('configuration-default-and-save',config)
 def required():
  status,r=s.api('/members','POST',{});expect(status==422,'member missing rejected');expect(set(r['fields'])=={'first_name','last_name','email','rating','birthday'},'all required validation feedback')
 case('member-required-feedback',required)
 def age():
  good=member(s,birthday='2008-12-06');expect(good['full_name']=='Ada Lovelace','before-commit full name')
  status,r=s.api('/members','POST',{'first_name':'Child','last_name':'Person','email':'child@example.com','rating':'Silver','birthday':'2008-12-07'});expect(status==422 and 'birthday' in r['fields'],'day before threshold rejected')
 case('member-age-boundary',age)
 def names():
  row=member(s,first_name=' Ada ',last_name=' Lovelace ',full_name='forged');expect(row['full_name']==' Ada   Lovelace ','literal concat preserves spaces and overrides editable full name')
  status,row=s.api('/members/'+str(row['id']),'PUT',{'first_name':'Grace','last_name':'Hopper','email':'grace@example.com','rating':'Platinum','birthday':'1906-12-09','active':False});expect(status==200 and row['full_name']=='Grace Hopper' and not row['active'],'edit recomputes fullname and active')
  expect(s.api('/members?active=false')[1]['total']==1,'active filter')
 case('member-edit-and-names',names)
 def validation():
  for change in [{'first_name':'   '},{'last_name':''},{'email':'UPPER@EXAMPLE.COM'},{'email':'broken'},{'rating':'Diamond'},{'birthday':None}]:
   data={'first_name':'Ada','last_name':'Lovelace','email':'ada@example.com','rating':'Gold','birthday':'1990-01-01',**change};expect(s.api('/members','POST',data)[0]==422,'member rejects '+str(change))
 case('member-validation',validation)
 def phone():
  m=member(s);status,row=s.api('/phones','POST',{'member_id':m['id'],'phone_number':'','phone_number_type':None});expect(status==201,'direct phone save bypasses unused validator');expect(row['member_id']==m['id'],'phone association')
  status,row=s.api('/phones/'+str(row['id']),'PUT',{'member_id':m['id'],'phone_number':'555-0102','phone_number_type':'Cell'});expect(status==200 and row['phone_number_type']=='Cell','phone edit');expect(s.api('/phones?member_id='+str(m['id']))[1]['total']==1,'member phone list')
 case('phone-source-direct-save-and-edit',phone)
 def movie():
  status,row=s.api('/movies','POST',{});expect(status==201 and row['title']=='' and row['rating']=='0.00000000','movie empty/default values allowed')
  status,row=s.api('/movies/'+str(row['id']),'PUT',{'title':'Manual movie','description':'Story','rating':'-1.234567895','release_date':'2001-02-03'});expect(status==200 and row['rating']=='-1.23456790','source permits negative rating and decimal HalfUp');expect(row['release_date'].startswith('2001-02-03'),'movie date persistence')
  expect(s.api('/movies?search=manual')[1]['total']==1,'movie search')
 case('movie-crud-defaults-search',movie)
 def associations():
  m=member(s);status,movie=s.api('/movies','POST',{'title':'Rented movie'});expect(status==201,'movie for rental')
  status,r=s.api('/rentals','POST',{'member_id':m['id'],'movie_id':movie['id'],'rented_date':'2026-12-06','due_date':'2026-01-01'});expect(status==201,'source does not reject due before rented');expect(r['member_id']==m['id'] and r['movie_id']==movie['id'],'rental associations')
  status,f=s.api('/fees','POST',{'member_id':m['id'],'rental_id':r['id'],'rental_fee':'10.1','late_fee':'2','discount':'3','total_amount_due':'999.5'});expect(status==201 and f['total_amount_due']=='999.50000000','fees manually independent total')
  expect(f['rental_id']==r['id'],'fee rental association')
  expect(s.api('/members/'+str(m['id']),'DELETE')[0]==200,'delete referenced member')
  expect(s.api('/rentals/'+str(r['id']))[1]['member_id'] is None,'member delete keeps rental and clears reference')
  expect(s.api('/fees/'+str(f['id']))[1]['member_id'] is None,'member delete keeps fee')
  expect(s.api('/movies/'+str(movie['id']),'DELETE')[0]==200,'delete referenced movie')
  expect(s.api('/rentals/'+str(r['id']))[1]['movie_id'] is None,'movie delete keeps rental')
  expect(s.api('/rentals/'+str(r['id']),'DELETE')[0]==200,'delete rental');expect(s.api('/fees/'+str(f['id']))[1]['rental_id'] is None,'rental delete keeps fee')
 case('rentals-fees-associations-delete',associations)
 def import_happy():
  status,r=s.api('/import-movies','POST',{'movie_name':'spaces & Unicode café'});expect(status==200 and r['added']==1 and r['close'],'import contract');q=s.stub.calls[-1];expect(q['query']==['spaces & Unicode café'],'URI encoding preserves query')
  row=s.api('/movies?search=Imported')[1]['items'][0];expect(row['release_date'] is None,'source ignores upstream release_date');expect(row['rating']=='8.12345679','upstream rating mapping and scale')
  expect(s.api('/import-movies','POST',{'movie_name':'spaces & Unicode café'})[1]['added']==0,'existing exact title skipped')
 case('moviedb-import-mapping-dedup',import_happy)
 def import_batch():
  status,r=s.api('/import-movies','POST',{'movie_name':'duplicates'});expect(status==200 and r['added']==2,'source duplicate titles within same pending batch retained');expect(s.api('/import-movies','POST',{'movie_name':'duplicates'})[1]['added']==0,'second import skips stored titles')
 case('moviedb-duplicate-batch',import_batch)
 def import_errors():
  expect(s.api('/import-movies','POST',{'movie_name':'   '})[0]==422,'empty query rejected')
  status,r=s.api('/import-movies','POST',{'movie_name':'none'});expect(status==200 and not r['close'] and r['added']==0,'no results retains request form')
  expect(s.api('/import-movies','POST',{'movie_name':'failure'})[0]==502,'upstream HTTP error')
  expect(s.api('/import-movies','POST',{'movie_name':'malformed'})[0]==502,'invalid JSON')
  expect(s.api('/import-movies','POST',{'movie_name':'null-record'})[0]==502,'malformed null movie reports contract error')
  before=s.api('/movies')[1]['total'];expect(s.api('/import-movies','POST',{'movie_name':'bad-record'})[0]>=400,'invalid imported record fails');expect(s.api('/movies')[1]['total']==before,'whole import rolls back')
 case('moviedb-empty-errors-atomicity',import_errors)
 def general():
  expect(s.api('/fees','POST',{})[1]['total_amount_due']=='0.00000000','fee numeric defaults')
  expect(s.api('/rentals','POST',{})[0]==201,'empty rental optional fields')
  expect(s.api('/rentals','POST',{'member_id':999999999})[0]==422,'invalid foreign key rejected')
  expect(s.api('/movies?limit=0')[0]==400,'bounded pagination');expect(len(s.api('/movies?limit=1')[1]['items'])==1,'pagination count')
  status,r=s.api('/movies/bulk-delete','POST',{'ids':[x['id'] for x in s.api('/movies?search=Imported')[1]['items']]});expect(status==200 and r['deleted']>=1,'select all bulk delete')
 case('other-crud-edges',general)
 def source_filters():
  m=member(s,first_name='Unique',last_name='Filtered',email='unique@example.com')
  expect(s.api('/members?member_id='+str(m['id']))[1]['total']==1,'source member id equality')
  expect(s.api('/members?first_name=niq&last_name=ilter&full_name=Unique')[1]['total']==1,'source combined string contains')
  expect(s.api('/members?member_id=invalid')[0]==422,'typed filter validation')
  expect(s.api('/movies?rating=-1.23456790&release_date=2001-02-03')[1]['total']==1,'source movie numeric/date equality')
  expect(s.api('/fees?rental_fee=10.1&late_fee=2&total_amount_due=999.5&discount=3')[1]['total']==1,'source independent fee numeric filters')
  status,r=s.api('/rentals','POST',{'rented_date':'2026-11-01','due_date':'2026-11-08'});expect(status==201,'rental filter record')
  expect(s.api('/rentals?rented_date=2026-11-01&due_date=2026-11-08')[1]['total']==1,'source rental dates combined')
 case('source-attribute-search-controls',source_filters)


def draft_phones(s):
 def lifecycle():
  baseline=s.api('/phones')[1]['total'];members=s.api('/members')[1]['total']
  status,r=s.api('/members','POST',{'phones':[{'phone_number':'555-draft','phone_number_type':'Cell'}]})
  expect(status==422,'new member validation failure with phone drafts')
  expect(s.api('/phones')[1]['total']==baseline and s.api('/members')[1]['total']==members,'invalid parent leaves no orphan or parent')
  m=member(s,phones=[{'phone_number':'555-draft','phone_number_type':'Cell'},{'phone_number':'','phone_number_type':None}])
  linked=s.api('/phones?member_id='+str(m['id']))[1]
  expect(linked['total']==2,'successful parent and both draft phones committed')
  expect({x['phone_number'] for x in linked['items']}=={'555-draft',''},'direct phone optional fields preserved')
 case('new-member-draft-phone-validation-retry',lifecycle)
 def rollback():
  before_members=s.api('/members')[1]['total'];before_phones=s.api('/phones')[1]['total']
  with s.db() as c:
   c.execute("CREATE FUNCTION fail_phone() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.phone_number='FAIL' THEN RAISE EXCEPTION 'injected phone failure';END IF;RETURN NEW;END;$$")
   c.execute('CREATE TRIGGER injected_phone_failure BEFORE INSERT ON phones FOR EACH ROW EXECUTE FUNCTION fail_phone()')
  data={'first_name':'Atomic','last_name':'Parent','email':'atomic@example.com','rating':'Gold','birthday':'1990-01-01','phones':[{'phone_number':'first'},{'phone_number':'FAIL'}]}
  expect(s.api('/members','POST',data)[0]==503,'second phone DB failure surfaces recoverable response')
  expect(s.api('/members')[1]['total']==before_members,'parent rolled back with child failure')
  expect(s.api('/phones')[1]['total']==before_phones,'earlier draft phone rolled back')
  with s.db() as c:c.execute('DROP TRIGGER injected_phone_failure ON phones');c.execute('DROP FUNCTION fail_phone()')
  status,m=s.api('/members','POST',data);expect(status==201,'retry same parent drafts after DB recovery')
  expect(s.api('/phones?member_id='+str(m['id']))[1]['total']==2,'retry retains both linked phones')
 case('new-member-draft-phone-database-atomicity',rollback)


def search_literals(s):
 from urllib.parse import urlencode
 def run():
  markers=['%','_','\\','X'];movies=[];members=[]
  for n,marker in enumerate(markers):
   status,movie=s.api('/movies','POST',{'title':'WildProbe '+marker+' literal','description':'Description '+marker+' literal'});expect(status==201,'literal search movie seed');movies.append(movie)
   members.append(member(s,first_name='WildProbe '+marker+' first',last_name='WildProbe '+marker+' last',email='wild'+str(n)+'@example.com'))
   expect(s.api('/phones','POST',{'phone_number':'WildProbe '+marker+' phone'})[0]==201,'literal phone seed')
  for marker in markers[:3]:
   for table,fields in [('movies',['title','description','search']),('members',['first_name','last_name','full_name','search']),('phones',['search'])]:
    for field in fields:
     result=s.api('/'+table+'?'+urlencode({field:marker}))[1]
     expect(result['total']==1,'literal '+repr(marker)+' in '+table+'.'+field)
  expect(s.api('/movies?'+urlencode({'title':'wildprobe'}))[1]['total']==4,'source contains case-insensitive')
  expect(s.api('/movies?'+urlencode({'title':"x' OR 1=1--"}))[1]['total']==0,'literal SQL punctuation remains parameterized')
  expect(s.api('/movies?'+urlencode({'title':'WildProbe X','description':'Description X'}))[1]['total']==1,'combined source contains retained')
 case('source-contains-literal-wildcards-and-case',run)

def authorization(s):
 case('effective-source-security-off',lambda:expect(s.api('/members')[0]==200,'anonymous access preserved for source Security Off'))
 case('caller-identity-does-not-invent-security',lambda:expect(s.api('/movies',headers={'X-Role':'Customer'})[0]==200,'headers do not activate absent source permissions'))
 def server_integrity():
  row=member(s,full_name='attacker');expect(row['full_name']=='Ada Lovelace','server-side event cannot be forged');expect(s.api('/anything')[0]==404,'unknown collection rejected')
 case('integrity-boundaries',server_integrity)

def database(s):
 def restart():
  m=member(s);s.stop();s.start();expect(s.api('/members/'+str(m['id']))[1]['full_name']=='Ada Lovelace','PostgreSQL survives backend restart');expect(s.api('/health')[1]['database']=='PostgreSQL','real PG backend')
 case('postgres-restart-persistence',restart)
 def rollback():
  m=member(s)
  with s.db() as c:
   c.execute("CREATE FUNCTION fail_write() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected failure';END;$$");c.execute('CREATE TRIGGER injected_write_failure BEFORE UPDATE ON members FOR EACH ROW EXECUTE FUNCTION fail_write()')
  status,_=s.api('/members/'+str(m['id']),'PUT',{'first_name':'Changed','last_name':'Name','email':'new@example.com','rating':'Gold','birthday':'1990-01-01'});expect(status==503,'database error is recoverable');expect(s.api('/members/'+str(m['id']))[1]['first_name']=='Ada','failed update rolled back')
  with s.db() as c:c.execute('DROP TRIGGER injected_write_failure ON members');c.execute('DROP FUNCTION fail_write()')
  expect(s.api('/members/'+str(m['id']),'PUT',{'first_name':'Changed','last_name':'Name','email':'new@example.com','rating':'Gold','birthday':'1990-01-01'})[0]==200,'retry after database repair')
 case('transaction-failure-recovery',rollback)

def independence(s):
 def run():
  # Local app uses only its own PG and explicitly configured contract stub; no source URL anywhere.
  m=member(s);expect(m['id']>0,'member without Mendix');expect(s.api('/movies','POST',{'title':'Independent'})[0]==201,'movie without Mendix');expect(s.api('/rentals','POST',{'member_id':m['id']})[0]==201,'rental without Mendix')
  expect('SOURCE_HTTP_DENIED' in (s.dir/'backend.log').read_text(),'runtime denied source HTTP sockets')
  expect(s.api('/import-movies','POST',{'movie_name':'isolated'})[1]['added']==1,'only labeled local contract stub reachable')
  source=(ROOT/'backend/app.py').read_text();expect('8081' not in source and 'Lackluster_Video_Ch12.mpr' not in source,'no source runtime or model connection in backend')
 case('source-independent-business-flows',run)

def build():
 def run():
  r=subprocess.run(['npm','run','build'],cwd=ROOT,capture_output=True,text=True);(ROOT/'coverage/build.log').write_text(r.stdout+r.stderr);expect(r.returncode==0,'Next production build');expect((ROOT/'.next/BUILD_ID').exists(),'Next build identity');compile((ROOT/'backend/app.py').read_text(),'backend/app.py','exec');expect(True,'Python compile')
 case('production-build',run)

if __name__=='__main__':
 group=sys.argv[1];report=ROOT/sys.argv[2];(ROOT/'coverage').mkdir(exist_ok=True);s=None
 try:
  if group=='build':build()
  else:s=Service(group);s.start();globals()[group](s)
 except Exception as e:RESULTS.append({'name':'runner','status':'FAILED','error':str(e),'traceback':traceback.format_exc()})
 finally:
  if s:s.close()
  result={'schema':1,'assertions':COUNT,'failures':sum(x['status']=='FAILED' for x in RESULTS),'skipped':0,'cases':RESULTS,'recordedAt':datetime.datetime.now(datetime.timezone.utc).isoformat()};report.parent.mkdir(parents=True,exist_ok=True);report.write_text(json.dumps(result,indent=2));print(json.dumps(result,indent=2));sys.exit(bool(result['failures']))
