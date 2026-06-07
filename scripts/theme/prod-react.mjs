import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
mkdirSync('/tmp/prod-react',{recursive:true});
const BASE='https://campfire.likelion.net';
const b=await chromium.launch({channel:'chrome',headless:true});
const p=await (await b.newContext({viewport:{width:900,height:860},ignoreHTTPSErrors:true,deviceScaleFactor:2})).newPage();
await p.goto(BASE+'/login',{waitUntil:'domcontentloaded',timeout:25000}); await p.waitForTimeout(1000);
if(p.url().includes('/login')){await p.fill('input[type=email]','instructor@likelion.org');await p.fill('input[type=password]','password123');await p.click('button[type=submit]');await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:25000}).catch(()=>{});await p.waitForTimeout(2000);}
await p.evaluate(()=>localStorage.setItem('theme','light'));
// 여러 채널서 실제 reaction pill(aria "명,") 탐색
for(const ch of ['ch-general','ch-notice','ch-qa','ch-announce']){
  await p.goto(BASE+`/c/cls-frontend-7/chat/${ch}`,{waitUntil:'domcontentloaded'}).catch(()=>{}); await p.waitForTimeout(3000);
  const found=await p.evaluate(()=>{ const ps=[...document.querySelectorAll('button[aria-label*="명,"]')].filter(b=>{const r=b.getBoundingClientRect();return r.top>120&&r.bottom<840;}); if(!ps.length)return null; const r=ps[0].getBoundingClientRect(); return {y:r.y, n:ps.length}; });
  if(found){ await p.screenshot({path:'/tmp/prod-react/r.png', clip:{x:0,y:Math.max(0,found.y-50),width:600,height:130}}); console.log('reactions found in',ch,'count',found.n); await b.close(); process.exit(0); }
}
console.log('no real reactions found in scanned channels');
await b.close();
