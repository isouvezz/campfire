import { chromium } from 'playwright';
const b = await chromium.launch({ channel:'chrome', headless:true });
const ctx = await b.newContext({ viewport:{width:390,height:780}, isMobile:true, deviceScaleFactor:2 });
const p = await ctx.newPage();
await p.goto('http://localhost:3217/c/cls-frontend-7/chat/ch-general',{waitUntil:'domcontentloaded'});
await p.waitForTimeout(800);
if (p.url().includes('/login')) { await p.fill('input[type=email]','instructor@likelion.org'); await p.fill('input[type=password]','password123'); await p.click('button[type=submit]'); await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:20000}).catch(()=>{}); await p.waitForTimeout(1500);}
await p.evaluate(()=>{document.documentElement.classList.add('light'); document.documentElement.classList.remove('dark'); localStorage.setItem('theme','light');});
await p.reload({waitUntil:'domcontentloaded'}); await p.waitForTimeout(2500);
const info = await p.evaluate(()=>{
  const form = document.querySelector('form#chat-input-form');
  const fb = form.getBoundingClientRect();
  // 폼의 입력박스(rounded-lg) 안의 toolbar flex row
  const box = form.querySelector('div.rounded-lg');
  const toolbar = box.querySelector('div.flex.flex-wrap');
  const kids = [...toolbar.children].map(c=>{
    const r=c.getBoundingClientRect();
    return { tag:c.tagName, cls:(c.className||'').slice(0,55), x:Math.round(r.x), y:Math.round(r.y), w:Math.round(r.width), h:Math.round(r.height) };
  });
  // 폼 영역에 겹치는 다른 fixed/absolute 요소(아바타 등) 탐지
  const overlap = [...document.querySelectorAll('img,[class*=rounded-full]')].filter(el=>{const r=el.getBoundingClientRect(); return r.width>20 && r.bottom>fb.top && r.top<fb.bottom && r.left<60;}).map(el=>({tag:el.tagName, cls:(el.className||'').toString().slice(0,50), x:Math.round(el.getBoundingClientRect().x), y:Math.round(el.getBoundingClientRect().y), w:Math.round(el.getBoundingClientRect().width)}));
  return { formH:Math.round(fb.height), boxH:Math.round(box.getBoundingClientRect().height), toolbarH:Math.round(toolbar.getBoundingClientRect().height), kids, overlap };
});
console.log(JSON.stringify(info,null,1));
await b.close();
