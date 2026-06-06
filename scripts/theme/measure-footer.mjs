import { chromium } from 'playwright';
const b = await chromium.launch({ channel:'chrome', headless:true });
const p = await (await b.newContext({viewport:{width:1280,height:900}})).newPage();
await p.goto('http://localhost:3217/c/cls-frontend-7/chat/ch-general',{waitUntil:'domcontentloaded'});
await p.waitForTimeout(800);
if (p.url().includes('/login')) { await p.fill('input[type=email]','instructor@likelion.org'); await p.fill('input[type=password]','password123'); await p.click('button[type=submit]'); await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:20000}).catch(()=>{}); await p.waitForTimeout(1500);}
for (const theme of ['light','dark']) {
  await p.evaluate((t)=>{document.documentElement.classList.toggle('dark', t==='dark'); document.documentElement.classList.toggle('light', t!=='dark'); localStorage.setItem('theme',t);}, theme);
  await p.waitForTimeout(700);
  const r = await p.evaluate(()=>{
    const footer = [...document.querySelectorAll('div')].find(d=>typeof d.className==='string' && /bg-\[rgb\(241/.test(d.className) || (/border-t/.test(d.className)&&/bg-popover/.test(d.className)));
    // 사이드바 컨테이너(bg-background)
    const sidebar = [...document.querySelectorAll('div,nav,aside')].find(d=>typeof d.className==='string' && /bg-background/.test(d.className));
    // 채팅 캔버스
    const canvas = [...document.querySelectorAll('div')].find(d=>typeof d.className==='string' && /bg-canvas/.test(d.className));
    // 입력 박스
    const box = document.querySelector('form#chat-input-form div.rounded-lg');
    const bg = el => el ? getComputedStyle(el).backgroundColor : 'n/a';
    return { footer: bg(footer), sidebar: bg(sidebar), canvas: bg(canvas), inputBox: bg(box), inputBorder: box?getComputedStyle(box).borderColor:'n/a', inputShadow: box?getComputedStyle(box).boxShadow.slice(0,40):'n/a' };
  });
  console.log(`\n[${theme.toUpperCase()}]`);
  console.log('  sidebar bg:', r.sidebar);
  console.log('  footer  bg:', r.footer, '(사이드바와 달라야)');
  console.log('  canvas  bg:', r.canvas);
  console.log('  inputBox  :', r.inputBox, '| border', r.inputBorder, '| shadow', r.inputShadow);
}
await b.close();
