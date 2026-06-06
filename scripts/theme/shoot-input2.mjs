import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const theme = process.argv[2] || 'light';
const typed = process.argv[3] === 'type';
const W = +(process.env.W||390);
const out = `/tmp/input2-${theme}${typed?'-typed':''}`; mkdirSync(out,{recursive:true});
const b = await chromium.launch({ channel:'chrome', headless:true });
const ctx = await b.newContext({ viewport:{width:W,height:780}, isMobile:W<600, deviceScaleFactor:2 });
const p = await ctx.newPage();
await p.goto('http://localhost:3217/c/cls-frontend-7/chat/ch-general',{waitUntil:'domcontentloaded'});
await p.waitForTimeout(800);
if (p.url().includes('/login')) { await p.fill('input[type=email]','instructor@likelion.org'); await p.fill('input[type=password]','password123'); await p.click('button[type=submit]'); await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:20000}).catch(()=>{}); await p.waitForTimeout(1500);}
await p.evaluate((t)=>{document.documentElement.classList.toggle('dark', t==='dark'); document.documentElement.classList.toggle('light', t!=='dark'); localStorage.setItem('theme',t);}, theme);
await p.reload({waitUntil:'domcontentloaded'}); await p.waitForTimeout(2500);
if (typed) { const ed = await p.$('.tiptap, [contenteditable="true"]'); if (ed) { await ed.click(); await p.keyboard.type('안녕하세요 여러분'); await p.waitForTimeout(400); } }
// 입력 폼 + 약간 위 메시지까지 크롭(맥락)
const form = await p.$('form#chat-input-form');
const box = await form.boundingBox();
await p.screenshot({ path: `${out}/input.png`, clip: { x:0, y:Math.max(0,box.y-60), width:W, height:box.height+70 } });
console.log('shot', `${out}/input.png`, 'formH=', Math.round(box.height));
await b.close();
