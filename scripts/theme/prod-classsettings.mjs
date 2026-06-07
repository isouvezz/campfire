import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
mkdirSync('/tmp/prod-cs',{recursive:true});
const BASE='https://campfire.likelion.net';
const b=await chromium.launch({channel:'chrome',headless:true});
const p=await (await b.newContext({viewport:{width:1100,height:840},ignoreHTTPSErrors:true,deviceScaleFactor:2})).newPage();
await p.goto(BASE+'/login',{waitUntil:'domcontentloaded',timeout:25000}); await p.waitForTimeout(1000);
if(p.url().includes('/login')){await p.fill('input[type=email]','instructor@likelion.org');await p.fill('input[type=password]','password123');await p.click('button[type=submit]');await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:25000}).catch(()=>{});await p.waitForTimeout(2000);}
await p.evaluate(()=>localStorage.setItem('theme','light'));
await p.goto(BASE+'/c/cls-frontend-7/chat/ch-general',{waitUntil:'domcontentloaded'}).catch(()=>{}); await p.waitForTimeout(3500);
// 클래스명 드롭다운 → 메뉴
await p.click('text=Frontend 부트캠프 7기',{timeout:5000}).catch(()=>{}); await p.waitForTimeout(800);
const items = await p.evaluate(()=>[...document.querySelectorAll('[role=menuitem],button,a')].map(e=>e.textContent?.trim()).filter(t=>t&&t.length<20&&/설정|관리|클래스/.test(t)).slice(0,10));
console.log('드롭다운 항목:', JSON.stringify(items));
for(const t of ['클래스 설정','설정','클래스 관리','관리']){ const el=await p.$(`text="${t}"`); if(el){ await el.click().catch(()=>{}); break; } }
await p.waitForTimeout(1500);
// 모달 활성 탭 측정
const tab=await p.evaluate(()=>{ const act=[...document.querySelectorAll('button')].find(b=>/bg-orange-600\/15|bg-orange-500\/15/.test(b.className)||(b.className.includes('text-orange-700'))); if(!act) return 'no-active-tab'; const cs=getComputedStyle(act); return { text:act.textContent?.trim(), color:cs.color, bg:cs.backgroundColor }; });
console.log('활성 탭:', JSON.stringify(tab));
await p.screenshot({path:'/tmp/prod-cs/modal.png'});
await b.close();
