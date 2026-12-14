import json,signal,sys
from probe import Service
s=Service('browser')
try:
 s.start();print(json.dumps({'base':s.base,'schema':s.schema,'evidence':str(s.dir)}),flush=True)
 for line in sys.stdin:
  if line.strip()=='stop':break
finally:s.close()
