"""Executable source-derived acceptance probes. Counts assertions as executed."""
import concurrent.futures
import http.cookiejar
import json
import os
from pathlib import Path
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

ROOT=Path(__file__).resolve().parents[1]
COUNT=0

def check(value,message):
    global COUNT
    COUNT+=1
    if not value:raise AssertionError(message)

class Client:
    def __init__(self,url):
        self.url=url;self.cookies=http.cookiejar.CookieJar();self.opener=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.cookies))
    def call(self,path,method='GET',data=None,headers=None):
        req=urllib.request.Request(self.url+'/api'+path,data=json.dumps(data).encode() if data is not None else None,method=method,headers={'Content-Type':'application/json',**(headers or {})})
        try:
            with self.opener.open(req,timeout=10) as r:return r.status,json.load(r)
        except urllib.error.HTTPError as e:return e.code,json.load(e)
    def login(self,name):
        status,user=self.call('/login','POST',{'username':name,'password':'Orders-local-2026!'})
        check(status==200,'login '+name)
        return user

class App:
    def __init__(self,group):
        self.dir=Path(tempfile.mkdtemp(prefix=group+'-',dir=ROOT/'coverage'));self.db=self.dir/'orders.sqlite';self.process=None
        with socket.socket() as sock:sock.bind(('127.0.0.1',0));self.port=sock.getsockname()[1]
        self.url=f'http://127.0.0.1:{self.port}'
    def start(self,deny=False):
        self.log=open(self.dir/'server.log','ab')
        self.process=subprocess.Popen([sys.executable,'server.py','--db',str(self.db),'--port',str(self.port),'--seed-demo']+(['--deny-outbound'] if deny else []),cwd=ROOT,stdout=self.log,stderr=self.log)
        for _ in range(100):
            try:
                with urllib.request.urlopen(self.url,timeout=.2):return
            except (OSError,urllib.error.URLError):time.sleep(.05)
        raise AssertionError('server startup failed: '+(self.dir/'server.log').read_text())
    def stop(self):
        if self.process:
            self.process.terminate();self.process.wait(timeout=10);self.log.close();self.process=None
    def client(self,name=None):
        c=Client(self.url)
        if name:c.login(name)
        return c

def create(c,number='PO-001',quantity=3,price='12.34567890'):
    status,order=c.call('/orders','POST',{'number':number,'quantity':quantity,'price':price});check(status==201,'create draft');return order

def behavior(a):
    alice=a.client('alice');manager=a.client('manager')
    o=create(alice);oid=o['id'];check(o['status']=='Draft' and o['total']=='0.00000000','source draft defaults')
    check(o['owner']=='alice' and o['tenant']=='north','authenticated owner/tenant')
    status,o=alice.call(f'/orders/{oid}','PATCH',{'number':'PO-EDIT','quantity':7,'price':'0.123456785'});check(status==200 and o['price']=='0.12345679','HalfUp scale 8')
    status,o=alice.call(f'/orders/{oid}/submit','POST',{});check(status==200 and o['total']=='0.86419753' and o['status']=='Submitted','exact total and submit')
    check(alice.call(f'/orders/{oid}/submit','POST',{})[0]==409,'duplicate submit rejected')
    check(alice.call(f'/orders/{oid}','PATCH',{'quantity':1,'price':'0'})[0]==409,'nonDraft edit rejected')
    check(manager.call(f'/orders/{oid}/review','POST',{'approve':'yes'})[0]==422,'strict review boolean')
    status,o=manager.call(f'/orders/{oid}/review','POST',{'approve':True});check(status==200 and o['status']=='Approved' and o['total']=='0.86419753','approval preserves total')
    check(manager.call(f'/orders/{oid}/review','POST',{'approve':False})[0]==409,'terminal review rejected')
    reject=create(alice,'REJECT',1,'0');check(manager.call(f"/orders/{reject['id']}/review",'POST',{'approve':False})[0]==409,'cannot review draft')
    check(alice.call(f"/orders/{reject['id']}/submit",'POST',{})[0]==200,'zero-price allowed')
    status,row=manager.call(f"/orders/{reject['id']}/review",'POST',{'approve':False});check(status==200 and row['status']=='Rejected','rejection')
    for quantity,price in [(0,'1'),(-1,'1'),(1.5,'1'),(True,'1'),(1,'-1'),(1,'NaN'),(1,'Infinity')]:
        check(alice.call('/orders','POST',{'quantity':quantity,'price':price})[0]==422,'invalid quantity/price')
    check(alice.call('/orders','POST',{'number':'x'*81,'quantity':1,'price':'1'})[0]==422,'number max length')
    check(alice.call('/orders','POST',{'quantity':1,'price':'1','status':'Approved'})[0]==422,'protected status')
    big=create(alice,'BIG',9007199254740993,'0.00000001');check(big['quantity']=='9007199254740993','64-bit quantity survives JSON exactly')
    check(alice.call(f"/orders/{big['id']}/submit",'POST',{})[1]['total']=='90071992.54740993','large exact quantity total')
    check(alice.call('/orders?limit=0')[0]==400,'pagination invalid')
    check(len(alice.call('/orders?limit=1')[1]['items'])==1,'pagination honored')
    race=create(alice,'RACE');path=f"/orders/{race['id']}/submit"
    with concurrent.futures.ThreadPoolExecutor(2) as pool:results=list(pool.map(lambda _:alice.call(path,'POST',{})[0],range(2)))
    check(sorted(results)==[200,409],'atomic concurrent submission')
    path=f"/orders/{race['id']}/review"
    with concurrent.futures.ThreadPoolExecutor(2) as pool:results=list(pool.map(lambda approve:manager.call(path,'POST',{'approve':approve})[0],[True,False]))
    check(sorted(results)==[200,409],'atomic conflicting reviews')

def authorization(a):
    anonymous=a.client();check(anonymous.call('/orders')[0]==401,'anonymous list denied');check(anonymous.call('/orders','POST',{'quantity':1,'price':'1'})[0]==401,'anonymous create denied')
    check(anonymous.call('/login','POST',{'username':'alice','password':'bad'})[0]==401,'bad password')
    alice=a.client('alice');bob=a.client('bob');manager=a.client('manager');eve=a.client('eve');south=a.client('south-manager');o=create(alice);oid=o['id']
    for c in [bob,eve,south]:
        check(c.call(f'/orders/{oid}')[0]==404,'invisible detail')
        check(c.call(f'/orders/{oid}/submit','POST',{})[0]==404,'invisible submit')
        check(c.call(f'/orders/{oid}/review','POST',{'approve':True})[0]==404,'invisible review')
        check(c.call('/orders')[1]['total']==0,'no list leak')
    check(manager.call('/orders')[1]['total']==1,'same-tenant manager list')
    check(manager.call(f'/orders/{oid}/submit','POST',{})[0]==403,'manager execute submit denied')
    check(manager.call(f'/orders/{oid}','PATCH',{'quantity':2,'price':'1'})[0]==403,'manager cannot edit owner')
    check(alice.call(f'/orders/{oid}/review','POST',{'approve':True})[0]==403,'employee execute review denied')
    for field in ['owner','tenant','role','total']:
        check(alice.call('/orders','POST',{'quantity':1,'price':'1',field:'forged'})[0]==422,'cannot forge '+field)
    check(alice.call(f'/orders/{oid}/submit','POST',{},headers={'Origin':'https://attacker.invalid'})[0]==403,'cross-origin denied')
    check(alice.call('/logout','POST',{})[0]==200,'logout');check(alice.call('/orders')[0]==401,'logged out cookie denied')

def database(a):
    alice=a.client('alice');o=create(alice);oid=o['id'];a.stop();a.start()
    status,row=alice.call(f'/orders/{oid}');check(status==200 and row['price']=='12.34567890' and row['status']=='Draft','order and session persist after restart')
    with sqlite3.connect(a.db) as db:db.execute("CREATE TRIGGER fail_submit BEFORE UPDATE ON orders BEGIN SELECT RAISE(ABORT,'injected disk write failure'); END")
    check(alice.call(f'/orders/{oid}/submit','POST',{})[0]==503,'transaction fault returns recoverable failure')
    row=alice.call(f'/orders/{oid}')[1];check(row['status']=='Draft' and row['total']=='0.00000000','failed transaction rolls back total/status')
    with sqlite3.connect(a.db) as db:db.execute('DROP TRIGGER fail_submit')
    check(alice.call(f'/orders/{oid}/submit','POST',{})[0]==200,'retry after storage recovery')
    a.stop();a.start();check(alice.call(f'/orders/{oid}')[1]['total']=='37.03703670','submitted total persists exactly')
    with sqlite3.connect(a.db) as db:
        try:db.execute("UPDATE orders SET quantity=0 WHERE id=?",(oid,));raise AssertionError('constraint absent')
        except sqlite3.IntegrityError:check(True,'database positive quantity constraint')

def independence(a):
    # Server's own socket.connect/connect_ex are disabled; browser/API still use inbound HTTP.
    alice=a.client('alice');manager=a.client('manager');o=create(alice,'ISOLATED',4,'0.1');oid=o['id']
    check(alice.call(f'/orders/{oid}/submit','POST',{})[1]['total']=='0.40000000','submit without outbound network')
    check(manager.call(f'/orders/{oid}/review','POST',{'approve':True})[1]['status']=='Approved','review without source runtime')
    check('Mendix' not in (ROOT/'package.json').read_text(),'frontend dependencies contain no Mendix runtime')

def build():
    subprocess.run(['npm','run','build'],cwd=ROOT,check=True)
    check((ROOT/'dist/index.html').is_file(),'production HTML')
    check(bool(list((ROOT/'dist/assets').glob('*.js'))),'compiled React JS')
    check(bool(list((ROOT/'dist/assets').glob('*.css'))),'compiled CSS')
    compile((ROOT/'server.py').read_text(),'server.py','exec');check(True,'Python compile')

if __name__=='__main__':
    category=sys.argv[1];report=ROOT/sys.argv[2];report.parent.mkdir(parents=True,exist_ok=True);(ROOT/'coverage').mkdir(exist_ok=True);failure=0;a=None
    try:
        if category=='build':build()
        else:
            a=App(category);a.start(deny=category=='independence');globals()[category](a)
    except BaseException:
        failure=1
        import traceback;traceback.print_exc()
    finally:
        if a:a.stop()
        result={'schema':1,'assertions':COUNT,'failures':failure,'skipped':0};report.write_text(json.dumps(result));print(json.dumps(result))
    sys.exit(failure)
