import {chromium} from 'playwright';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
const root=process.cwd(), out=process.argv[2]||'coverage/browser.json';
fs.mkdirSync('coverage',{recursive:true});const dir=fs.mkdtempSync(path.join(root,'coverage/browser-'));
let count=0,failures=0,browser,server;
function check(value,message){count++;if(!value)throw new Error(message)}
async function shown(locator,message){await locator.waitFor({state:'visible'});check(true,message)}
async function port(){return new Promise(resolve=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p))})})}
try {
 const p=await port(), url=`http://127.0.0.1:${p}`;
 const log=fs.openSync(path.join(dir,'server.log'),'w');
 server=spawn('python3',['server.py','--port',String(p),'--db',path.join(dir,'orders.sqlite'),'--seed-demo','--deny-outbound'],{stdio:['ignore',log,log]});
 for(let i=0;i<100;i++){try{if((await fetch(url)).ok)break}catch{}await new Promise(r=>setTimeout(r,50))}
 browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
 const context=await browser.newContext({viewport:{width:1280,height:900}}),page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 async function login(name){await page.getByLabel('Username',{exact:true}).fill(name);await page.getByLabel('Password',{exact:true}).fill('Orders-local-2026!');await page.getByRole('button',{name:'Sign in',exact:true}).click();await shown(page.getByRole('heading',{name:name==='manager'?'Review orders':'Your orders',exact:true}),'signed in '+name)}
 async function logout(){await page.getByRole('button',{name:'Sign out'}).click();await shown(page.getByRole('button',{name:'Sign in',exact:true}),'logout UI')}
 async function draft(number,price='12.34567890',quantity='3'){await page.getByLabel('Order number',{exact:true}).fill(number);await page.getByLabel('Quantity',{exact:true}).fill(quantity);await page.getByLabel('Unit price',{exact:true}).fill(price);await page.getByRole('button',{name:'Save draft',exact:true}).click()}
 await page.goto(url);await shown(page.getByRole('heading',{name:'Orders',exact:true}),'entry renders');
 await page.getByLabel('Username',{exact:true}).fill('alice');await page.getByLabel('Password',{exact:true}).fill('bad');await page.getByRole('button',{name:'Sign in',exact:true}).click();await shown(page.getByRole('alert'),'bad login actionable');
 await login('alice');await shown(page.getByText('No orders yet.',{exact:false}),'empty state');
 await draft('UI-INVALID','100000000000000000000000000000');await shown(page.getByRole('alert'),'server validation shown');check(await page.getByLabel('Order number',{exact:true}).inputValue()==='UI-INVALID','validation retains input');
 await page.getByLabel('Order number',{exact:true}).fill('UI-APPROVE');await page.getByLabel('Unit price',{exact:true}).fill('12.34567890');await page.getByRole('button',{name:'Save draft',exact:true}).click();
 let row=page.getByRole('row').filter({hasText:'UI-APPROVE'});await shown(row,'created draft');check((await row.innerText()).includes('0.00000000'),'draft zero total');
 await row.getByRole('button',{name:'Submit',exact:true}).click();await shown(row.getByText('Submitted',{exact:true}),'submitted status');check((await row.innerText()).includes('37.03703670'),'source total exact UI');
 // Simulate transport failure, keep all entered data, then retry.
 await page.route('**/api/orders',route=>route.abort());await draft('UI-REJECT','0.1','4');await shown(page.getByRole('alert'),'network failure shown');check(await page.getByLabel('Order number',{exact:true}).inputValue()==='UI-REJECT','network failure retains input');
 await page.unroute('**/api/orders');await page.getByRole('button',{name:'Save draft',exact:true}).click();row=page.getByRole('row').filter({hasText:'UI-REJECT'});await shown(row,'retry creates once');await row.getByRole('button',{name:'Submit',exact:true}).click();await shown(row.getByText('Submitted',{exact:true}),'second submit');
 await draft('UI-LARGE','0.00000001','9007199254740993');row=page.getByRole('row').filter({hasText:'UI-LARGE'});await shown(row,'large draft');check((await row.innerText()).includes('9007199254740993'),'UI preserves 64-bit quantity');await row.getByRole('button',{name:'Submit',exact:true}).click();await shown(row.getByText('Submitted',{exact:true}),'large submit');check((await row.innerText()).includes('90071992.54740993'),'large total exact UI');
 await page.screenshot({path:path.join(dir,'employee-desktop.png'),fullPage:true});
 await logout();await login('manager');row=page.getByRole('row').filter({hasText:'UI-APPROVE'});await row.getByRole('button',{name:'Approve',exact:true}).click();await shown(row.getByText('Approved',{exact:true}),'manager approves');row=page.getByRole('row').filter({hasText:'UI-REJECT'});await row.getByRole('button',{name:'Reject',exact:true}).click();await shown(row.getByText('Rejected',{exact:true}),'manager rejects');
 check(await page.getByRole('button',{name:'Save draft',exact:true}).count()===0,'manager has no intake');await page.screenshot({path:path.join(dir,'manager-desktop.png'),fullPage:true});
 await page.setViewportSize({width:390,height:844});await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));check(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'no mobile page overflow');await page.screenshot({path:path.join(dir,'manager-mobile.png'),fullPage:true});
 await logout();await login('eve');await shown(page.getByText('No orders yet.',{exact:false}),'other tenant sees no orders');check(await page.getByRole('row').count()===1,'no cross tenant rows');
 check(errors.length===0,'no browser runtime errors: '+errors.join(';'));
 fs.writeFileSync(path.join(dir,'details.json'),JSON.stringify({browser:await browser.version(),viewport:{desktop:'1280x900',mobile:'390x844'},errors,evidenceClass:'source-derived target behavior; source UI parity unobserved'},null,2));
 console.log('Browser evidence: '+dir);
} catch(e){failures=1;console.error(e.stack)} finally {
 if(browser)await browser.close();if(server){server.kill('SIGTERM');await new Promise(resolve=>server.once('exit',resolve))}
 fs.mkdirSync(path.dirname(out),{recursive:true});const result={schema:1,assertions:count,failures,skipped:0};fs.writeFileSync(out,JSON.stringify(result));console.log(JSON.stringify(result));
}
process.exitCode=failures;
