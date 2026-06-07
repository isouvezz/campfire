import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const theme=process.argv[2]||'light'; mkdirSync(`/tmp/cm-${theme}`,{recursive:true});
const b=await chromium.launch({channel:'chrome',headless:true});
const p=await (await b.newContext({viewport:{width:900,height:820},deviceScaleFactor:2})).newPage();
await p.goto('http://localhost:3217/login',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(600);
if(p.url().includes('/login')){await p.fill('input[type=email]','instructor@likelion.org');await p.fill('input[type=password]','password123');await p.click('button[type=submit]');await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:20000}).catch(()=>{});await p.waitForTimeout(1200);}
await p.evaluate((t)=>localStorage.setItem('theme',t),theme);
await p.goto('http://localhost:3217/c/cls-frontend-7/chat/ch-general',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(3500);
const ed=await p.$('.tiptap,[contenteditable="true"]');
if(ed){ await ed.click(); await p.keyboard.type('#');await p.waitForTimeout(300);await p.keyboard.type('일'); await p.waitForTimeout(1200); }
const pop = await p.$('div.max-h-64');
if(pop){ const box=await pop.boundingBox(); await p.screenshot({path:`/tmp/cm-${theme}/popup.png`, clip:{x:Math.max(0,box.x-10),y:Math.max(0,box.y-10),width:box.width+20,height:Math.min(300,box.height+20)}});
  const av=await p.evaluate(()=>{ const a=document.querySelector('div.max-h-64 .rounded-full'); return a?{bg:getComputedStyle(a).backgroundColor,color:getComputedStyle(a).color}:'none'; });
  console.log(theme,'# 아바타', JSON.stringify(av));
} else console.log(theme,'채널팝업 안뜸');
await b.close();
