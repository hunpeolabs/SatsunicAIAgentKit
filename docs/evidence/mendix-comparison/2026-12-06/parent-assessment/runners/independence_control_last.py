import json,subprocess,urllib.request,urllib.error,datetime,pathlib
URL='http://127.0.0.1:8870/api';rows=[]
def request(path,data=None):
 req=urllib.request.Request(URL+path,data=None if data is None else json.dumps(data).encode(),headers={'Content-Type':'application/json'})
 with urllib.request.urlopen(req,timeout=10) as r:return json.load(r)
def check(condition,name):assert condition,name;rows.append(name)
check(not subprocess.check_output(['docker','ps','-aq','--filter','name=^aak-video-source-contract$'],text=True).strip(),'original source container absent')
try:urllib.request.urlopen('http://127.0.0.1:8890',timeout=2);raise AssertionError('source reachable')
except urllib.error.URLError:rows.append('original source HTTP unavailable')
check(request('/health')['database']=='PostgreSQL','actual target PostgreSQL')
m=request('/members',{'first_name':'Independent','last_name':'Control','email':'control@example.test','rating':'Gold','birthday':'1990-01-01'});check(m['full_name']=='Independent Control','member event')
p=request('/phones',{'member_id':m['id'],'phone_number':'independent'});check(p['member_id']==m['id'],'phone persistence')
v=request('/movies',{'title':'Control source-off movie','rating':'1.12345678'});check(v['rating']=='1.12345678','movie precise storage')
r=request('/rentals',{'member_id':m['id'],'movie_id':v['id'],'due_date':'2026-12-25'});check(r['member_id']==m['id'] and r['movie_id']==v['id'],'rental links')
f=request('/fees',{'member_id':m['id'],'rental_id':r['id'],'total_amount_due':'99.12345678'});check(f['total_amount_due']=='99.12345678','manual precise fee')
check(request('/rentals/'+str(r['id']))['id']==r['id'],'fresh readback')
pathlib.Path('/private/tmp/aak-no-kit-parent-assessment/final-r2-independence.json').write_text(json.dumps({'schema':1,'id':'operations.independence','status':'PASSED','recordedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'assertions':len(rows),'checks':rows,'scope':'Repaired frozen app process; original source container absent/HTTP unavailable; actual target API/PostgreSQL; no live provider assurance'},indent=2))
print('PASSED',len(rows))
