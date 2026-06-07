import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const theme=process.argv[2]||'light'; mkdirSync(`/tmp/prod-prof-${theme}`,{recursive:true});
const BASE='https://campfire.likelion.net';
const b=await chromium.launch({channel:'chrome',headless:true});
const p=await (await b.newContext({viewport:{width:1100,height:880},ignoreHTTPSErrors:true,deviceScaleFactor:2})).newPage();
await p.goto(BASE+'/login',{waitUntil:'domcontentloaded',timeout:25000}); await p.waitForTimeout(1000);
if(p.url().includes('/login')){await p.fill('input[type=email]','instructor@likelion.org');await p.fill('input[type=password]','password123');await p.click('button[type=submit]');await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:25000}).catch(()=>{});await p.waitForTimeout(2000);}
await p.evaluate((t)=>localStorage.setItem('theme',t),theme);
await p.goto(BASE+'/c/cls-frontend-7/chat/ch-general',{waitUntil:'domcontentloaded'}).catch(()=>{}); await p.waitForTimeout(3500);
await p.click('text=온라인',{timeout:5000}).catch(()=>{}); await p.waitForTimeout(600);
for(const t of ['프로필 설정','내 프로필','설정','프로필']){ const el=await p.$(`text=${t}`); if(el){await el.click().catch(()=>{});break;} }
await p.waitForTimeout(1200);
await p.screenshot({path:`/tmp/prod-prof-${theme}/modal.png`});
console.log(theme,'shot', p.url());
await b.close();
