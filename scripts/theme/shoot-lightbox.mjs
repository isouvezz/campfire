import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
mkdirSync('/tmp/lb',{recursive:true});
const b=await chromium.launch({channel:'chrome',headless:true});
const p=await (await b.newContext({viewport:{width:1100,height:820},deviceScaleFactor:1})).newPage();
await p.goto('http://localhost:3217/login',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(600);
if(p.url().includes('/login')){await p.fill('input[type=email]','instructor@likelion.org');await p.fill('input[type=password]','password123');await p.click('button[type=submit]');await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:20000}).catch(()=>{});await p.waitForTimeout(1200);}
// 이미지 첨부가 있을 만한 채널 순회
let opened=false;
for(const ch of ['ch-general','ch-notice','ch-qa','ch-free']){
  await p.goto(`http://localhost:3217/c/cls-frontend-7/chat/${ch}`,{waitUntil:'domcontentloaded'}); await p.waitForTimeout(3500);
  // 첨부 이미지 버튼(FileAttachment img) 찾기
  const imgBtn = await p.$('button:has(img[loading="lazy"])');
  if(imgBtn){ await imgBtn.click().catch(()=>{}); await p.waitForTimeout(1000);
    const lb = await p.$('[aria-label="이미지 보기"]');
    if(lb){ // 확대 5번
      for(let i=0;i<5;i++){ await p.click('[aria-label="확대"]').catch(()=>{}); await p.waitForTimeout(120); }
      await p.waitForTimeout(600);
      await p.screenshot({path:'/tmp/lb/zoomed.png'});
      // 컨트롤이 이미지 위에 있는지: 닫기 버튼이 클릭 가능한지 hit-test
      const hit = await p.evaluate(()=>{ const c=document.querySelector('[aria-label="닫기"]'); if(!c)return 'no-close'; const r=c.getBoundingClientRect(); const el=document.elementFromPoint(r.x+r.width/2, r.y+r.height/2); return c.contains(el)||el===c?'close-on-top':'covered-by:'+(el?.tagName); });
      console.log('opened in',ch,'closeHitTest:',hit); opened=true; break;
    }
  }
}
if(!opened) console.log('no image attachment found');
await b.close();
