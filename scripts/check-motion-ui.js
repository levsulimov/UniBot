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
 await call('Network.enable');
 await call('Network.setBlockedURLs',{urls:['https://st.max.ru/*']});
 await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
 await call('Page.navigate',{url:'http://127.0.0.1:3001/app/'});
 await wait("document.querySelectorAll('.section-card').length === 10");
 const motion = await evaluate("import('/app/motion.js').then(m => { window.motionCheck=m; return true; })");
 assert.equal(motion,true);
 assert.equal(await evaluate("document.querySelector('.portal-nav [data-route=study]').click(); document.getAnimations().some(a=>a.effect.pseudoElement === '::before')"),true);
 assert.equal(await evaluate("const s=motionCheck.skeleton('Loading'); document.querySelector('[data-page=study]').append(s); s.querySelectorAll('.skeleton-card[aria-hidden=true]').length"),3);
 await evaluate("window.tweenValue=0; motionCheck.tween(0,10,v=>window.tweenValue=v,100)");
 await wait('window.tweenValue === 10');
 await evaluate("window.tweenValue=0; window.stopTween=motionCheck.tween(0,10,v=>window.tweenValue=v,500)");
 await delay(50);
 const stopped = await evaluate('stopTween(); window.tweenValue');
 await delay(100);
 assert.equal(await evaluate('window.tweenValue'),stopped);
 await evaluate("window.tweenValue=0; motionCheck.tween(0,10,v=>window.tweenValue=v,500)");
 await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
 await wait('window.tweenValue === 10');
 assert.equal(await evaluate("motionCheck.animate(document.querySelector('.skeleton-card'),[{opacity:0},{opacity:1}]) === undefined"),true);
 assert.equal(await evaluate("getComputedStyle(document.querySelector('.skeleton-card span')).animationName"),'none');
 await delay(300);
 assert.equal(await evaluate("document.querySelector('.portal-nav [data-route=study]').getAnimations().length"),0);
 assert.deepEqual(exceptions,[]);
 console.log('Motion UI OK: menu indicator, skeletons, tween completion/interruption, reduced motion and no runtime errors');
} finally {
 await call('Emulation.setEmulatedMedia',{features:[]});
 ws.close();
}
