import { chromium } from 'playwright';
const b = await chromium.launch({ channel:'chrome', headless:true });
const ctx = await b.newContext({ viewport:{width:390,height:780}, isMobile:true });
const p = await ctx.newPage();
await p.goto('http://localhost:3217/c/cls-frontend-7/chat/ch-general',{waitUntil:'domcontentloaded'});
await p.waitForTimeout(800);
if (p.url().includes('/login')) { await p.fill('input[type=email]','instructor@likelion.org'); await p.fill('input[type=password]','password123'); await p.click('button[type=submit]'); await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:20000}).catch(()=>{}); await p.waitForTimeout(1500);}
await p.evaluate(()=>{document.documentElement.classList.add('light'); document.documentElement.classList.remove('dark'); localStorage.setItem('theme','light');});
await p.reload({waitUntil:'domcontentloaded'}); await p.waitForTimeout(2500);
const info = await p.evaluate(()=>{
  const form = document.querySelector('form#chat-input-form');
  const toolbar = form.querySelector('div.rounded-lg div.flex.flex-wrap');
  return [...toolbar.children].map((c,i)=>{
    const r=c.getBoundingClientRect(); const cs=getComputedStyle(c);
    const svg=c.querySelector('svg'); const sr=svg?svg.getBoundingClientRect():null;
    return { i, tag:c.tagName, order:cs.order, bg:cs.backgroundColor, x:Math.round(r.x), y:Math.round(r.y), w:Math.round(r.width), h:Math.round(r.height), svg: sr?`${Math.round(sr.width)}x${Math.round(sr.height)}`:'none', aria:c.getAttribute('aria-label')||c.querySelector('[aria-label]')?.getAttribute('aria-label')||'' };
  });
});
console.log(JSON.stringify(info,null,1));
await b.close();
