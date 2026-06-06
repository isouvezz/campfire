import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const theme=process.argv[2]||'light'; mkdirSync(`/tmp/cs-${theme}`,{recursive:true});
const b=await chromium.launch({channel:'chrome',headless:true});
const p=await (await b.newContext({viewport:{width:1100,height:820},deviceScaleFactor:2})).newPage();
await p.goto('http://localhost:3217/login',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(600);
if(p.url().includes('/login')){await p.fill('input[type=email]','instructor@likelion.org');await p.fill('input[type=password]','password123');await p.click('button[type=submit]');await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:20000}).catch(()=>{});await p.waitForTimeout(1200);}
await p.evaluate((t)=>localStorage.setItem('theme',t),theme);
await p.goto('http://localhost:3217/c/cls-frontend-7/chat/ch-general',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(3500);
// 클래스명 드롭다운(상단) → 클래스 설정
await p.click('text=Frontend 부트캠프 7기',{timeout:5000}).catch(()=>{});
await p.waitForTimeout(500);
for(const t of ['클래스 설정','설정','관리']){ const el=await p.$(`text=${t}`); if(el){ await el.click().catch(()=>{}); break; } }
await p.waitForTimeout(1200);
const modal = await p.$('text=일반') || await p.$('[class*="rounded-xl"]');
await p.screenshot({path:`/tmp/cs-${theme}/modal.png`});
console.log('shot',theme, p.url());
await b.close();
