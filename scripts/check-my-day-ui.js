// Run against preview:app and a headless Chromium/Edge with --remote-debugging-port=9223.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

const targets = await (await fetch('http://127.0.0.1:9223/json')).json();
const page = targets.find(t => t.type === 'page');
if (!page) throw new Error('No browser page on port 9223');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
let sequence = 0;
const pending = new Map(), exceptions = [];
ws.addEventListener('message', event => {
  const result = JSON.parse(event.data);
  if (result.method === 'Runtime.exceptionThrown') exceptions.push(result.params.exceptionDetails.text);
  if (!result.id) return;
  const waiter = pending.get(result.id);
  pending.delete(result.id);
  if (result.error) waiter.reject(new Error(result.error.message)); else waiter.resolve(result.result);
});
function call(method, params = {}) {
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 15000);
    pending.set(id, { resolve: value => { clearTimeout(timer); resolve(value); }, reject: error => { clearTimeout(timer); reject(error); } });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || 'Browser evaluation failed');
  return result.result.value;
}
async function wait(expression) {
  for (let i = 0; i < 80; i++) { if (await evaluate(expression)) return; await delay(100); }
  throw new Error(`UI timeout: ${expression}`);
}

try {
 await call('Network.enable'); await call('Network.setBlockedURLs',{urls:['https://st.max.ru/*']});
 await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
 await call('Page.navigate',{url:'http://127.0.0.1:3001/app/'});
 await wait("document.querySelectorAll('.section-card').length===10");
 await evaluate("localStorage.removeItem('unibot-group-v1')");
 await call('Page.reload');
 await wait("document.querySelectorAll('.section-card').length===10");
 assert.equal(await evaluate("document.querySelector('#my-day button') !== null"),true);
 await evaluate('(' + (() => {
   const date = new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
   Date.now = () => Date.parse(date+'T09:15:00+03:00');
   const real = fetch;
   window.fetch = async (url, options) => {
     if(!String(url).startsWith('/api/app/schedule'))return real(url,options);
     const p=new URL(url,location.origin).searchParams;
     const lessons=[{date:p.get('date'),beginLesson:'09:00',endLesson:'10:30',discipline:'First lesson',auditorium:'\u04124/2427',building:''},
       {date:p.get('date'),beginLesson:'10:40',endLesson:'12:10',discipline:'Second lesson',auditorium:'\u04124/3301',building:''}];
     return new Response(JSON.stringify({found:true,group:'TEST',lessons,buildings:[],missing:0,finish:p.get('date')}));
   };
   document.querySelector('[data-route=schedule]').click();
   document.querySelector('#schedule-form input[name=group]').value='TEST';
   document.querySelector('#schedule-form').requestSubmit();
 }).toString()+')()');
 await wait("document.querySelectorAll('#schedule-results .lesson').length===2 && document.querySelector('#my-day h3')?.textContent==='First lesson'");
 assert.equal(await evaluate("document.querySelectorAll('.lesson-between-button').length"),0);
 await evaluate("document.querySelector('.brand').click()");
 await wait("getComputedStyle(document.querySelector('.app-splash')).visibility==='hidden'");
 await delay(350);
 const screenshot=await call('Page.captureScreenshot',{format:'png'});writeFileSync('.tools/my-day-mobile.png',Buffer.from(screenshot.data,'base64'));
 assert.equal(await evaluate("document.querySelectorAll('#my-day .my-day-lesson').length"),2);
 assert.equal(await evaluate("document.querySelectorAll('#my-day .is-current').length"),1);
 await evaluate("document.querySelector('#my-day .my-day-lesson button').click()");
 await wait("document.querySelector('#campus-plan .is-selected')?.dataset.room==='c2:4:2427'");
 await evaluate("const d=document.querySelector('#schedule-form input[name=date]').value; Date.now=()=>Date.parse(d+'T13:00:00+03:00'); document.querySelector('.brand').click()");
 await wait("document.querySelector('#my-day .my-day-done')");
 assert.equal(await evaluate("document.querySelectorAll('#my-day .my-day-lesson').length"),0);
 await delay(300);
 const doneShot=await call('Page.captureScreenshot',{format:'png'});
 writeFileSync('.tools/my-day-done.png',Buffer.from(doneShot.data,'base64'));
 await evaluate("document.querySelector('#my-day > button').click()");
 await wait("!document.querySelector('[data-page=schedule]').hidden && document.querySelectorAll('#schedule-results .lesson').length===2");
 assert.deepEqual(exceptions,[]);
 console.log('My day UI OK: no group, full day, current lesson, classroom map, no previous-class route');
}finally{ws.close();}
