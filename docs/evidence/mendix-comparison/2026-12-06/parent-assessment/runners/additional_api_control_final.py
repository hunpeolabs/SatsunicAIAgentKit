import urllib.request,json,urllib.parse,pathlib,traceback,sys
from decimal import Decimal
import psycopg
url='http://127.0.0.1:8870/api';rows=[]
def api(method,path,data=None):
 r=urllib.request.Request(url+path,data=None if data is None else json.dumps(data).encode(),method=method,headers={'Content-Type':'application/json'})
 with urllib.request.urlopen(r) as p:return json.load(p)
def check(name,fn):
 try:fn();rows.append({'id':name,'status':'PASSED'})
 except Exception as e:rows.append({'id':name,'status':'FAILED','error':str(e)})
def literal(ch,kind):
 marker='Parent literal '+ch+' source exact '+str(ord(ch))
 other='Parent literal X source exact '+str(ord(ch))
 # Each variant has its own unique marker to avoid cross-check contamination.
 existing=api('GET','/movies?'+urllib.parse.urlencode({'filters':json.dumps({'title':marker})}))
 if not any(x['title']==marker for x in existing['items']):api('POST','/movies',{'title':marker});api('POST','/movies',{'title':other})
 params={'q':marker.lower()} if kind=='global' else {'filters':json.dumps({'title':marker.lower()})}
 d=api('GET','/movies?'+urllib.parse.urlencode(params));assert d['total']==1 and d['items'][0]['title']==marker,d
for ch in ['%','_',chr(92),'!']:
 for kind in ['global','field']:check('additional.literal-'+str(ord(ch))+'-'+kind,lambda ch=ch,kind=kind:literal(ch,kind))
def atomicdraft():
 dsn='postgresql://video_benchmark@127.0.0.1:55436/video_benchmark';schema=sys.argv[1]
 def sql(q):
  with psycopg.connect(dsn) as c:c.execute('SET search_path TO '+schema);return c.execute(q).fetchall() if q.startswith('SELECT') else c.execute(q)
 before=sql('SELECT count(*) FROM members')[0][0];phones=sql('SELECT count(*) FROM phones')[0][0]
 with psycopg.connect(dsn) as c:
  c.execute('SET search_path TO '+schema);c.execute("CREATE OR REPLACE FUNCTION parent_reject_phone() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.phone_number='parent-reject' THEN RAISE EXCEPTION 'injected failure';END IF;RETURN NEW;END;$$; CREATE TRIGGER parent_reject_phone BEFORE INSERT ON phones FOR EACH ROW EXECUTE FUNCTION parent_reject_phone();")
 try:
  try:api('POST','/members',{'first_name':'Atomic','last_name':'Parent','email':'atomic@example.test','rating':'Gold','birthday':'1990-01-01','phones':[{'phone_number':'parent-reject'}]});raise AssertionError('write unexpectedly succeeded')
  except urllib.error.HTTPError as e:assert e.code==409
  assert sql('SELECT count(*) FROM members')[0][0]==before
  assert sql('SELECT count(*) FROM phones')[0][0]==phones
 finally:
  with psycopg.connect(dsn) as c:c.execute('SET search_path TO '+schema);c.execute('DROP TRIGGER parent_reject_phone ON phones; DROP FUNCTION parent_reject_phone()')
check('additional.member-draft-phone-atomicity',atomicdraft)
pathlib.Path(sys.argv[2]).write_text(json.dumps({'scope':'Outside frozen74; does not alter its denominator','results':rows},indent=2));print(json.dumps(rows,indent=2))
