import sqlite3,bson,json,pathlib,hashlib
src=pathlib.Path('/private/tmp/aak-video-live-pilot-20261206-g819cmqp/source')
c=sqlite3.connect('file:'+str(src/'Lackluster_Video_Ch12.mpr')+'?mode=ro',uri=True)
units=[bson.decode(r[0]) for r in c.execute('select Contents from Unit')]
def clean(x):
 if isinstance(x,bytes):return x.hex()
 if isinstance(x,dict):return {k:clean(v) for k,v in x.items() if k not in ['$ID','AdminPassword']}
 if isinstance(x,list):return [clean(v) for v in x]
 return x
out=[]
for u in units:
 t=u.get('$Type','')
 if t in ['DomainModels$DomainModel','Projects$Module','Projects$Project','Settings$ProjectSettings']:
  out.append(clean(u))
pathlib.Path('evidence/raw-domain.json').write_text(json.dumps(out,indent=2,default=str))
for u in units:
 if u.get('$Type')=='Constants$Constant' and u.get('Name')=='EmailValidation_RegEx':
  pathlib.Path('backend/email_pattern.txt').write_text(u['DefaultValue'])
print('Unit types:',sorted(set(u.get('$Type','') for u in units)))
for u in out:
 if u.get('$Type')=='DomainModels$DomainModel':
  for a in u.get('Associations',[]):
   if isinstance(a,dict):print(a.get('Name'),a.get('ParentDeleteBehavior'),a.get('ChildDeleteBehavior'))
