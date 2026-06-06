import { chromium } from 'playwright';
const b=await chromium.launch({channel:'chrome',headless:true});
const ctx=await b.newContext({viewport:{width:390,height:780},isMobile:true});
const p=await ctx.newPage();
await p.goto('http://localhost:3217/login',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(600);
if(p.url().includes('/login')){await p.fill('input[type=email]','instructor@likelion.org');await p.fill('input[type=password]','password123');await p.click('button[type=submit]');await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:20000}).catch(()=>{});await p.waitForTimeout(1200);}
await p.evaluate(()=>localStorage.setItem('theme','light'));
await p.goto('http://localhost:3217/c/cls-frontend-7/chat/ch-general',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(3500);
const r=await p.evaluate(()=>{
  const form=document.querySelector('form#chat-input-form'); const fb=form.getBoundingClientRect();
  // 어두운 원형은 toolbar 좌하단 — form 하단 근처 x~35
  const probeY = fb.bottom - 25;
  const pts=[20,35,50,70].map(x=>{ const el=document.elementFromPoint(x, probeY); return el?{x, tag:el.tagName, cls:(el.className||'').toString().slice(0,60), bg:getComputedStyle(el).backgroundColor, txt:(el.textContent||'').trim().slice(0,8)}:{x,el:'none'}; });
  return { formBottom:Math.round(fb.bottom), probeY:Math.round(probeY), pts };
});
console.log(JSON.stringify(r,null,1));
await b.close();
