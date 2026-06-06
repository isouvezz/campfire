import { chromium } from 'playwright';
const b = await chromium.launch({ channel:'chrome', headless:true });
const p = await (await b.newContext({viewport:{width:1280,height:820}})).newPage();
await p.goto('http://localhost:3217/c/cls-frontend-7/chat/ch-general',{waitUntil:'domcontentloaded'});
await p.waitForTimeout(800);
if (p.url().includes('/login')) { await p.fill('input[type=email]','instructor@likelion.org'); await p.fill('input[type=password]','password123'); await p.click('button[type=submit]'); await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:20000}).catch(()=>{}); await p.waitForTimeout(1500);}
for (const theme of ['light','dark']) {
  await p.evaluate((t)=>{document.documentElement.classList.toggle('dark', t==='dark'); document.documentElement.classList.toggle('light', t!=='dark'); localStorage.setItem('theme',t);}, theme);
  await p.waitForTimeout(300);
  await p.getByText('화상회의',{exact:false}).first().click({timeout:6000}).catch(()=>{});
  await p.waitForTimeout(1500);
  const bg = await p.evaluate(()=>{ const el=[...document.querySelectorAll('div')].find(d=>typeof d.className==='string'&&/h-full bg-canvas dark:bg-code-bg/.test(d.className)); return el?getComputedStyle(el).backgroundColor:'n/a'; });
  console.log(theme, 'prejoin bg:', bg);
}
await b.close();
