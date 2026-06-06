import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
mkdirSync('/tmp/notif',{recursive:true});
const b=await chromium.launch({channel:'chrome',headless:true});
const ctx=await b.newContext({viewport:{width:1100,height:820},deviceScaleFactor:2});
const p=await ctx.newPage();
await p.goto('http://localhost:3217/login',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(600);
if(p.url().includes('/login')){await p.fill('input[type=email]','instructor@likelion.org');await p.fill('input[type=password]','password123');await p.click('button[type=submit]');await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:20000}).catch(()=>{});await p.waitForTimeout(1200);}
await p.evaluate(()=>localStorage.setItem('theme','light'));
// /api/v1/unread를 다른 채널 멘션 1건으로 모킹 → mentionCounts→totalUnreadCount>0→점
await ctx.route('**/api/v1/unread**', async (route) => {
  await route.fulfill({ status:200, contentType:'application/json', body: JSON.stringify({ data: [{ channelId:'ch-notice', hasUnread:true, mentionCount:2 }] }) });
});
await p.goto('http://localhost:3217/c/cls-frontend-7/chat/ch-general',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(4000);
const dot = await p.evaluate(()=>{ const btn=[...document.querySelectorAll('button[aria-label^="내 멘션"]')][0]; if(!btn) return 'no-btn'; const d=btn.querySelector('span.rounded-full'); return { label: btn.getAttribute('aria-label'), hasDot: !!d, dotBg: d?getComputedStyle(d).backgroundColor:null }; });
console.log('모킹(다른채널 멘션2) →', JSON.stringify(dot));
await b.close();
