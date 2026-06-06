import { chromium } from 'playwright';
const b = await chromium.launch({ channel:'chrome', headless:true });
const p = await (await b.newContext({viewport:{width:1280,height:860}})).newPage();
await p.goto('http://localhost:3217/c/cls-frontend-7/chat/ch-general',{waitUntil:'domcontentloaded'});
await p.waitForTimeout(800);
if (p.url().includes('/login')) { await p.fill('input[type=email]','instructor@likelion.org'); await p.fill('input[type=password]','password123'); await p.click('button[type=submit]'); await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:20000}).catch(()=>{}); await p.waitForTimeout(1500);}
await p.evaluate(()=>{document.documentElement.classList.add('dark'); document.documentElement.classList.remove('light'); localStorage.setItem('theme','dark');});
await p.reload({waitUntil:'domcontentloaded'}); await p.waitForTimeout(2500);
const r = await p.evaluate(()=>{
  const items=[...document.querySelectorAll('button')].filter(b=>/^#?\s*(일반|공지|질문)/.test((b.textContent||'').trim()));
  const act=items.find(b=>{const c=getComputedStyle(b); return c.backgroundColor!=='rgba(0, 0, 0, 0)';});
  const bar=document.querySelector('.absolute.-left-1');
  return { active: act? getComputedStyle(act).backgroundColor: 'none', activeText: act?getComputedStyle(act).color:'', bar: bar?getComputedStyle(bar).backgroundColor:'none' };
});
console.log('DARK active bg :', r.active, ' | origin #3a3c42 = rgb(58, 60, 66)');
console.log('DARK active txt:', r.activeText, ' | origin white = rgb(255, 255, 255)');
console.log('DARK bar       :', r.bar, ' | origin white = rgb(255, 255, 255)');
await b.close();
