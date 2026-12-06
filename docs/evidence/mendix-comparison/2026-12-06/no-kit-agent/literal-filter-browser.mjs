import {chromium} from '/private/tmp/aak-mendix-no-kit-control-20261206/frontend/node_modules/@playwright/test/index.mjs';
import fs from 'node:fs';
const evidence='/private/tmp/aak-mendix-no-kit-control-evidence-20261206';const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});const page=await browser.newPage();const checks=[],errors=[];page.on('pageerror',e=>errors.push(String(e)));
try{
await page.goto('http://127.0.0.1:3370/movies');await page.getByRole('heading',{name:'Movies',exact:true}).waitFor();
for(const [char,replacement] of [['%','X'],['_','X'],['\\',''],['!','']]){
 const positive='Literal100'+char+' source probe',negative='Literal100'+replacement+' source probe';
 for(const title of [positive,negative]){const r=await page.request.post('http://127.0.0.1:3370/api/movies',{data:{title}});if(!r.ok())throw Error(await r.text())}
 for(const mode of ['global','field']){
  await page.getByLabel('Search movies',{exact:true}).fill(mode==='global'?positive.toLowerCase():'');
  await page.getByLabel('Filter field',{exact:true}).selectOption(mode==='field'?'title':'');
  if(mode==='field')await page.getByLabel('Filter value',{exact:true}).fill(positive.toLowerCase());
  await Promise.all([page.waitForResponse(r=>r.url().includes('/api/movies?')&&r.status()===200),page.getByRole('button',{name:'Search',exact:true}).click()]);
  await page.getByRole('cell',{name:positive,exact:true}).waitFor();
  if(await page.getByRole('cell',{name:negative,exact:true}).count())throw Error(mode+' matched negative '+JSON.stringify(char));
  checks.push({mode,literal:char,status:'PASSED'});
 }
}
if(errors.length)throw Error(errors.join('\n'));
}finally{fs.writeFileSync(evidence+'/literal-filter-browser-checks.json',JSON.stringify({time:new Date().toISOString(),checks,errors},null,2));await browser.close()}
