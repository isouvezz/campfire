import { chromium } from 'playwright';
const mk = ()=>({data:[{id:'m1',kind:'user',channelId:'ch-notice',channelName:'공지',classId:'cls-frontend-7',channelType:'TEXT',userId:'u2',userName:'홍길동',content:'@김강사 확인',createdAt:new Date(2026,5,7).toISOString()}]});
async function login(p){ await p.goto('http://localhost:3217/login',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(600); if(p.url().includes('/login')){await p.fill('input[type=email]','instructor@likelion.org');await p.fill('input[type=password]','password123');await p.click('button[type=submit]');await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:20000}).catch(()=>{});await p.waitForTimeout(1200);} }

// A) 모바일 케밥 점
{
  const b=await chromium.launch({channel:'chrome',headless:true});
  const ctx=await b.newContext({viewport:{width:390,height:820},isMobile:true,deviceScaleFactor:2});
  const p=await ctx.newPage();
  await ctx.route('**/api/v1/mentions**', r=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(mk())}));
  await login(p);
  await p.goto('http://localhost:3217/c/cls-frontend-7/chat/ch-general',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(6000);
  const r=await p.evaluate(()=>{ const k=document.querySelector('button[aria-label^="채널 메뉴"]'); return { kebLabel:k?.getAttribute('aria-label'), kebDot: k? !!k.querySelector('span.rounded-full'):null }; });
  console.log('A) 모바일 케밥 →', JSON.stringify(r));
  await b.close();
}
// B) 데스크톱: 점 ON → 알림함 모두읽음 → 점 클리어
{
  const b=await chromium.launch({channel:'chrome',headless:true});
  const ctx=await b.newContext({viewport:{width:1200,height:820}});
  const p=await ctx.newPage();
  await ctx.route('**/api/v1/mentions**', r=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(mk())}));
  await ctx.route('**/api/v1/notifications/read-all**', r=>r.fulfill({status:200,body:'{}'}));
  await ctx.route('**/api/v1/notifications**', r=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({data:[]})}));
  await login(p);
  await p.goto('http://localhost:3217/c/cls-frontend-7/chat/ch-general',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(6000);
  const before=await p.evaluate(()=>!!document.querySelector('button[aria-label^="내 멘션"] span.rounded-full'));
  await p.click('button[aria-label^="내 멘션"]'); await p.waitForTimeout(1200);
  // "모두 읽음" 버튼 클릭
  const marked = await p.evaluate(()=>{ const btns=[...document.querySelectorAll('button')]; const m=btns.find(b=>/모두\s*읽음/.test(b.textContent||'')); if(m){m.click(); return true;} return false; });
  await p.waitForTimeout(1500);
  const after=await p.evaluate(()=>!!document.querySelector('button[aria-label^="내 멘션"] span.rounded-full'));
  console.log('B) 데스크톱 점: before=',before,' 모두읽음클릭=',marked,' after=',after);
  await b.close();
}
