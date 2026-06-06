import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const theme=process.argv[2]||'light'; mkdirSync(`/tmp/react-${theme}`,{recursive:true});
const b=await chromium.launch({channel:'chrome',headless:true});
const p=await (await b.newContext({viewport:{width:760,height:820},deviceScaleFactor:2})).newPage();
await p.goto('http://localhost:3217/login',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(600);
if(p.url().includes('/login')){await p.fill('input[type=email]','instructor@likelion.org');await p.fill('input[type=password]','password123');await p.click('button[type=submit]');await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:20000}).catch(()=>{});await p.waitForTimeout(1200);}
await p.evaluate((t)=>localStorage.setItem('theme',t),theme);
await p.goto('http://localhost:3217/c/cls-frontend-7/chat/ch-general',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(5000);
const ids = await p.evaluate(()=>[...document.querySelectorAll('[id^="msg-"]')].slice(-5).map(e=>e.id));
await p.evaluate((ids)=>{ ids.forEach(idEl=>{ const id=idEl.replace('msg-',''); ['👍','🔥','🎉'].forEach(emoji=>window.dispatchEvent(new CustomEvent('reaction-toggle-request',{detail:{messageId:id,emoji}}))); }); }, ids);
await p.waitForTimeout(900);
const box = await p.evaluate(()=>{ const ps=[...document.querySelectorAll('button[aria-label*="명,"]')].filter(b=>{const r=b.getBoundingClientRect();return r.top>140&&r.bottom<790;}); if(!ps.length)return null; const r=ps[0].getBoundingClientRect(); return {y:r.y}; });
if(box){ await p.screenshot({path:`/tmp/react-${theme}/r.png`, clip:{x:0,y:Math.max(0,box.y-70),width:600,height:150}}); console.log(theme,'shot'); }
else console.log(theme,'no pill in view');
await b.close();
