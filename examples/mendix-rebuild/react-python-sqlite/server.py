"""Local Orders rebuild. No Mendix dependency; run --seed-demo for local accounts."""
import argparse
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import time
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP, localcontext
from http import HTTPStatus
from http.cookies import SimpleCookie
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit, parse_qs

SCALE = Decimal('0.00000001')
DEMO_PASSWORD = 'Orders-local-2026!'

class Failure(Exception):
    def __init__(self, status, message):
        self.status, self.message = status, message

def password_hash(password, salt):
    return hashlib.scrypt(password.encode(), salt=salt, n=16384, r=8, p=1).hex()

def db_connect(path):
    db = sqlite3.connect(path, timeout=10, isolation_level=None)
    db.row_factory = sqlite3.Row
    db.execute('PRAGMA foreign_keys=ON')
    db.execute('PRAGMA busy_timeout=10000')
    return db

def initialize(path, seed=False):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    with db_connect(path) as db:
        db.executescript('''
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS users(username TEXT PRIMARY KEY, tenant TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('employee','manager')), salt TEXT NOT NULL, digest TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS sessions(digest TEXT PRIMARY KEY, username TEXT NOT NULL REFERENCES users(username), expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY, number TEXT NOT NULL CHECK(length(number)<=80), owner TEXT NOT NULL REFERENCES users(username), tenant TEXT NOT NULL, quantity INTEGER NOT NULL CHECK(typeof(quantity)='integer' AND quantity>0), price TEXT NOT NULL, total TEXT NOT NULL DEFAULT '0.00000000', status TEXT NOT NULL DEFAULT 'Draft' CHECK(status IN ('Draft','Submitted','Approved','Rejected')));
        CREATE INDEX IF NOT EXISTS order_scope ON orders(tenant,owner,id);
        ''')
        if seed:
            for username, tenant, role in [('alice','north','employee'),('bob','north','employee'),('manager','north','manager'),('eve','south','employee'),('south-manager','south','manager')]:
                salt = secrets.token_bytes(16)
                db.execute('INSERT OR IGNORE INTO users VALUES(?,?,?,?,?)',(username,tenant,role,salt.hex(),password_hash(DEMO_PASSWORD,salt)))

def decimal_value(raw):
    if not isinstance(raw, (str,int)) or isinstance(raw,bool) or len(str(raw))>100:
        raise Failure(422,'Price must be a nonnegative decimal string.')
    try:
        with localcontext() as ctx:
            ctx.prec=100
            d=Decimal(raw)
            if not d.is_finite() or d<0 or d>=Decimal('1e28'):
                raise Failure(422,'Price must be finite, nonnegative and below 1e28.')
            return format(d.quantize(SCALE,rounding=ROUND_HALF_UP),'f')
    except (InvalidOperation, ValueError):
        raise Failure(422,'Price must be a nonnegative decimal string.')

def order_values(data):
    if set(data)-{'number','quantity','price'}:
        raise Failure(422,'Only number, quantity and price are editable.')
    number, quantity = data.get('number',''),data.get('quantity')
    if not isinstance(number,str) or len(number)>80:
        raise Failure(422,'Order number must have at most 80 characters.')
    if isinstance(quantity,str) and re.fullmatch(r'[0-9]{1,19}',quantity):
        quantity=int(quantity)
    if type(quantity) is not int or not 0<quantity<=9223372036854775807:
        raise Failure(422,'Quantity must be a positive integer.')
    return number,quantity,decimal_value(data.get('price'))

def total_value(quantity, price):
    with localcontext() as ctx:
        ctx.prec=100
        return format((Decimal(quantity)*Decimal(price)).quantize(SCALE,rounding=ROUND_HALF_UP),'f')

def public_order(row):
    result=dict(row)
    # JSON numbers cannot preserve every Mendix/SQLite 64-bit quantity in JS.
    result['quantity']=str(result['quantity'])
    return result

class Handler(SimpleHTTPRequestHandler):
    def __init__(self,*args,**kwargs):
        super().__init__(*args,directory=str(Path(__file__).parent/'dist'),**kwargs)

    def log_message(self,format,*args):
        # Request paths and status only; never body/cookies/passwords.
        super().log_message(format,*args)

    def reply(self,status,data,cookie=None):
        raw=json.dumps(data).encode()
        self.send_response(status)
        self.send_header('Content-Type','application/json')
        self.send_header('Content-Length',str(len(raw)))
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        if cookie: self.send_header('Set-Cookie',cookie)
        self.end_headers();self.wfile.write(raw)

    def body(self):
        try: size=int(self.headers.get('Content-Length','0'))
        except ValueError: raise Failure(400,'Invalid body length.')
        if size<0 or size>16384: raise Failure(413,'Request is too large.')
        try:
            data=json.loads(self.rfile.read(size) or b'{}')
            if not isinstance(data,dict): raise ValueError()
            return data
        except (ValueError,UnicodeError): raise Failure(400,'A JSON object is required.')

    def actor(self,db):
        cookie=SimpleCookie()
        try: cookie.load(self.headers.get('Cookie',''))
        except Exception: raise Failure(401,'Sign in to continue.')
        token=cookie.get('orders_session')
        if not token: raise Failure(401,'Sign in to continue.')
        user=db.execute('SELECT u.username,u.tenant,u.role FROM sessions s JOIN users u USING(username) WHERE s.digest=? AND s.expires>?',(hashlib.sha256(token.value.encode()).hexdigest(),int(time.time()))).fetchone()
        if not user: raise Failure(401,'Your session expired. Sign in again.')
        return user

    def visible(self,db,actor,oid):
        row=db.execute('SELECT * FROM orders WHERE id=? AND tenant=? AND (owner=? OR ?=\'manager\')',(oid,actor['tenant'],actor['username'],actor['role'])).fetchone()
        if not row: raise Failure(404,'Order not found.')
        return row

    def origin_check(self):
        origin=self.headers.get('Origin')
        if origin and origin!=f'http://{self.headers.get("Host")}': raise Failure(403,'Cross-origin request denied.')
        if self.headers.get('Sec-Fetch-Site')=='cross-site': raise Failure(403,'Cross-site request denied.')

    def route(self,method):
        path=urlsplit(self.path).path
        try:
            if method!='GET':self.origin_check()
            with db_connect(self.server.db_path) as db:
                if path=='/api/login' and method=='POST':
                    data=self.body();username=data.get('username');password=data.get('password')
                    if not isinstance(username,str) or not isinstance(password,str) or len(password)>1024: raise Failure(400,'Username and password are required.')
                    user=db.execute('SELECT * FROM users WHERE username=?',(username,)).fetchone()
                    if not user or not hmac.compare_digest(user['digest'],password_hash(password,bytes.fromhex(user['salt']))): raise Failure(401,'Username or password is incorrect.')
                    token=secrets.token_urlsafe(32)
                    db.execute('INSERT INTO sessions VALUES(?,?,?)',(hashlib.sha256(token.encode()).hexdigest(),username,int(time.time())+28800))
                    return self.reply(200,{k:user[k] for k in ['username','tenant','role']},f'orders_session={token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800')
                actor=self.actor(db)
                if path=='/api/session' and method=='GET':return self.reply(200,dict(actor))
                if path=='/api/logout' and method=='POST':
                    cookie=SimpleCookie(self.headers.get('Cookie',''));token=cookie['orders_session'].value
                    db.execute('DELETE FROM sessions WHERE digest=?',(hashlib.sha256(token.encode()).hexdigest(),))
                    return self.reply(200,{'ok':True},'orders_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0')
                if path=='/api/orders' and method=='GET':
                    qs=parse_qs(urlsplit(self.path).query)
                    try:limit=int(qs.get('limit',['25'])[0]);offset=int(qs.get('offset',['0'])[0])
                    except ValueError:raise Failure(400,'Invalid pagination.')
                    if not 1<=limit<=100 or offset<0:raise Failure(400,'Invalid pagination.')
                    scope=(actor['tenant'],actor['username'],actor['role'])
                    total=db.execute("SELECT count(*) FROM orders WHERE tenant=? AND (owner=? OR ?='manager')",scope).fetchone()[0]
                    rows=db.execute("SELECT * FROM orders WHERE tenant=? AND (owner=? OR ?='manager') ORDER BY id DESC LIMIT ? OFFSET ?",scope+(limit,offset)).fetchall()
                    return self.reply(200,{'items':[public_order(x) for x in rows],'total':total})
                if path=='/api/orders' and method=='POST':
                    if actor['role']!='employee':raise Failure(403,'Only employees create draft orders.')
                    number,quantity,price=order_values(self.body())
                    result=db.execute('INSERT INTO orders(number,owner,tenant,quantity,price) VALUES(?,?,?,?,?)',(number,actor['username'],actor['tenant'],quantity,price))
                    return self.reply(201,public_order(self.visible(db,actor,result.lastrowid)))
                parts=path.strip('/').split('/')
                if len(parts) not in (3,4) or parts[:2]!=['api','orders'] or not parts[2].isdigit():raise Failure(404,'Endpoint not found.')
                oid=int(parts[2]); action=parts[3] if len(parts)==4 else ''
                if method=='GET' and not action:return self.reply(200,public_order(self.visible(db,actor,oid)))
                data=self.body()
                # One transaction covers permission/state check, validation and mutation.
                db.execute('BEGIN IMMEDIATE')
                try:
                    row=self.visible(db,actor,oid)
                    if method=='PATCH' and not action:
                        if actor['role']!='employee' or row['owner']!=actor['username']:raise Failure(403,'Only the owner can edit a draft.')
                        if row['status']!='Draft':raise Failure(409,'Only Draft orders can be edited.')
                        number,quantity,price=order_values(data)
                        db.execute('UPDATE orders SET number=?,quantity=?,price=? WHERE id=?',(number,quantity,price,oid))
                    elif method=='POST' and action=='submit':
                        if actor['role']!='employee':raise Failure(403,'Only employees submit orders.')
                        if set(data):raise Failure(422,'Submission has no editable fields.')
                        if row['owner']!=actor['username']:raise Failure(403,'Only the owner can submit.')
                        if row['status']!='Draft':raise Failure(409,'Only Draft orders can be submitted.')
                        # The source before-commit rule is checked on every transition.
                        order_values({k:row[k] for k in ['number','quantity','price']})
                        db.execute("UPDATE orders SET total=?,status='Submitted' WHERE id=?",(total_value(row['quantity'],row['price']),oid))
                    elif method=='POST' and action=='review':
                        if actor['role']!='manager':raise Failure(403,'Only managers review orders.')
                        if set(data)!={'approve'} or type(data['approve']) is not bool:raise Failure(422,'Choose approve or reject.')
                        if row['status']!='Submitted':raise Failure(409,'Only Submitted orders can be reviewed.')
                        order_values({k:row[k] for k in ['number','quantity','price']})
                        db.execute('UPDATE orders SET status=? WHERE id=?',('Approved' if data['approve'] else 'Rejected',oid))
                    else:raise Failure(404,'Endpoint not found.')
                    result=public_order(self.visible(db,actor,oid));db.commit()
                except BaseException:
                    db.rollback();raise
                return self.reply(200,result)
        except Failure as error:self.reply(error.status,{'error':error.message})
        except sqlite3.Error:self.reply(503,{'error':'Database is busy or unavailable. Retry your request.'})

    def do_GET(self):
        if self.path.startswith('/api/'):return self.route('GET')
        return super().do_GET()
    def do_POST(self):return self.route('POST')
    def do_PATCH(self):return self.route('PATCH')

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--port',type=int,default=8766);parser.add_argument('--db',default='coverage/runtime/orders.sqlite');parser.add_argument('--seed-demo',action='store_true');parser.add_argument('--deny-outbound',action='store_true');args=parser.parse_args()
    initialize(args.db,args.seed_demo)
    if args.deny_outbound:
        import socket
        def denied(*a,**k):raise RuntimeError('Outbound network disabled for independence test')
        socket.socket.connect=denied;socket.socket.connect_ex=denied
    server=ThreadingHTTPServer(('127.0.0.1',args.port),Handler);server.db_path=args.db
    print(f'Orders listening on http://127.0.0.1:{server.server_port}',flush=True)
    try:server.serve_forever()
    except KeyboardInterrupt:pass
    finally:server.server_close()
