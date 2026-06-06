import { chromium } from 'playwright';
const b=await chromium.launch({channel:'chrome',headless:true});
const p=await (await b.newContext({viewport:{width:1100,height:820}})).newPage();
await p.goto('http://localhost:3217/login',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(600);
if(p.url().includes('/login')){await p.fill('input[type=email]','instructor@likelion.org');await p.fill('input[type=password]','password123');await p.click('button[type=submit]');await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:20000}).catch(()=>{});await p.waitForTimeout(1200);}
// 멘션 API 직접 확인
const mres = await p.evaluate(async()=>{ try{ const r=await fetch('/api/v1/mentions?limit=30'); return {ok:r.status, data: r.ok? (await r.json()).data?.length : 'n/a'}; }catch(e){return {err:String(e)};} });
console.log('mentions API:', JSON.stringify(mres));
await p.goto('http://localhost:3217/c/cls-frontend-7/chat/ch-general',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(4000);
const dot = await p.evaluate(()=>{ const btn=[...document.querySelectorAll('button[aria-label^="내 멘션"]')][0]; if(!btn) return 'no-btn'; const dotEl=btn.querySelector('span.rounded-full'); return { label: btn.getAttribute('aria-label'), hasDot: !!dotEl, dotBg: dotEl?getComputedStyle(dotEl).backgroundColor:null }; });
console.log('@ button:', JSON.stringify(dot));
await b.close();
