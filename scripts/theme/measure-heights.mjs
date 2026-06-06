import { chromium } from 'playwright';
const b = await chromium.launch({ channel:'chrome', headless:true });
const p = await (await b.newContext({viewport:{width:1280,height:900}})).newPage();
await p.goto('http://localhost:3217/c/cls-frontend-7/chat/ch-general',{waitUntil:'domcontentloaded'});
await p.waitForTimeout(800);
if (p.url().includes('/login')) { await p.fill('input[type=email]','instructor@likelion.org'); await p.fill('input[type=password]','password123'); await p.click('button[type=submit]'); await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:20000}).catch(()=>{}); await p.waitForTimeout(1500);}
for (const theme of ['light','dark']) {
  await p.evaluate((t)=>{document.documentElement.classList.toggle('dark', t==='dark'); document.documentElement.classList.toggle('light', t!=='dark'); localStorage.setItem('theme',t);}, theme);
  await p.waitForTimeout(600);
  const r = await p.evaluate(()=>{
    const footer = [...document.querySelectorAll("div")].find(d=>typeof d.className==="string" && /bg-popover/.test(d.className) && /border-t/.test(d.className) && /flex/.test(d.className));
    const input = document.querySelector('form#chat-input-form');
    const m = (el)=> el ? { rectH:+el.getBoundingClientRect().height.toFixed(3), bt: getComputedStyle(el).borderTopWidth, pt: getComputedStyle(el).paddingTop, pb: getComputedStyle(el).paddingBottom } : null;
    const innerBox = input ? input.querySelector('div.rounded-lg') : null;
    return { footer: m(footer), input: m(input),
      innerBox: innerBox ? { rectH:+innerBox.getBoundingClientRect().height.toFixed(3), bt: getComputedStyle(innerBox).borderTopWidth, bb: getComputedStyle(innerBox).borderBottomWidth } : 'none' };
  });
  console.log(`\n[${theme.toUpperCase()}]  footer.h=${r.footer?.rectH}  input.h=${r.input?.rectH}  Δ=${(r.footer.rectH - r.input.rectH).toFixed(3)}`);
  console.log('   input  bt/pt/pb:', r.input.bt, r.input.pt, r.input.pb);
  console.log('   innerBox:', JSON.stringify(r.innerBox));
}
await b.close();
