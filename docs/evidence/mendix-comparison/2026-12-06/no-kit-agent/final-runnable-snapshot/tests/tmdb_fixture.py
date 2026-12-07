"""Local HTTP substitute used only for integration tests, never a production fallback."""
import json
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs,urlsplit

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        query=parse_qs(urlsplit(self.path).query);q=query.get('query',[''])[0]
        if urlsplit(self.path).path!='/3/search/movie' or query.get('api_key')!=['fixture-key']:
            self.send_response(401);self.end_headers();return
        if q=='connection-error':
            self.send_response(503);self.end_headers();return
        if q=='malformed':
            body=b'{broken'
        elif q=='invalid-batch':
            body=json.dumps({'total_results':2,'results':[{'title':'Valid before invalid','overview':'valid','vote_average':1},{'title':'Invalid long description','overview':'x'*1001,'vote_average':1}]}).encode()
        elif q=='no-results':
            body=json.dumps({'page':1,'total_results':0,'total_pages':0,'results':[]}).encode()
        else:
            body=json.dumps({'page':1,'total_results':3,'total_pages':1,'results':[
                {'id':101,'title':q+' One','overview':'Fixture overview one','vote_average':7.25,'release_date':'2001-02-03'},
                {'id':102,'title':q+' Two','overview':'Fixture overview two','vote_average':8.5,'release_date':'2002-03-04'},
                {'id':103,'title':q+' One','overview':'Duplicate title','vote_average':1,'release_date':'2003-04-05'}]}).encode()
        self.send_response(200);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)

if __name__=='__main__':
    HTTPServer(('127.0.0.1',8871),Handler).serve_forever()
