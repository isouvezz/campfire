import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
mkdirSync('/tmp/notif',{recursive:true});
const b=await chromium.launch({channel:'chrome',headless:true});
const ctx=await b.newContext({viewport:{width:1100,height:820},deviceScaleFactor:2});
const p=await ctx.newPage();
await p.goto('http://localhost:3217/login',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(600);
if(p.url().includes('/login')){await p.fill('input[type=email]','instructor@likelion.org');await p.fill('input[type=password]','password123');await p.click('button[type=submit]');await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:20000}).catch(()=>{});await p.waitForTimeout(1200);}
await p.evaluate(()=>localStorage.setItem('theme','light'));
// 멘션 API를 미열람 사용자멘션 1건으로 모킹
await ctx.route('**/api/v1/mentions**', async (route) => {
  await route.fulfill({ status:200, contentType:'application/json', body: JSON.stringify({ data: [{ id:'m1', kind:'user', channelId:'ch-general', channelName:'일반', classId:'cls-frontend-7', channelType:'TEXT', userId:'u2', userName:'홍길동', content:'@김강사 확인부탁', createdAt:new Date(2026,5,7).toISOString() }] }) });
});
await p.goto('http://localhost:3217/c/cls-frontend-7/chat/ch-general',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(4000);
const dot = await p.evaluate(()=>{ const btn=[...document.querySelectorAll('button[aria-label^="내 멘션"]')][0]; if(!btn) return 'no-btn'; const d=btn.querySelector('span.rounded-full'); return { label: btn.getAttribute('aria-label'), hasDot: !!d, dotBg: d?getComputedStyle(d).backgroundColor:null }; });
console.log('모킹(미열람 멘션 1건) →', JSON.stringify(dot));
// @ 아이콘 영역 크롭
const btn = await p.$('button[aria-label^="내 멘션"]'); if(btn){ const bx=await btn.boundingBox(); await p.screenshot({path:'/tmp/notif/dot.png', clip:{x:bx.x-8,y:bx.y-8,width:bx.width+16,height:bx.height+16}}); }
await b.close();
