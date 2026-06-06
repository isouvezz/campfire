import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const theme = process.argv[2] || 'light';
const W = process.env.W ? +process.env.W : 1280;
const out = `/tmp/vprejoin-${theme}-${W}`; mkdirSync(out,{recursive:true});
const b = await chromium.launch({ channel:'chrome', headless:true });
const ctx = await b.newContext({ viewport:{width:W,height:820}, isMobile: W<600 });
const p = await ctx.newPage();
await p.goto('http://localhost:3217/c/cls-frontend-7/chat/ch-general',{waitUntil:'domcontentloaded'});
await p.waitForTimeout(800);
if (p.url().includes('/login')) { await p.fill('input[type=email]','instructor@likelion.org'); await p.fill('input[type=password]','password123'); await p.click('button[type=submit]'); await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:20000}).catch(()=>{}); await p.waitForTimeout(1500);}
await p.evaluate((t)=>{document.documentElement.classList.toggle('dark', t==='dark'); document.documentElement.classList.toggle('light', t!=='dark'); localStorage.setItem('theme',t);}, theme);
await p.waitForTimeout(400);
// 사이드바에서 화상 채널(화상회의) 클릭
const voice = p.getByText('화상회의', { exact: false }).first();
await voice.click({ timeout: 8000 }).catch(async()=>{ console.log('화상회의 클릭 실패'); });
await p.waitForTimeout(2500);
await p.screenshot({ path: `${out}/prejoin.png` });
console.log('shot', `${out}/prejoin.png`, 'url=', p.url());
await b.close();
