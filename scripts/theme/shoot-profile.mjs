import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const theme = process.argv[2] || 'dark';
const out = `/tmp/profile-${theme}`; mkdirSync(out,{recursive:true});
const b = await chromium.launch({ channel:'chrome', headless:true });
const p = await (await b.newContext({viewport:{width:1280,height:900}})).newPage();
await p.goto('http://localhost:3217/c/cls-frontend-7/chat/ch-general',{waitUntil:'domcontentloaded'});
await p.waitForTimeout(800);
if (p.url().includes('/login')) { await p.fill('input[type=email]','instructor@likelion.org'); await p.fill('input[type=password]','password123'); await p.click('button[type=submit]'); await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:20000}).catch(()=>{}); await p.waitForTimeout(1500);}
await p.evaluate((t)=>{document.documentElement.classList.toggle('dark', t==='dark'); document.documentElement.classList.toggle('light', t!=='dark'); localStorage.setItem('theme',t);}, theme);
await p.reload({waitUntil:'domcontentloaded'}); await p.waitForTimeout(2500);
// 좌하단 프로필 푸터 클릭 → 설정 메뉴
await p.click('text=온라인', {timeout:5000}).catch(()=>{});
await p.waitForTimeout(600);
// "프로필 설정"/"설정" 메뉴 항목
for (const t of ['프로필 설정','내 프로필','설정','프로필']) { const el = await p.$(`text=${t}`); if (el) { await el.click().catch(()=>{}); break; } }
await p.waitForTimeout(1200);
await p.screenshot({ path: `${out}/modal.png` });
console.log('shot', `${out}/modal.png`);
await b.close();
