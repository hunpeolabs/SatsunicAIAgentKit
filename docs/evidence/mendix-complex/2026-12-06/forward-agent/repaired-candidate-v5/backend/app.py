"""Rebuilt actual Lackluster Video business flows. Default mirrors Security Off."""
from contextlib import asynccontextmanager
from datetime import date,datetime,timezone
from decimal import Decimal,InvalidOperation,ROUND_HALF_UP
import json,logging,os,re,urllib.parse,urllib.request,urllib.error
from pathlib import Path
import psycopg
from psycopg.rows import dict_row
from fastapi import FastAPI,Request
from fastapi.responses import JSONResponse

DSN=os.getenv('DATABASE_URL','postgresql://video_benchmark@127.0.0.1:55436/video_benchmark')
SCHEMA=os.getenv('DB_SCHEMA','video_app')
if not re.fullmatch(r'[a-z][a-z0-9_]{0,62}',SCHEMA):raise ValueError('Invalid schema')
EMAIL_REGEX=json.loads((Path(__file__).parent/'source_constants.json').read_text())['email_regex']
RATINGS=['Platinum','Gold','Silver','Sketchy'];PHONE_TYPES=['Home','Work','Cell']
class Problem(Exception):
 def __init__(self,status,message,fields=None):self.status=status;self.message=message;self.fields=fields or {}

def connection():
 c=psycopg.connect(DSN,row_factory=dict_row);c.execute(f'SET search_path TO {SCHEMA}');return c

def initialize():
 with psycopg.connect(DSN) as c:
  c.execute(f'CREATE SCHEMA IF NOT EXISTS {SCHEMA}');c.execute(f'SET search_path TO {SCHEMA}')
  c.execute('''CREATE TABLE IF NOT EXISTS configuration(id integer PRIMARY KEY CHECK(id=1),member_minimum_age integer DEFAULT NULL);
  INSERT INTO configuration(id) VALUES(1) ON CONFLICT DO NOTHING;
  ALTER TABLE configuration ALTER COLUMN member_minimum_age SET DEFAULT NULL;
  UPDATE configuration SET member_minimum_age=10 WHERE member_minimum_age IS NULL;
  CREATE TABLE IF NOT EXISTS members(id bigserial PRIMARY KEY,first_name varchar(200) NOT NULL DEFAULT '',last_name varchar(200) NOT NULL DEFAULT '',full_name varchar(200) NOT NULL DEFAULT '',active boolean NOT NULL DEFAULT true,email varchar(200) NOT NULL DEFAULT '',rating text,birthday date,created_at timestamptz NOT NULL DEFAULT now(),changed_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE IF NOT EXISTS phones(id bigserial PRIMARY KEY,member_id bigint REFERENCES members(id) ON DELETE SET NULL,phone_number varchar(200) NOT NULL DEFAULT '',phone_number_type text);
  CREATE TABLE IF NOT EXISTS movies(id bigserial PRIMARY KEY,title varchar(200) NOT NULL DEFAULT '',description varchar(1000) NOT NULL DEFAULT '',rating numeric(28,8) NOT NULL DEFAULT 0,release_date timestamptz);
  CREATE TABLE IF NOT EXISTS rentals(id bigserial PRIMARY KEY,movie_id bigint REFERENCES movies(id) ON DELETE SET NULL,member_id bigint REFERENCES members(id) ON DELETE SET NULL,rented_date timestamptz,due_date timestamptz);
  CREATE TABLE IF NOT EXISTS fees(id bigserial PRIMARY KEY,member_id bigint REFERENCES members(id) ON DELETE SET NULL,rental_id bigint REFERENCES rentals(id) ON DELETE SET NULL,rental_fee numeric(28,8) NOT NULL DEFAULT 0,late_fee numeric(28,8) NOT NULL DEFAULT 0,total_amount_due numeric(28,8) NOT NULL DEFAULT 0,discount numeric(28,8) NOT NULL DEFAULT 0);
  CREATE OR REPLACE FUNCTION member_fullname() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.full_name=NEW.first_name || ' ' || NEW.last_name;NEW.changed_at=now();RETURN NEW;END;$$;
  DROP TRIGGER IF EXISTS member_fullname ON members;
  CREATE TRIGGER member_fullname BEFORE INSERT OR UPDATE ON members FOR EACH ROW EXECUTE FUNCTION member_fullname();''')

@asynccontextmanager
async def lifespan(app):initialize();yield
app=FastAPI(lifespan=lifespan)
@app.exception_handler(Problem)
async def problem_handler(request,exc):return JSONResponse(status_code=exc.status,content={'error':exc.message,'fields':exc.fields})
@app.exception_handler(psycopg.Error)
async def database_error(request,exc):return JSONResponse(status_code=503,content={'error':'The database operation could not be completed. Retry your changes.'})

def serial(row):
 if isinstance(row,dict):return {k:serial(v) for k,v in row.items()}
 if isinstance(row,list):return [serial(v) for v in row]
 if isinstance(row,Decimal):return format(row,'f')
 if isinstance(row,datetime):return row.astimezone(timezone.utc).isoformat()
 if isinstance(row,date):return row.isoformat()
 return row

def text(data,key,maxlen,default=''):
 value=data.get(key,default)
 if not isinstance(value,str) or len(value)>maxlen:raise Problem(422,f'{key} must be text with at most {maxlen} characters.',{key:'Invalid value'})
 return value

def number(data,key,default='0'):
 raw=data.get(key,default)
 if not isinstance(raw,(str,int,float)) or isinstance(raw,bool) or len(str(raw))>100:raise Problem(422,'Invalid decimal.',{key:'Invalid decimal'})
 try:
  d=Decimal(str(raw))
  if not d.is_finite() or abs(d)>=Decimal('1e20'):raise InvalidOperation()
  return d.quantize(Decimal('.00000001'),rounding=ROUND_HALF_UP)
 except InvalidOperation:raise Problem(422,'Invalid decimal.',{key:'Invalid decimal'})

def datevalue(data,key,onlydate=False):
 value=data.get(key)
 if value in (None,''):return None
 if not isinstance(value,str):raise Problem(422,'Invalid date.',{key:'Invalid date'})
 try:
  if onlydate:return date.fromisoformat(value[:10])
  d=datetime.fromisoformat(value.replace('Z','+00:00'));return d.replace(tzinfo=timezone.utc) if d.tzinfo is None else d
 except ValueError:raise Problem(422,'Invalid date.',{key:'Invalid date'})

def years_between(start,end):
 months=(end.year-start.year)*12+end.month-start.month
 if months>0 and end.day<start.day:months-=1
 elif months<0 and end.day>start.day:months+=1
 return int(months/12)

def member_values(data,c):
 fields={};first=text(data,'first_name',200);last=text(data,'last_name',200);email=text(data,'email',200);rating=data.get('rating');birthday=datevalue(data,'birthday',True)
 for key,value in [('first_name',first),('last_name',last),('email',email)]:
  if not value.strip():fields[key]='*Required'
 if email.strip() and re.fullmatch(EMAIL_REGEX,email) is None:fields['email']='*Valid Email Required'
 if rating not in RATINGS:fields['rating']='*Required'
 if birthday is None:fields['birthday']='*Required'
 else:
  config=c.execute('SELECT member_minimum_age FROM configuration WHERE id=1').fetchone()
  today=date.fromisoformat(os.environ['APP_TODAY']) if os.getenv('APP_TODAY') else datetime.now(timezone.utc).date()
  if config is None or config['member_minimum_age'] is None:raise Problem(503,'Member validation configuration is unavailable.')
  if years_between(birthday,today)<config['member_minimum_age']:fields['birthday']='*Member does not meet minimum age requirement'
 if len(first+' '+last)>200:fields['full_name']='Full name exceeds 200 characters.'
 if fields:raise Problem(422,'Please correct the member details.',fields)
 active=data.get('active',True)
 if type(active) is not bool:raise Problem(422,'Active must be boolean.')
 return {'first_name':first,'last_name':last,'email':email,'rating':rating,'birthday':birthday,'active':active}

TABLES={'members','phones','movies','rentals','fees'}
def values(table,data,c):
 if table=='members':return member_values(data,c)
 if table=='phones':
  kind=data.get('phone_number_type') or None
  if kind not in PHONE_TYPES+[None]:raise Problem(422,'Invalid phone number type.')
  return {'member_id':data.get('member_id') or None,'phone_number':text(data,'phone_number',200),'phone_number_type':kind}
 if table=='movies':return {'title':text(data,'title',200),'description':text(data,'description',1000),'rating':number(data,'rating'),'release_date':datevalue(data,'release_date')}
 if table=='rentals':return {'movie_id':data.get('movie_id') or None,'member_id':data.get('member_id') or None,'rented_date':datevalue(data,'rented_date'),'due_date':datevalue(data,'due_date')}
 if table=='fees':return {**{k:number(data,k) for k in ['rental_fee','late_fee','total_amount_due','discount']},'member_id':data.get('member_id') or None,'rental_id':data.get('rental_id') or None}

def contains_pattern(value):
 return '%'+value.replace('\\','\\\\').replace('%','\\%').replace('_','\\_')+'%'

def known(table):
 if table not in TABLES:raise Problem(404,'Unknown collection.')

def save(c,table,data,oid=None):
 val=values(table,data,c)
 for key in ['member_id','movie_id','rental_id']:
  if key in val and val[key] is not None:
   ref={'member_id':'members','movie_id':'movies','rental_id':'rentals'}[key]
   if not isinstance(val[key],(int,str)) or isinstance(val[key],bool) or not str(val[key]).isdigit():raise Problem(422,'Invalid associated record.',{key:'Invalid reference'})
   if not c.execute(f'SELECT id FROM {ref} WHERE id=%s',(val[key],)).fetchone():raise Problem(422,'Associated record no longer exists.',{key:'Invalid reference'})
 if oid is None:
  keys=list(val);sql=f"INSERT INTO {table} ({','.join(keys)}) VALUES({','.join(['%s']*len(keys))}) RETURNING *";row=c.execute(sql,list(val.values())).fetchone()
 else:
  row=c.execute(f"UPDATE {table} SET {','.join(k+'=%s' for k in val)} WHERE id=%s RETURNING *",list(val.values())+[oid]).fetchone()
  if row is None:raise Problem(404,'Record not found.')
 return serial(row)

@app.get('/api/health')
def health():
 with connection() as c:c.execute('SELECT 1')
 return {'status':'ok','database':'PostgreSQL','source_security':'Off'}
@app.get('/api/configuration')
def get_config():
 with connection() as c:
  c.execute('INSERT INTO configuration(id) VALUES(1) ON CONFLICT DO NOTHING');return c.execute('SELECT * FROM configuration WHERE id=1').fetchone()
@app.put('/api/configuration')
def update_config(data:dict):
 value=data.get('member_minimum_age')
 if 'member_minimum_age' not in data or (value is not None and (type(value) is not int or not -2147483648<=value<=2147483647)):raise Problem(422,'Member minimum age must be a signed32-bit integer or unset.')
 with connection() as c:return c.execute('UPDATE configuration SET member_minimum_age=%s WHERE id=1 RETURNING *',(value,)).fetchone()

@app.post('/api/import-movies')
def import_movies(data:dict):
 query=text(data,'movie_name',200)
 if not query.strip():raise Problem(422,'Required',{'movie_name':'Required'})
 endpoint=os.getenv('MOVIEDB_ENDPOINT','https://api.themoviedb.org/3/search/movie');key=os.getenv('MOVIEDB_API_KEY','')
 if not key and endpoint.startswith('https://api.themoviedb.org/'):raise Problem(503,'MovieDB API key is not configured; enter movies manually or configure the integration.')
 url=endpoint+'?'+urllib.parse.urlencode({'api_key':key,'query':query})
 try:
  with urllib.request.urlopen(url,timeout=float(os.getenv('MOVIEDB_TIMEOUT','300'))) as response:
   raw=response.read(4*1024*1024+1)
   if len(raw)>4*1024*1024:raise ValueError('Response too large')
   body=json.loads(raw)
 except (OSError,ValueError,urllib.error.URLError) as exc:
  logging.getLogger('ACT_TheMovieDB_GetMoviesByName').error('MovieDB GET failed (%s)',type(exc).__name__)
  raise Problem(502,'There was an error with connecting to The MovieDB')
 if not isinstance(body,dict):raise Problem(502,'The MovieDB response could not be imported.')
 total=body.get('total_results',0)
 if total is None:total=0
 if type(total) is not int:raise Problem(502,'The MovieDB response could not be imported.')
 if total>0 and (not isinstance(body.get('results'),list) or any(not isinstance(item,dict) for item in body['results'])):raise Problem(502,'The MovieDB response could not be imported.')
 if not body or total<=0:return {'added':0,'close':False,'message':f'No results were found matching this criteria of "{query}" Please try another Movie Name'}
 try:
  pending=[]
  with connection() as c:
   # Retain source semantics: compare DB records before committing the whole batch.
   c.execute('SELECT pg_advisory_xact_lock(89420261206)')
   for movie in body['results']:
    title=movie.get('title','')
    if not c.execute('SELECT id FROM movies WHERE title=%s LIMIT 1',(title,)).fetchone():pending.append({'title':title,'description':movie.get('overview',''),'rating':movie.get('vote_average',0)})
   created=[save(c,'movies',item) for item in pending]
 except (KeyError,TypeError,AttributeError):raise Problem(502,'The MovieDB response could not be imported.')
 except Problem as exc:
  if exc.status==422:raise Problem(502,'The MovieDB response could not be imported.')
  raise
 count=len(created)
 return {'added':count,'close':True,'message':f'Good job! {count} movies were added to your database!' if count else '0 Movies were added to your database likely due to duplicate records.'}

@app.get('/api/{table}')
def list_records(table:str,request:Request,offset:int=0,limit:int=50,search:str='',active:str='',first_name:str='',last_name:str='',full_name:str='',title:str='',description:str='',member_id:str='',movie_id:str=''):
 known(table)
 if offset<0 or not 1<=limit<=200:raise Problem(400,'Invalid pagination.')
 with connection() as c:
  clauses=[];args=[]
  filters={'first_name':first_name,'last_name':last_name,'full_name':full_name} if table=='members' else {'title':title,'description':description} if table=='movies' else {}
  for key,value in filters.items():
   if value:clauses.append(f'{key} ILIKE %s');args.append(contains_pattern(value))
  numeric_filters={'members':{'member_id':'id'},'movies':{'rating':'rating'},'fees':{k:k for k in ['rental_fee','late_fee','total_amount_due','discount']}}.get(table,{})
  for parameter,column in numeric_filters.items():
   raw=request.query_params.get(parameter,'')
   if raw!='':
    if parameter=='member_id':
     if not raw.isdigit():raise Problem(422,'Member id must be an integer.')
     value=int(raw)
    else:value=number({parameter:raw},parameter)
    clauses.append(f'{column}=%s');args.append(value)
  for key in {'movies':['release_date'],'rentals':['rented_date','due_date']}.get(table,[]):
   raw=request.query_params.get(key,'')
   if raw:
    value=datevalue({key:raw},key,True);clauses.append(f"({key} AT TIME ZONE 'UTC')::date=%s");args.append(value)
  if search:
   key={'members':'full_name','phones':'phone_number','movies':'title','rentals':'id','fees':'id'}[table];clauses.append(f'{key}::text ILIKE %s');args.append(contains_pattern(search))
  if table=='members' and active in ['true','false']:clauses.append('active=%s');args.append(active=='true')
  for key,value in [('member_id',member_id),('movie_id',movie_id)]:
   if value and key in ({'phones':['member_id'],'rentals':['member_id','movie_id'],'fees':['member_id']}.get(table,[])):
    clauses.append(f'{key}=%s');args.append(value)
  where=' WHERE '+' AND '.join(clauses) if clauses else ''
  total=c.execute(f'SELECT count(*) AS total FROM {table}'+where,args).fetchone()['total'];items=c.execute(f'SELECT * FROM {table}'+where+' ORDER BY id DESC LIMIT %s OFFSET %s',args+[limit,offset]).fetchall();return {'items':serial(items),'total':total}
@app.post('/api/{table}',status_code=201)
def create_record(table:str,data:dict):
 known(table)
 with connection() as c:
  drafts=data.get('phones',[]) if table=='members' else []
  if not isinstance(drafts,list) or len(drafts)>200 or any(not isinstance(x,dict) for x in drafts):raise Problem(422,'Invalid draft phone numbers.')
  row=save(c,table,data)
  for draft in drafts:save(c,'phones',{**draft,'member_id':row['id']})
  return row
@app.get('/api/{table}/{oid}')
def get_record(table:str,oid:int):
 known(table)
 with connection() as c:
  row=c.execute(f'SELECT * FROM {table} WHERE id=%s',(oid,)).fetchone()
  if row is None:raise Problem(404,'Record not found.')
  return serial(row)
@app.put('/api/{table}/{oid}')
def update_record(table:str,oid:int,data:dict):
 known(table)
 with connection() as c:return save(c,table,data,oid)
@app.delete('/api/{table}/{oid}')
def delete_record(table:str,oid:int):
 known(table)
 with connection() as c:
  if not c.execute(f'DELETE FROM {table} WHERE id=%s RETURNING id',(oid,)).fetchone():raise Problem(404,'Record not found.')
 return {'deleted':True}
@app.post('/api/movies/bulk-delete')
def bulk_delete(data:dict):
 ids=data.get('ids')
 if not isinstance(ids,list) or len(ids)>200 or any(type(x)is not int for x in ids):raise Problem(422,'Select valid movie IDs.')
 with connection() as c:deleted=c.execute('DELETE FROM movies WHERE id=ANY(%s) RETURNING id',(ids,)).fetchall()
 return {'deleted':len(deleted)}
