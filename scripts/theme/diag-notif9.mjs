import { chromium } from 'playwright';
const mk = ()=>({data:[{id:'m1',kind:'user',channelId:'ch-notice',channelName:'공지',classId:'cls-frontend-7',channelType:'TEXT',userId:'u2',userName:'홍길동',content:'@김강사 확인',createdAt:new Date(2026,5,7).toISOString()}]});
const b=await chromium.launch({channel:'chrome',headless:true});
const ctx=await b.newContext({viewport:{width:390,height:820},isMobile:true,deviceScaleFactor:2});
await ctx.route('**/api/v1/mentions**', r=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(mk())}));
await ctx.route('**/api/v1/notifications**', r=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({data:[]})}));
const p=await ctx.newPage();
await p.goto('http://localhost:3217/login',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(600);
if(p.url().includes('/login')){await p.fill('input[type=email]','instructor@likelion.org');await p.fill('input[type=password]','password123');await p.click('button[type=submit]');await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:20000}).catch(()=>{});await p.waitForTimeout(1200);}
await p.goto('http://localhost:3217/c/cls-frontend-7/chat/ch-general',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(8000);
const r=await p.evaluate(()=>{
  const at=document.querySelector('button[aria-label^="내 멘션"]');
  const keb=document.querySelector('button[aria-label^="채널 메뉴"]');
  const allKeb=[...document.querySelectorAll('button[aria-label^="채널 메뉴"]')].length;
  return {
    atFound:!!at, atLabel:at?.getAttribute('aria-label'), atDot: at?!!at.querySelector('span.rounded-full'):null,
    kebFound:!!keb, kebVis: keb?keb.offsetParent!==null:null, kebDot: keb?!!keb.querySelector('span.rounded-full'):null, kebCount: allKeb,
  };
});
console.log(JSON.stringify(r,null,1));
await b.close();
