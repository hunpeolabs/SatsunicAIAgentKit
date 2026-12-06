import os,unittest,json,sqlite3,subprocess,sys
from pathlib import Path
from unittest.mock import patch
from io import BytesIO
ROOT=Path(__file__).resolve().parents[1]
os.environ['DATABASE_PATH']=str(ROOT/'runtime/test.sqlite3')
from fastapi.testclient import TestClient
from backend import main as m
client=TestClient(m.app)
class ApiTests(unittest.TestCase):
 def setUp(self):
  with m.db() as c:
   for t in ['phone_numbers','fees','rentals','movies','members']:c.execute('DELETE FROM '+t)
   c.execute('UPDATE configuration SET member_minimum_age=10')
 def member(self,**values):
  d=dict(first_name='Ada',last_name='Lovelace',email='ada@example.com',rating='Gold',birthday='1980-01-01');d.update(values)
  r=client.post('/api/members',json=d);self.assertEqual(r.status_code,201,r.text);return r.json()
 def test_public_crud_and_commit_hook(self):
  x=self.member(full_name='forged');self.assertEqual(x['full_name'],'Ada Lovelace');self.assertTrue(x['active'])
  r=client.patch('/api/members/'+str(x['id']),json={'last_name':'Byron','full_name':'forged'});self.assertEqual(r.json()['full_name'],'Ada Byron')
  self.assertEqual(client.get('/api/members/'+str(x['id'])).status_code,200)
 def test_required_and_whitespace(self):
  r=client.post('/api/members',json={'first_name':'  '});self.assertEqual(r.status_code,422)
  self.assertEqual(set(r.json()['detail']['fields']),{'first_name','last_name','email','rating','birthday'})
  self.assertEqual(client.get('/api/members').json(),[])
 def test_email_pattern(self):
  r=client.post('/api/members',json=dict(first_name='A',last_name='B',email='bad',rating='Gold',birthday='1980-01-01'))
  self.assertEqual(r.json()['detail']['fields']['email'],'*Valid Email Required')
 def test_age_and_explicit_zero(self):
  r=client.post('/api/members',json=dict(first_name='A',last_name='B',email='a@b.com',rating='Gold',birthday=m.date.today().isoformat()))
  self.assertEqual(r.status_code,422)
  client.put('/api/configuration',json={'member_minimum_age':0})
  self.member(birthday=m.date.today().isoformat())
  self.assertEqual(client.get('/api/configuration').json()['member_minimum_age'],0)
 def test_integer_boundaries(self):
  for v in [True,1.5,2147483648,'12']:
   self.assertEqual(client.put('/api/configuration',json={'member_minimum_age':v}).status_code,422)
  self.assertEqual(client.put('/api/configuration',json={'member_minimum_age':-2147483648}).status_code,200)
 def test_literal_contains_filters(self):
  self.member(first_name='A%_name');self.member(first_name='Other',active=False)
  self.assertEqual(len(client.get('/api/members',params={'first_name':'%_'}).json()),1)
  self.assertEqual(len(client.get('/api/members?active=false').json()),1)
 def test_phone_plain_save_optional_fields(self):
  x=self.member();r=client.post(f"/api/members/{x['id']}/phone-numbers",json={})
  self.assertEqual(r.status_code,200);self.assertIsNone(r.json()['phone_number_type'])
  self.assertEqual(len(client.get(f"/api/members/{x['id']}/phone-numbers").json()),1)
 def test_member_phone_batch_rollback_retry(self):
  payload=dict(first_name='A',last_name='B',email='a@b.com',rating='Silver',birthday='1980-01-01',phone_numbers=[{'phone_number':'123','phone_number_type':'Home'},{'phone_number':'456','phone_number_type':'Work'}])
  with m.db() as c:c.execute("CREATE TRIGGER fail_second BEFORE INSERT ON phone_numbers WHEN NEW.phone_number='456' BEGIN SELECT RAISE(ABORT,'injected'); END")
  try:
   self.assertEqual(client.post('/api/members',json=payload).status_code,422)
   self.assertEqual(client.get('/api/members').json(),[]);self.assertEqual(client.get('/api/phone-numbers').json(),[])
  finally:
   with m.db() as c:c.execute('DROP TRIGGER fail_second')
  self.assertEqual(client.post('/api/members',json=payload).status_code,201)
  self.assertEqual(len(client.get('/api/phone-numbers').json()),2)
 def test_association_deletion_keeps_other_records(self):
  x=self.member();movie=client.post('/api/movies',json={'title':'Video'}).json()
  rental=client.post('/api/rentals',json={'member_id':x['id'],'movie_id':movie['id']}).json()
  fee=client.post('/api/fees',json={'member_id':x['id'],'rental_id':rental['id']}).json()
  phone=client.post('/api/phone-numbers',json={'member_id':x['id']}).json()
  client.delete('/api/members/'+str(x['id']))
  for entity,obj in [('rentals',rental),('fees',fee),('phone-numbers',phone)]:self.assertIsNone(client.get(f"/api/{entity}/{obj['id']}").json()['member_id'])
  client.delete('/api/rentals/'+str(rental['id']));self.assertIsNone(client.get('/api/fees/'+str(fee['id'])).json()['rental_id'])
  self.assertEqual(client.get('/api/movies/'+str(movie['id'])).status_code,200)
 def test_missing_association(self):self.assertEqual(client.post('/api/rentals',json={'movie_id':999999}).status_code,422)
 def test_decimal_precision_and_manual_total(self):
  r=client.post('/api/fees',json={'rental_fee':'1.234567895','late_fee':'2','total_amount_due':'99','discount':'-1.005'}).json()
  self.assertEqual(r['rental_fee'],'1.23456790');self.assertEqual(r['total_amount_due'],'99.00000000');self.assertEqual(r['discount'],'-1.00500000')
  self.assertEqual(client.post('/api/fees',json={'rental_fee':'NaN'}).status_code,422)
 def test_null_versus_zero(self):
  r=client.post('/api/movies',json={}).json();self.assertEqual(r['rating'],'0.00000000')
  r=client.post('/api/movies',json={'rating':None}).json();self.assertIsNone(r['rating'])
 def test_date_offset_and_birthday(self):
  r=client.post('/api/rentals',json={'rented_date':'2026-02-03T14:00:00-06:00'}).json();self.assertEqual(r['rented_date'],'2026-02-03T14:00:00-06:00')
  self.assertEqual(self.member(birthday='1980-01-01T00:00:00')['birthday'],'1980-01-01')
 def test_import_contract_duplicate_and_mapping(self):
  client.post('/api/movies',json={'title':'Existing'})
  data={'total_results':3,'results':[{'title':'Existing'},{'title':'New','overview':'Story','vote_average':7.25,'release_date':'2000-01-01'},{'title':'New','overview':'Second','vote_average':3}]}
  with patch.dict(os.environ,{'TMDB_BASE_URL':'http://127.0.0.1:9999/3'}),patch.object(m.urllib.request,'urlopen',return_value=BytesIO(json.dumps(data).encode())) as fetch:
   r=client.post('/api/movies/import',json={'movie_name':'A & B'});self.assertEqual(r.json()['added'],2);self.assertIn('query=A+%26+B',fetch.call_args.args[0])
  rows=client.get('/api/movies?title=New').json();self.assertEqual(len(rows),2);self.assertIsNone(rows[0]['release_date']);self.assertEqual(rows[0]['rating'],'7.25000000')
 def test_import_empty_malformed_failure_atomicity(self):
  with patch.dict(os.environ,{'TMDB_BASE_URL':'http://127.0.0.1:9999/3'}):
   for payload in [b'',b'{"total_results":0,"results":[]}']:
    with patch.object(m.urllib.request,'urlopen',return_value=BytesIO(payload)):
     r=client.post('/api/movies/import',json={'movie_name':'Nothing'});self.assertEqual(r.status_code,200);self.assertFalse(r.json()['close'])
   for payload in [b'bad',b'{"total_results":1,"results":"bad"}',b'{"total_results":2,"results":[{"title":"Valid"},{"title":"Invalid","vote_average":"bad"}]}']:
    with patch.object(m.urllib.request,'urlopen',return_value=BytesIO(payload)):self.assertEqual(client.post('/api/movies/import',json={'movie_name':'X'}).status_code,502)
   with patch.object(m.urllib.request,'urlopen',side_effect=TimeoutError):self.assertEqual(client.post('/api/movies/import',json={'movie_name':'X'}).status_code,502)
  self.assertEqual(client.get('/api/movies').json(),[])
 def test_provider_missing_and_required(self):
  self.assertEqual(client.post('/api/movies/import',json={'movie_name':' '}).status_code,422)
  with patch.dict(os.environ,{'TMDB_BASE_URL':''}):self.assertEqual(client.post('/api/movies/import',json={'movie_name':'X'}).status_code,503)
 def test_persistence_fresh_process_startup(self):
  x=self.member();client.put('/api/configuration',json={'member_minimum_age':0})
  script="from backend.main import db; import json;\nwith db() as c: print(json.dumps([c.execute('select full_name from members').fetchone()[0],c.execute('select member_minimum_age from configuration').fetchone()[0]]))"
  r=subprocess.run([sys.executable,'-c',script],cwd=ROOT,capture_output=True,text=True,check=True)
  self.assertEqual(json.loads(r.stdout),['Ada Lovelace',0])
 def test_length_sort_pagination(self):
  self.assertEqual(client.post('/api/movies',json={'title':'a'*201}).status_code,422)
  for title in ['C','A','B']:client.post('/api/movies',json={'title':title})
  self.assertEqual([r['title'] for r in client.get('/api/movies?sort=title&limit=1&offset=1').json()],['B'])
 def test_not_found(self):
  self.assertEqual(client.get('/api/no-entity').status_code,404);self.assertEqual(client.delete('/api/movies/999999').status_code,404)
if __name__=='__main__':
 suite=unittest.defaultTestLoader.loadTestsFromTestCase(ApiTests)
 result=unittest.TextTestRunner(verbosity=2).run(suite)
 (ROOT/'runtime/test-results.json').write_text(json.dumps({'tests':result.testsRun,'failures':len(result.failures),'errors':len(result.errors),'skipped':len(result.skipped),'sourceRuntimeParity':'UNVERIFIED','providerTesting':'mocked HTTP transport; no live network'},indent=2))
 sys.exit(not result.wasSuccessful())
