import { chromium } from 'playwright';
const b=await chromium.launch({channel:'chrome',headless:true});
const p=await (await b.newContext({viewport:{width:760,height:820}})).newPage();
await p.goto('http://localhost:3217/login',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(600);
if(p.url().includes('/login')){await p.fill('input[type=email]','instructor@likelion.org');await p.fill('input[type=password]','password123');await p.click('button[type=submit]');await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:20000}).catch(()=>{});await p.waitForTimeout(1200);}
await p.goto('http://localhost:3217/c/cls-frontend-7/chat/ch-general',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(5000);
const before = await p.evaluate(()=>document.querySelectorAll('button[aria-label*="명,"]').length);
const ids = await p.evaluate(()=>[...document.querySelectorAll('[id^="msg-"]')].slice(-4).map(e=>e.id));
await p.evaluate((ids)=>{ ids.forEach(idEl=>{ const id=idEl.replace('msg-',''); ['👍','🔥'].forEach(emoji=>window.dispatchEvent(new CustomEvent('reaction-toggle-request',{detail:{messageId:id,emoji}}))); }); }, ids);
await p.waitForTimeout(900);
const after = await p.evaluate(()=>{ const ps=[...document.querySelectorAll('button[aria-label*="명,"]')]; return { n:ps.length, sample: ps.slice(0,3).map(b=>({al:b.getAttribute('aria-label'), vis: b.getBoundingClientRect().top})) }; });
console.log('lastIds', ids);
console.log('pills before', before, 'after', JSON.stringify(after));
await b.close();
