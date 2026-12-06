import json,bson,sqlite3,hashlib,pathlib
root=pathlib.Path('/private/tmp/aak-video-live-pilot-20261206-g819cmqp/source')
mpr=root/'Lackluster_Video_Ch12.mpr'
c=sqlite3.connect('file:'+str(mpr)+'?mode=ro',uri=True)
units=[bson.decode(r[0]) for r in c.execute('select Contents from Unit')]
def walk(x):
 if isinstance(x,dict):
  yield x
  for v in x.values():yield from walk(v)
 elif isinstance(x,list):
  for v in x:yield from walk(v)
nodes=[]
for u in units:
 if u.get('$Type') in ['Forms$Page','Microflows$Microflow','Microflows$Rule']:
  refs=set();summaries=[]
  for x in walk(u):
   for k,v in x.items():
    if k in ['Microflow','JavaAction','Form','Entity','Association','Attribute'] and isinstance(v,str) and v:refs.add(v)
   if x.get('$Type') in ['Forms$ComparisonSearchField','Forms$TextBox','Forms$DatePicker','Forms$ReferenceSelector']:
    summaries.append({k:v for k,v in x.items() if k in ['Name','Operator','AttributeRef','FormattingInfo','Validation','OnChangeAction']})
  nodes.append({'name':u.get('Name'),'type':u.get('$Type'),'references':sorted(refs),'widgets':summaries})
pathlib.Path('evidence/reference-inventory.json').write_text(json.dumps(nodes,indent=2,default=lambda x:x.hex() if isinstance(x,bytes) else str(x)))
all_strings=json.dumps(units,default=str)
print('Legacy model references:',{n:n in all_strings for n in ['AbandonedMemberCleaner','UnusedInvoiceCalculator','obsoleteDashboard','old-schema.sql','obsolete-config.example.json']})
print('MPR SHA256:',hashlib.sha256(mpr.read_bytes()).hexdigest())
