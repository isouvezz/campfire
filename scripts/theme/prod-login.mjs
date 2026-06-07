import { chromium } from 'playwright';
const BASE='https://campfire.likelion.net';
const b=await chromium.launch({channel:'chrome',headless:true});
const p=await (await b.newContext({viewport:{width:1280,height:860},ignoreHTTPSErrors:true})).newPage();
try {
  await p.goto(BASE,{waitUntil:'domcontentloaded',timeout:25000});
  await p.waitForTimeout(1500);
  console.log('reached:', p.url());
  // 로그인 폼 존재?
  const hasEmail = await p.$('input[type="email"]');
  console.log('login form:', !!hasEmail);
  if(hasEmail){
    for(const cred of [['instructor@likelion.org','password123']]){
      await p.fill('input[type=email]',cred[0]); await p.fill('input[type=password]',cred[1]);
      await p.click('button[type=submit]');
      await p.waitForTimeout(3000);
      console.log('after login('+cred[0]+'):', p.url(), p.url().includes('/login')?'FAILED':'OK');
    }
  }
} catch(e){ console.log('ERR', String(e).slice(0,120)); }
await b.close();
