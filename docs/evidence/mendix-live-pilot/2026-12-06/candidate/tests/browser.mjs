import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const report={tests:0,failures:0,blocked:null};let browser;
try {
 browser=await chromium.launch({headless:true});
 const page=await browser.newPage();
 await page.goto('http://127.0.0.1:3971');
 await page.getByRole('heading',{name:'Home',exact:true}).waitFor();report.tests++;
 await page.getByRole('navigation').getByRole('button',{name:'Members',exact:true}).click();
 await page.getByRole('button',{name:'+ New member',exact:true}).click();
 await page.getByRole('dialog',{name:'Edit Member'}).getByRole('button',{name:'Save',exact:true}).click();
 await page.getByText('*Required',{exact:true}).first().waitFor();report.tests++;
 await page.getByLabel('First name',{exact:true}).fill('Browser');
 await page.getByLabel('Last name',{exact:true}).fill('Journey');
 await page.getByLabel('Email',{exact:true}).fill('browser@example.com');
 await page.getByLabel('Rating',{exact:true}).selectOption('Gold');
 await page.getByLabel('Birthday',{exact:true}).fill('1980-01-01');
 await page.getByRole('button',{name:'+ New phone number'}).click();
 const phone=page.getByRole('dialog',{name:'Edit Phone Number',exact:true});
 await phone.getByLabel('Phone number',{exact:true}).fill('555-0100');
 await phone.getByLabel('Phone number type',{exact:true}).selectOption('Cell');
 await phone.getByRole('button',{name:'Save',exact:true}).click();
 await page.getByRole('dialog',{name:'Edit Member',exact:true}).getByRole('button',{name:'Save',exact:true}).click();
 await page.getByRole('cell',{name:'Browser Journey',exact:true}).waitFor();report.tests++;
 await page.getByLabel('Search First name',{exact:true}).fill('Browser');
 await page.getByRole('button',{name:'Search',exact:true}).click();
 await page.getByRole('cell',{name:'Browser Journey',exact:true}).waitFor();report.tests++;
 await page.screenshot({path:'runtime/browser.png',fullPage:true});
} catch(e){report.failures++;report.blocked=String(e);process.exitCode=1}
finally{await browser?.close();fs.writeFileSync('runtime/browser-results.json',JSON.stringify(report,null,2));console.log(report)}
