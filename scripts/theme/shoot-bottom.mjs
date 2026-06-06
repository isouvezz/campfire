import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const typed=process.argv[2]==='typing'; mkdirSync('/tmp/bot',{recursive:true});
const b=await chromium.launch({channel:'chrome',headless:true});
const p=await (await b.newContext({viewport:{width:760,height:820},deviceScaleFactor:2})).newPage();
await p.goto('http://localhost:3217/login',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(600);
if(p.url().includes('/login')){await p.fill('input[type=email]','instructor@likelion.org');await p.fill('input[type=password]','password123');await p.click('button[type=submit]');await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:20000}).catch(()=>{});await p.waitForTimeout(1200);}
await p.evaluate(()=>localStorage.setItem('theme','light'));
await p.goto('http://localhost:3217/c/cls-frontend-7/chat/ch-general',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(5000);
await p.evaluate(()=>{ const sc=document.querySelector('[id^="msg-"]')?.closest('div[class*="overflow-y"]'); if(sc) sc.scrollTop=sc.scrollHeight; });
await p.waitForTimeout(500);
await p.screenshot({path:`/tmp/bot/${typed?'typing':'plain'}.png`, clip:{x:0,y:560,width:760,height:260}});
console.log('shot', typed?'typing':'plain');
await b.close();
