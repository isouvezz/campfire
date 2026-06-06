import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const theme = process.argv[2] || 'light';
const W = +(process.env.W||390);
const out = `/tmp/input-${theme}`; mkdirSync(out,{recursive:true});
const b = await chromium.launch({ channel:'chrome', headless:true });
const ctx = await b.newContext({ viewport:{width:W,height:780}, isMobile:W<600, deviceScaleFactor:2 });
const p = await ctx.newPage();
await p.goto('http://localhost:3217/c/cls-frontend-7/chat/ch-general',{waitUntil:'domcontentloaded'});
await p.waitForTimeout(800);
if (p.url().includes('/login')) { await p.fill('input[type=email]','instructor@likelion.org'); await p.fill('input[type=password]','password123'); await p.click('button[type=submit]'); await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:20000}).catch(()=>{}); await p.waitForTimeout(1500);}
await p.evaluate((t)=>{document.documentElement.classList.toggle('dark', t==='dark'); document.documentElement.classList.toggle('light', t!=='dark'); localStorage.setItem('theme',t);}, theme);
await p.reload({waitUntil:'domcontentloaded'}); await p.waitForTimeout(2500);
// 입력 영역만 크롭
const form = await p.$('form#chat-input-form');
if (form) { const box = await form.boundingBox(); await p.screenshot({ path: `${out}/input.png`, clip: { x:0, y:box.y-10, width:W, height:box.height+20 } }); }
else await p.screenshot({ path: `${out}/input.png` });
console.log('shot', `${out}/input.png`);
await b.close();
