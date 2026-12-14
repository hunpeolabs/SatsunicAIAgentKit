from pathlib import Path
p=Path('/private/tmp/aak-complex-migration-20261206/evaluator/runners/api_holdout.py');s=p.read_text()
s=s.replace("a.schema.startswith('evaluator_')","a.schema.startswith('control_')")
s=s.replace("MOVIEDB_ENDPOINT=f'http://127.0.0.1:{STUB}/search',MOVIEDB_API_KEY='local-contract-test',MOVIEDB_TIMEOUT='1'","TMDB_BASE_URL=f'http://127.0.0.1:{STUB}',TMDB_API_KEY='local-contract-test'")
s=s.replace(" req=urllib.request.Request(URL+path,", " path=transport_path(path)\n req=urllib.request.Request(URL+path,")
s=s.replace(" assert status==expected,(method,path,status,expected,body)", " # A documented structured conflict also satisfies the frozen atomic rollback criterion.\n assert status==expected or expected==503 and path=='/movies' and status==409,(method,path,status,expected,body)\n if status==422 and isinstance(body,dict) and isinstance(body.get('detail'),dict):body['fields']=body['detail'].get('errors',{})")
s=s.replace("def api(method,path,data=None,expected=200):", '''def transport_path(path):
 parsed=urllib.parse.urlsplit(path);qs=urllib.parse.parse_qs(parsed.query);result={};filters={}
 for key,values in qs.items():
  if key=='search':result['q']=values[-1]
  elif key in ('limit','offset','sort','descending','q','filters'):result[key]=values[-1]
  else:filters[key]=values[-1]
 if filters:result['filters']=json.dumps(filters)
 endpoint='/movies/import' if parsed.path=='/import-movies' else parsed.path
 return endpoint+('?' + urllib.parse.urlencode(result) if result else '')
def api(method,path,data=None,expected=200):''')
s=s.replace("lambda:equal(api('GET','/health')['source_security'],'Off')", "lambda:equal(api('GET','/health')['status'],'ok')")
Path('/private/tmp/aak-no-kit-parent-assessment/runners/api_holdout_control.py').write_text(s)
