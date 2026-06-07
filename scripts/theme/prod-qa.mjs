import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const BASE='https://campfire.likelion.net';
const theme=process.argv[2]||'light'; const W=+(process.env.W||1280);
const out=`/tmp/prod-${theme}-${W}`; mkdirSync(out,{recursive:true});
const b=await chromium.launch({channel:'chrome',headless:true});
const ctx=await b.newContext({viewport:{width:W,height:860},ignoreHTTPSErrors:true,isMobile:W<600,deviceScaleFactor:2});
const p=await ctx.newPage();
await p.goto(BASE+'/login',{waitUntil:'domcontentloaded',timeout:25000}); await p.waitForTimeout(1200);
if(p.url().includes('/login')){await p.fill('input[type=email]','instructor@likelion.org');await p.fill('input[type=password]','password123');await p.click('button[type=submit]');await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:25000}).catch(()=>{});await p.waitForTimeout(2000);}
await p.evaluate((t)=>localStorage.setItem('theme',t),theme);
await p.goto(BASE+'/c/cls-frontend-7/chat/ch-general',{waitUntil:'domcontentloaded'}).catch(()=>{}); await p.waitForTimeout(4000);
await p.addStyleTag({content:'nextjs-portal{display:none!important}'}).catch(()=>{});
await p.screenshot({path:`${out}/chat.png`});
// 알림 점 + 토큰 실측
const info=await p.evaluate(()=>{
  const at=document.querySelector('button[aria-label^="내 멘션"]');
  const keb=document.querySelector('button[aria-label^="채널 메뉴"]');
  const canvas=[...document.querySelectorAll('div')].find(d=>typeof d.className==='string'&&/bg-canvas/.test(d.className));
  return { atDot: at?!!at.querySelector('span.rounded-full'):null, kebDot: keb?!!keb.querySelector('span.rounded-full'):null,
    canvasBg: canvas?getComputedStyle(canvas).backgroundColor:'n/a', url: location.pathname };
});
console.log(theme, W, JSON.stringify(info));
await b.close();
