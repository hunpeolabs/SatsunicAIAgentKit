import os, re, json, sqlite3, urllib.request, urllib.parse
from pathlib import Path
from datetime import datetime,date,timezone
from decimal import Decimal,InvalidOperation,ROUND_HALF_UP
from contextlib import contextmanager
from fastapi import FastAPI,HTTPException,Request,Body
from fastapi.middleware.cors import CORSMiddleware

ROOT=Path(__file__).resolve().parent
DB=Path(os.getenv('DATABASE_PATH',str(ROOT.parent/'runtime/video.sqlite3')))
DB.parent.mkdir(parents=True,exist_ok=True)
app=FastAPI(title='Lackluster Video API',version='1.0.0',description='Public CRUD matching source Security Off. Decimal values are strings. See README.md.')
app.add_middleware(CORSMiddleware,allow_origins=['http://localhost:3971','http://127.0.0.1:3971'],allow_methods=['*'],allow_headers=['*'])
@contextmanager
def db():
 c=sqlite3.connect(DB,timeout=15);c.row_factory=sqlite3.Row;c.execute('PRAGMA foreign_keys=ON')
 try:
  yield c;c.commit()
 except: c.rollback();raise
 finally:c.close()
with db() as c:c.executescript((ROOT/'schema.sql').read_text())
FIELDS={
 'members':dict(first_name='',last_name='',full_name='',email='',rating=None,birthday=None,active=True),
 'phone-numbers':dict(phone_number='',phone_number_type=None,member_id=None),
 'movies':dict(title='',description='',rating='0',release_date=None),
 'rentals':dict(rented_date=None,due_date=None,member_id=None,movie_id=None),
 'fees':dict(rental_fee='0',late_fee='0',total_amount_due='0',discount='0',member_id=None,rental_id=None)}
DECIMALS={'movies':{'rating'},'fees':{'rental_fee','late_fee','total_amount_due','discount'}}
EMAIL=re.compile((ROOT/'email_pattern.txt').read_text())
def table(entity):
 if entity not in FIELDS:raise HTTPException(404,'Unknown entity')
 return entity.replace('-','_')
def error(fields):raise HTTPException(422,detail={'message':'Please correct the highlighted fields','fields':fields})
def record(row,entity):
 d=dict(row)
 if entity=='members':d['active']=bool(d['active']);d['member_id']=d['id']
 return d
def get(c,entity,id):
 r=c.execute(f'SELECT * FROM {table(entity)} WHERE id=?',(id,)).fetchone()
 if not r:raise HTTPException(404,'Record not found')
 return record(r,entity)
def normalize(entity,payload,old=None):
 values={**FIELDS[entity],**({k:v for k,v in old.items() if k in FIELDS[entity]} if old else {}),**{k:v for k,v in payload.items() if k in FIELDS[entity]}}
 errs={}
 for k,v in values.items():
  if k in DECIMALS.get(entity,set()):
   if v is None or v=='':values[k]=None;continue
   try:
    if isinstance(v,bool):raise ValueError()
    dec=Decimal(str(v))
    if not dec.is_finite() or abs(dec)>=Decimal('1e20'):raise ValueError()
    values[k]=format(dec.quantize(Decimal('.00000001'),rounding=ROUND_HALF_UP),'f')
   except (ValueError,InvalidOperation):errs[k]='Enter a valid decimal'
  elif k.endswith('_id'):
   if v=='':values[k]=None
   elif v is not None and (type(v)!=int or v<1):errs[k]='Select a valid record'
  elif k in ['birthday','release_date','rented_date','due_date']:
   if not v:values[k]=None
   else:
    try:
     dt=datetime.fromisoformat(v.replace('Z','+00:00'));values[k]=dt.date().isoformat() if k=='birthday' else (dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt).isoformat()
    except (ValueError,TypeError,AttributeError):errs[k]='Enter a valid date'
  elif k=='active':
   if type(v)!=bool:errs[k]='Must be true or false'
  elif k in ['rating','phone_number_type']:
   allowed=['Platinum','Gold','Silver','Sketchy'] if k=='rating' else ['Home','Work','Cell']
   if v=='':values[k]=None
   elif v is not None and v not in allowed:errs[k]='Invalid selection'
  elif v is None:values[k]=''
  elif not isinstance(v,str) or len(v)>(1000 if k=='description' else 200):errs[k]='Text exceeds maximum length'
 if entity=='members':
  for k in ['first_name','last_name','email','rating','birthday']:
   if not isinstance(values[k],str) or not values[k].strip():errs[k]='*Required'
  if values['email'] and not EMAIL.fullmatch(values['email']):errs['email']='*Valid Email Required'
  if values['birthday'] and 'birthday' not in errs:
   born=date.fromisoformat(values['birthday']);today=date.today()
   months=(today.year-born.year)*12+today.month-born.month
   if months>0 and today.day<born.day:months-=1
   elif months<0 and today.day>born.day:months+=1
   age=(abs(months)//12)*(1 if months>=0 else -1)
   with db() as c:minimum=c.execute('SELECT member_minimum_age FROM configuration WHERE id=1').fetchone()[0]
   if minimum is not None and age<minimum:errs['birthday']='*Member does not meet minimum age requirement'
  values['full_name']=str(values['first_name'])+' '+str(values['last_name'])
  if len(values['full_name'])>200:errs['full_name']='Full name exceeds maximum length'
 if errs:error(errs)
 return values

def save(c,entity,payload,id=None):
 old=get(c,entity,id) if id is not None else None
 values=normalize(entity,payload,old)
 if entity=='members':
  values['changed_date']=datetime.now(timezone.utc).isoformat()
  if not old:values['created_date']=values['changed_date']
 try:
  if old:c.execute(f'UPDATE {table(entity)} SET '+','.join(k+'=?' for k in values)+' WHERE id=?',[*values.values(),id])
  else:id=c.execute(f'INSERT INTO {table(entity)} ('+','.join(values)+') VALUES ('+','.join('?' for _ in values)+')',list(values.values())).lastrowid
 except sqlite3.IntegrityError: error({'association':'Referenced record does not exist'})
 if entity=='members' and 'phone_numbers' in payload:
  for phone in payload['phone_numbers']:save(c,'phone-numbers',{**phone,'member_id':phone.get('member_id') or id},phone.get('id'))
 return get(c,entity,id)

@app.get('/api/health')
def health():return {'status':'ok','security':'Off','database':'SQLite'}
@app.get('/api/configuration')
def configuration():
 with db() as c:return dict(c.execute('SELECT * FROM configuration WHERE id=1').fetchone())
@app.put('/api/configuration')
@app.patch('/api/configuration')
def configuration_save(payload:dict=Body(...)):
 value=payload.get('member_minimum_age')
 if value is not None and (type(value)!=int or not -2147483648<=value<=2147483647):error({'member_minimum_age':'Enter a 32-bit integer'})
 with db() as c:c.execute('UPDATE configuration SET member_minimum_age=? WHERE id=1',(value,))
 return configuration()

@app.post('/api/movies/import')
def import_movies(payload:dict=Body(...)):
 name=payload.get('movie_name','')
 if not isinstance(name,str) or not name.strip():error({'movie_name':'Required'})
 base=os.getenv('TMDB_BASE_URL','')
 if not base:raise HTTPException(503,'MovieDB provider is not configured. Set TMDB_BASE_URL and TMDB_API_KEY.')
 url=base.rstrip('/')+'/search/movie?'+urllib.parse.urlencode({'api_key':os.getenv('TMDB_API_KEY',''),'query':name})
 try:
  with urllib.request.urlopen(url,timeout=float(os.getenv('TMDB_TIMEOUT','10'))) as response:raw=response.read(5000000)
  data=json.loads(raw) if raw else None
 except Exception:raise HTTPException(502,'There was an error with connecting to The MovieDB')
 if data is None or (isinstance(data,dict) and data.get('total_results',0)==0):return {'added':0,'close':False,'message':f'No results were found matching this criteria of "{name}" Please try another Movie Name'}
 if not isinstance(data,dict) or not isinstance(data.get('results'),list):raise HTTPException(502,'Invalid MovieDB response')
 try:
  with db() as c:
   c.execute('BEGIN IMMEDIATE')
   existing={r[0] for r in c.execute('SELECT title FROM movies')};batch=[]
   for item in data['results']:
    if not isinstance(item,dict) or not isinstance(item.get('title'),str):raise ValueError()
    if item['title'] not in existing:batch.append(normalize('movies',{'title':item['title'],'description':item.get('overview',''),'rating':item.get('vote_average',0)}))
   for v in batch:save(c,'movies',v)
 except (ValueError,HTTPException):raise HTTPException(502,'Invalid MovieDB response; no movies were imported')
 n=len(batch)
 return {'added':n,'close':True,'message':f'Good job! {n} movies were added to your database!' if n else '0 Movies were added to your database likely due to duplicate records.'}

@app.get('/api/members/{id}/phone-numbers')
def member_phones(id:int):
 with db() as c:
  get(c,'members',id)
  return [dict(r) for r in c.execute('SELECT * FROM phone_numbers WHERE member_id=? ORDER BY id',(id,))]
@app.post('/api/members/{id}/phone-numbers')
def add_phone(id:int,payload:dict=Body(...)):
 with db() as c:return save(c,'phone-numbers',{**payload,'member_id':id})
@app.get('/api/{entity}')
def listing(entity:str,request:Request,limit:int=100,offset:int=0):
 t=table(entity)
 with db() as c:rows=[record(r,entity) for r in c.execute(f'SELECT * FROM {t} ORDER BY id')]
 for key,value in request.query_params.items():
  if value=='' or key in ['limit','offset','sort','order']:continue
  if key=='q':rows=[r for r in rows if value.casefold() in ' '.join(str(v) for v in r.values()).casefold()]
  elif key in FIELDS[entity] or key in ['id','member_id']:
   if key in ['first_name','last_name','full_name','title','description','email','phone_number']:rows=[r for r in rows if value.casefold() in str(r.get(key,'')).casefold()]
   elif key in DECIMALS.get(entity,set()):
    try:rows=[r for r in rows if r[key] is not None and Decimal(r[key])==Decimal(value)]
    except InvalidOperation:rows=[]
   elif key in ['birthday','release_date','rented_date','due_date']:rows=[r for r in rows if str(r.get(key,'')).startswith(value)]
   else:rows=[r for r in rows if str(r.get(key,'')).lower()==value.lower()]
 sort=request.query_params.get('sort','id')
 if sort in ['id',*FIELDS[entity]]:rows.sort(key=lambda r:(r.get(sort) is None,Decimal(r[sort]) if sort in DECIMALS.get(entity,set()) and r[sort] is not None else r.get(sort)),reverse=request.query_params.get('order')=='desc')
 return rows[max(0,offset):max(0,offset)+max(1,min(limit,1000))]
@app.post('/api/{entity}',status_code=201)
def create(entity:str,payload:dict=Body(...)):
 table(entity)
 with db() as c:return save(c,entity,payload)
@app.get('/api/{entity}/{id}')
def retrieve(entity:str,id:int):
 with db() as c:return get(c,entity,id)
@app.put('/api/{entity}/{id}')
@app.patch('/api/{entity}/{id}')
def update(entity:str,id:int,payload:dict=Body(...)):
 with db() as c:return save(c,entity,payload,id)
@app.delete('/api/{entity}/{id}')
def delete(entity:str,id:int):
 with db() as c:
  get(c,entity,id);c.execute(f'DELETE FROM {table(entity)} WHERE id=?',(id,))
 return {'deleted':id}
