import { chromium } from 'playwright';
const mk = ()=>({data:[{id:'m1',kind:'user',channelId:'ch-notice',channelName:'공지',classId:'cls-frontend-7',channelType:'TEXT',userId:'u2',userName:'홍길동',content:'@김강사 확인',createdAt:new Date(2026,5,7).toISOString()}]});
async function login(p){ await p.goto('http://localhost:3217/login',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(600); if(p.url().includes('/login')){await p.fill('input[type=email]','instructor@likelion.org');await p.fill('input[type=password]','password123');await p.click('button[type=submit]');await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:20000}).catch(()=>{});await p.waitForTimeout(1200);} }
async function mocks(ctx, hits){
  await ctx.route('**/api/v1/mentions**', r=>{hits.m++; r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(mk())});});
  await ctx.route('**/api/v1/notifications**', r=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({data:[]})}));
}
// A) 모바일 케밥(+멘션 API hit 로그)
{
  const b=await chromium.launch({channel:'chrome',headless:true});
  const hits={m:0}; const ctx=await b.newContext({viewport:{width:390,height:820},isMobile:true,deviceScaleFactor:2});
  await mocks(ctx,hits); const p=await ctx.newPage(); await login(p);
  await p.goto('http://localhost:3217/c/cls-frontend-7/chat/ch-general',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(8000);
  const r=await p.evaluate(()=>{ const k=document.querySelector('button[aria-label^="채널 메뉴"]'); return { found:!!k, vis: k?k.offsetParent!==null:null, kebDot: k? !!k.querySelector('span.rounded-full'):null }; });
  console.log('A) 모바일 케밥 → mentionHits='+hits.m, JSON.stringify(r));
  await b.close();
}
// B) 모두읽음 → 점 클리어 (onMarkAllRead 성공 모킹 + race fix)
{
  const b=await chromium.launch({channel:'chrome',headless:true});
  const hits={m:0}; const ctx=await b.newContext({viewport:{width:1200,height:820}});
  await mocks(ctx,hits); const p=await ctx.newPage(); await login(p);
  await p.goto('http://localhost:3217/c/cls-frontend-7/chat/ch-general',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(7000);
  const before=await p.evaluate(()=>!!document.querySelector('button[aria-label^="내 멘션"] span.rounded-full'));
  await p.click('button[aria-label^="내 멘션"]'); await p.waitForTimeout(1500);
  const mark=await p.$('button[aria-label="모두 읽음 처리"]'); if(mark) await mark.click(); await p.waitForTimeout(2000);
  const after=await p.evaluate(()=>!!document.querySelector('button[aria-label^="내 멘션"] span.rounded-full'));
  console.log('B) before='+before+' 버튼='+!!mark+' after='+after, after?'✗':'✓ 점 클리어');
  await b.close();
}
