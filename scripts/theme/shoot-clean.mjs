import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const theme=process.argv[2]||'light'; const typed=process.argv[3]==='type'; const W=+(process.env.W||390);
const out=`/tmp/clean-${theme}${typed?'-t':''}`; mkdirSync(out,{recursive:true});
const b=await chromium.launch({channel:'chrome',headless:true});
const ctx=await b.newContext({viewport:{width:W,height:780},isMobile:W<600,deviceScaleFactor:2});
const p=await ctx.newPage();
await p.goto('http://localhost:3217/login',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(600);
if(p.url().includes('/login')){await p.fill('input[type=email]','instructor@likelion.org');await p.fill('input[type=password]','password123');await p.click('button[type=submit]');await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:20000}).catch(()=>{});await p.waitForTimeout(1200);}
await p.evaluate((t)=>localStorage.setItem('theme',t),theme);
await p.goto('http://localhost:3217/c/cls-frontend-7/chat/ch-general',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(3500);
await p.addStyleTag({content:'nextjs-portal{display:none!important}'}); // dev 인디케이터 숨김
if(typed){const ed=await p.$('.tiptap,[contenteditable="true"]'); if(ed){await ed.click();await p.keyboard.type('안녕하세요 여러분');await p.waitForTimeout(500);}}
const form=await p.$('form#chat-input-form'); const box=await form.boundingBox();
await p.screenshot({path:`${out}/input.png`, clip:{x:0,y:Math.max(0,box.y-50),width:W,height:box.height+60}});
console.log('shot',`${out}/input.png`,'formH=',Math.round(box.height));
await b.close();
