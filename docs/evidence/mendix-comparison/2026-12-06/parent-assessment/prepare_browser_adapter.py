from pathlib import Path
s=Path('/private/tmp/aak-complex-migration-20261206/evaluator/runners/browser_holdout.mjs').read_text()
s=s.replace("'/private/tmp/aak-complex-video-target-20261206/node_modules/playwright/index.mjs'","'/private/tmp/aak-mendix-no-kit-control-20261206/frontend/node_modules/playwright/index.mjs'")
s=s.replace('chromium.launch({headless:true})',"chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})")
a=s.index('const api=');b=s.index('const dialog=',a)
s=s[:a]+'''const transportPath=path=>{const u=new URL('http://local'+path);const q=new URLSearchParams(),filters={};for(const[k,v]of u.searchParams){if(k==='search')q.set('q',v);else if(['limit','offset','sort','descending','q','filters'].includes(k))q.set(k,v);else filters[k]=v;}if(Object.keys(filters).length)q.set('filters',JSON.stringify(filters));return u.pathname+(q.size?'?'+q:'');};
const normalize=value=>Array.isArray(value)?value.map(normalize):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([k,v])=>[k,['rental_fee','late_fee','total_amount_due','discount'].includes(k)&&v!==null?Number(v).toFixed(8):normalize(v)])):value;
const api=async(method,path,data)=>{const r=await context.request.fetch(url+'/api'+transportPath(path),{method,data});assert(r.ok(),`${method} ${path} ${r.status()} ${await r.text()}`);return normalize(await r.json());};
const nav=async name=>{await page.getByRole('navigation').getByRole('link',{name:new RegExp(name+'$')}).click();await page.getByRole('heading',{name,exact:true}).waitFor();};
'''+s[b:]
# Equivalent button/field labels, input types and date presentation from this candidate's documented UI.
for kind in ['member','movie','rental','fee']:
 s=s.replace("{name:'New "+kind+"',exact:true}","{name:/New "+kind+"$/i}")
s=s.replace("{name:'New phone number',exact:true}","{name:/New phone number$/i}")
s=s.replace("{name:'Add Inventory',exact:true}","{name:/Add Inventory$/}")
s=s.replace("getByLabel(/^Member rating/)","getByLabel('Rating',{exact:true})")
s=s.replace("fill('2024-05-01')","fill('2024-05-01T00:00')").replace("fill('2026-12-06')","fill('2026-12-06T00:00')").replace("fill('2026-12-20')","fill('2026-12-20T00:00')")
s=s.replace(".includes('2024-05-01')",".includes('5/1/2024')").replace(".includes('2026-12-20')",".includes('12/20/2026')")
s=s.replace("await page.getByRole('status').waitFor();","await page.getByText(/Configuration saved/).waitFor();")
Path('/private/tmp/aak-no-kit-parent-assessment/runners/browser_holdout_control.mjs').write_text(s)
