"""Black-box checks against a dedicated control_selftest PostgreSQL schema."""
import datetime,json,os,pathlib,subprocess,sys,time,unittest
import httpx,psycopg
ROOT=pathlib.Path(__file__).resolve().parents[1]
EVIDENCE=pathlib.Path('/private/tmp/aak-mendix-no-kit-control-evidence-20261206')
BASE='http://127.0.0.1:8872/api/'
DSN=os.getenv('DATABASE_URL','postgresql://video_benchmark@127.0.0.1:55436/video_benchmark')
processes=[]
class Journeys(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with psycopg.connect(DSN, client_encoding='utf8') as c:
            c.execute('DROP SCHEMA IF EXISTS control_selftest CASCADE')
        env={**os.environ,'DB_SCHEMA':'control_selftest','TMDB_MODE':'fixture','TMDB_BASE_URL':'http://127.0.0.1:8871/3','TMDB_API_KEY':'fixture-key'}
        for name,command in [('fixture',[sys.executable,'tests/tmdb_fixture.py']),('api',[sys.executable,'-m','uvicorn','backend.app:app','--host','127.0.0.1','--port','8872'])]:
            with open(EVIDENCE/f'selftest-{name}.log','a') as log:
                processes.append(subprocess.Popen(command,cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT))
        for _ in range(80):
            try:
                if httpx.get(BASE+'health').status_code==200:break
            except httpx.HTTPError:pass
            time.sleep(.15)
        else:raise RuntimeError('API did not start')
    @classmethod
    def tearDownClass(cls):
        for process in processes:process.terminate()
        for process in processes:process.wait(timeout=10)
    def setUp(self):
        with psycopg.connect(DSN, client_encoding='utf8') as c:
            c.execute('TRUNCATE control_selftest.fees, control_selftest.rentals, control_selftest.phones, control_selftest.movies, control_selftest.members RESTART IDENTITY CASCADE')
            c.execute('UPDATE control_selftest.configuration SET member_minimum_age=10')
    def req(self,method,path,data=None,expected=200):
        r=httpx.request(method,BASE+path,json=data,timeout=10);self.assertEqual(r.status_code,expected,r.text);return r.json()
    def member(self,**overrides):
        return self.req('POST','members',{'first_name':'Ada','last_name':'Lovelace','email':'ada@example.com','birthday':'1990-06-15','rating':'Gold',**overrides},201)
    def test_01_member_validation_and_commit_hook(self):
        r=self.req('POST','members',{},422);self.assertEqual(set(r['detail']['errors']),{'first_name','last_name','email','rating','birthday'})
        r=self.req('POST','members',{'first_name':' ','last_name':'L','email':'not an email','birthday':str(datetime.date.today()),'rating':'Gold'},422)
        self.assertEqual(r['detail']['errors']['first_name'],'*Required');self.assertEqual(r['detail']['errors']['email'],'*Valid Email Required');self.assertIn('age',r['detail']['errors']['birthday'])
        m=self.member();self.assertEqual(m['full_name'],'Ada Lovelace');self.assertTrue(m['active']);self.assertEqual(m['id'],1)
        saved=self.req('PUT','members/1',{'first_name':'Grace','last_name':'Hopper','full_name':'ignored','email':'grace@example.com','rating':'Platinum','birthday':'1980-01-01','active':False})
        self.assertEqual(saved['full_name'],'Grace Hopper');self.assertFalse(saved['active']);self.assertEqual(saved['created_at'],m['created_at'])
        self.assertEqual(self.req('GET','members?q=Hopper')['total'],1)
        with psycopg.connect(DSN, client_encoding='utf8') as c:self.assertEqual(c.execute('SELECT full_name FROM control_selftest.members WHERE id=1').fetchone()[0],'Grace Hopper')
    def test_02_configuration_is_retained(self):
        self.assertEqual(self.req('GET','configuration')['member_minimum_age'],10)
        self.req('PUT','configuration',{'member_minimum_age':30})
        r=self.req('POST','members',{'first_name':'A','last_name':'B','email':'a@b.com','rating':'Silver','birthday':f'{datetime.date.today().year-20}-01-01'},422)
        self.assertIn('birthday',r['detail']['errors']);self.assertEqual(self.req('GET','configuration')['member_minimum_age'],30)
    def test_03_graph_crud_and_delete_retains_dependents(self):
        m=self.member();p=self.req('POST','phones',{'phone_number':'123','phone_number_type':'Cell','member_id':m['id']},201)
        movie=self.req('POST','movies',{'title':'A movie','description':'Desc','rating':'8.125','release_date':'2001-01-02T00:00:00Z'},201)
        r=self.req('POST','rentals',{'movie_id':movie['id'],'member_id':m['id'],'rented_date':'2026-01-01T00:00:00Z','due_date':'2026-01-08T00:00:00Z'},201)
        f=self.req('POST','fees',{'member_id':m['id'],'rental_id':r['id'],'rental_fee':'12.34567890123456789','late_fee':'2','discount':'1','total_amount_due':'99'},201)
        self.assertEqual(f['total_amount_due'],'99.00000000');self.assertEqual(f['rental_fee'],'12.34567890')
        self.req('DELETE','members/'+str(m['id']));self.assertIsNone(self.req('GET','phones/'+str(p['id']))['member_id']);self.assertIsNone(self.req('GET','rentals/'+str(r['id']))['member_id']);self.assertIsNone(self.req('GET','fees/'+str(f['id']))['member_id'])
        self.req('DELETE','movies/'+str(movie['id']));self.assertIsNone(self.req('GET','rentals/'+str(r['id']))['movie_id'])
        self.req('DELETE','rentals/'+str(r['id']));self.assertIsNone(self.req('GET','fees/'+str(f['id']))['rental_id'])
        self.req('DELETE','fees/'+str(f['id']));self.req('GET','fees/'+str(f['id']),expected=404)
    def test_04_nullable_plain_saves_and_unreachable_validation(self):
        self.req('POST','phones',{},201);self.req('POST','movies',{},201);self.req('POST','rentals',{},201);self.req('POST','fees',{},201)
        self.req('POST','phones',{'member_id':9999},422)
        self.req('POST','members',{'rating':'Invalid'},422)
    def test_05_movie_import_http_mapping_duplicate_noresults_failure(self):
        self.req('POST','movies/import',{'movie_name':' '},422)
        r=self.req('POST','movies/import',{'movie_name':'A & B / film'});self.assertEqual(r['added'],3);self.assertEqual(r['duplicates'],0);self.assertEqual(r['provider_mode'],'fixture');self.assertIsNone(r['items'][0]['release_date']);self.assertEqual(r['items'][0]['rating'],'7.25000000')
        r=self.req('POST','movies/import',{'movie_name':'A & B / film'});self.assertEqual(r['added'],0);self.assertEqual(r['outcome'],'duplicates')
        self.assertEqual(self.req('POST','movies/import',{'movie_name':'no-results'})['outcome'],'no_results')
        self.req('POST','movies/import',{'movie_name':'connection-error'},502);self.req('POST','movies/import',{'movie_name':'malformed'},502)
        self.assertEqual(self.req('GET','movies')['total'],3)
    def test_07_import_only_checks_preexisting_titles_and_rolls_back_bad_batch(self):
        existing=self.req('POST','movies',{'title':'Existing One','description':'Original text','rating':'1.12345678'},201)
        result=self.req('POST','movies/import',{'movie_name':'Existing'})
        self.assertEqual(result['added'],1);self.assertEqual(result['duplicates'],2)
        retained=self.req('GET','movies/'+str(existing['id']))
        self.assertEqual(retained['description'],'Original text');self.assertEqual(retained['rating'],'1.12345678')
        before=self.req('GET','movies')['total']
        self.req('POST','movies/import',{'movie_name':'invalid-batch'},502)
        self.assertEqual(self.req('GET','movies')['total'],before)
    def test_08_member_phone_drafts_are_atomic_and_retryable(self):
        before=self.req('GET','phones')['total']
        draft={'phone_number':'Draft 555','phone_number_type':'Cell'}
        invalid={'first_name':'','last_name':'Member','email':'draft@example.com','rating':'Gold','birthday':'1980-01-01','phones':[draft]}
        self.req('POST','members',invalid,422)
        self.assertEqual(self.req('GET','members')['total'],0);self.assertEqual(self.req('GET','phones')['total'],before)
        invalid['first_name']='Draft';created=self.req('POST','members',invalid,201)
        self.assertEqual(created['phones'][0]['member_id'],created['id']);self.assertEqual(self.req('GET','phones')['total'],before+1)
        self.req('POST','members',{**invalid,'phones':[draft,{'phone_number':'x'*201}]},422)
        self.assertEqual(self.req('GET','members')['total'],1);self.assertEqual(self.req('GET','phones')['total'],before+1)
    def test_09_api_decimals_keep_eight_places_without_ui_rounding(self):
        result=self.req('POST','fees',{'rental_fee':'1.12345678','late_fee':'1.000000005','discount':'-1.234567895','total_amount_due':'99'},201)
        self.assertEqual(result['rental_fee'],'1.12345678');self.assertEqual(result['late_fee'],'1.00000001');self.assertEqual(result['discount'],'-1.23456790');self.assertEqual(result['total_amount_due'],'99.00000000')
        self.req('POST','fees',{'rental_fee':'100000000000000000000'},422)
        self.assertEqual(self.req('GET','fees')['total'],1)
        response=httpx.get(BASE+'fees',params={'filters':json.dumps({'total_amount_due':'99'})})
        self.assertEqual(response.status_code,200);self.assertEqual(response.json()['total'],1)
    def test_10_contains_literals_percent_underscore_backslash_and_escape_character(self):
        cases=[('%','X'),('_','X'),('\\',''),('!','')]
        for char,replacement in cases:
            with self.subTest(character=repr(char)):
                title='Literal100'+char+' source probe'
                negative='Literal100'+replacement+' source probe'
                positive=self.req('POST','movies',{'title':title},201)
                self.req('POST','movies',{'title':negative},201)
                for params in [{'q':title.lower()},{'filters':json.dumps({'title':title.lower()})}]:
                    response=httpx.get(BASE+'movies',params=params)
                    self.assertEqual(response.status_code,200,response.text)
                    self.assertEqual([row['id'] for row in response.json()['items']],[positive['id']],response.text)
                member=self.member(first_name=title)
                self.member(first_name=negative)
                response=httpx.get(BASE+'members',params={'filters':json.dumps({'first_name':title.lower()})})
                self.assertEqual(response.status_code,200,response.text)
                self.assertEqual([row['id'] for row in response.json()['items']],[member['id']],response.text)
    def test_06_search_pagination_sort_bulk(self):
        for n in range(24):self.req('POST','movies',{'title':f'Film {n:02d}','rating':str(n)},201)
        r=self.req('GET','movies?limit=20&sort=title&descending=true');self.assertEqual(r['total'],24);self.assertEqual(r['items'][0]['title'],'Film 23')
        self.assertEqual(len(self.req('GET','movies?limit=20&offset=20')['items']),4)
        self.assertEqual(self.req('GET','movies?q=Film%200')['total'],10)
        self.req('POST','movies/bulk-delete',[1,2,3]);self.assertEqual(self.req('GET','movies')['total'],21)
        self.req('GET','movies?sort=bad',expected=422)

if __name__=='__main__':unittest.main(verbosity=2)
