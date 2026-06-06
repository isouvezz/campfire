import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
mkdirSync('/tmp/n4',{recursive:true});
const mentionPayload = { data: [{ id:'m1', kind:'user', channelId:'ch-notice', channelName:'공지', classId:'cls-frontend-7', channelType:'TEXT', userId:'u2', userName:'홍길동', content:'@김강사 확인', createdAt:new Date(2026,5,7).toISOString() }] };
async function run(W, label){
  const b=await chromium.launch({channel:'chrome',headless:true});
  const ctx=await b.newContext({viewport:{width:W,height:820},isMobile:W<600,deviceScaleFactor:2});
  const p=await ctx.newPage();
  await p.goto('http://localhost:3217/login',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(500);
  if(p.url().includes('/login')){await p.fill('input[type=email]','instructor@likelion.org');await p.fill('input[type=password]','password123');await p.click('button[type=submit]');await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:20000}).catch(()=>{});await p.waitForTimeout(1000);}
  await p.evaluate(()=>localStorage.setItem('theme','light'));
  let mentions = JSON.parse(JSON.stringify(mentionPayload));
  await ctx.route('**/api/v1/mentions**', r=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(mentions)}));
  await p.goto('http://localhost:3217/c/cls-frontend-7/chat/ch-general',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(3500);
  const dot1 = await p.evaluate(()=>{ const btn=document.querySelector('button[aria-label^="내 멘션"], button[aria-label^="채널 메뉴"]'); const d=btn?.querySelector('span.rounded-full'); return { trigger: btn?.getAttribute('aria-label'), hasDot: !!d }; });
  console.log(`[${label} W=${W}] 멘션 모킹 →`, JSON.stringify(dot1));
  await b.close();
}
await run(1100,'데스크톱');
await run(390,'모바일');
