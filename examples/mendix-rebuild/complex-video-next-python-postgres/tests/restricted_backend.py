"""Test-only network restriction: outbound Python sockets may reach only stub."""
import os,socket,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from urllib.parse import urlsplit
endpoint=urlsplit(os.environ['MOVIEDB_ENDPOINT']);allowed=(endpoint.hostname,endpoint.port)
original=socket.socket.connect

def restricted(self,address):
 if isinstance(address,tuple) and address[:2]!=allowed:
  raise OSError('independence test denied outbound destination')
 return original(self,address)
socket.socket.connect=restricted
# Prove the guard actually rejects the source's ordinary loopback HTTP port.
try:
 socket.create_connection(('127.0.0.1',8081),timeout=.1)
 raise AssertionError('Source connection was not denied')
except OSError:print('SOURCE_HTTP_DENIED; only labeled local MovieDB contract stub allowed',flush=True)
import uvicorn
uvicorn.run('backend.app:app',host='127.0.0.1',port=int(sys.argv[1]),log_level='warning')
