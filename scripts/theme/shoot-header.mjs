import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const theme=process.argv[2]||'dark'; const W=+(process.env.W||390);
const out=`/tmp/hdr-${theme}`; mkdirSync(out,{recursive:true});
const b=await chromium.launch({channel:'chrome',headless:true});
const p=await (await b.newContext({viewport:{width:W,height:780},isMobile:W<600,deviceScaleFactor:2})).newPage();
await p.goto('http://localhost:3217/login',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(600);
if(p.url().includes('/login')){await p.fill('input[type=email]','instructor@likelion.org');await p.fill('input[type=password]','password123');await p.click('button[type=submit]');await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:20000}).catch(()=>{});await p.waitForTimeout(1200);}
await p.evaluate((t)=>localStorage.setItem('theme',t),theme);
await p.goto('http://localhost:3217/c/cls-frontend-7/chat/ch-general',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(3000);
await p.addStyleTag({content:'nextjs-portal{display:none!important}'});
await p.screenshot({path:`${out}/top.png`, clip:{x:0,y:0,width:W,height:120}});
console.log('shot',`${out}/top.png`);
await b.close();
