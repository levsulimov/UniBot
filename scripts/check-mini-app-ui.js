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
  await call('Runtime.enable');
  await call('Network.enable');
  // The offline preview must work even when MAX Bridge cannot load.
  await call('Network.setBlockedURLs', { urls: ['https://st.max.ru/*'] });
  await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await call('Page.navigate', { url: 'http://127.0.0.1:3001/app/?section=calculator' });
  await wait(`document.getElementById('calculator') && !document.getElementById('calculator').hidden`);
  await evaluate(`localStorage.clear()`);
  await call('Page.reload');
  await wait(`document.getElementById('calculator') && !document.getElementById('calculator').hidden`);
  assert.equal(await evaluate(`document.querySelectorAll('#subjects input').length`), 11);
  await evaluate(`document.querySelector('#scores-form').requestSubmit()`);
  assert.equal(await evaluate(`document.querySelector('#subjects input').validity.valueMissing`), true);
  await evaluate(`document.querySelectorAll('#subjects input').forEach((input,i)=>input.value=i<3?[80,75,90][i]:''); document.querySelector('#scores-form').requestSubmit()`);
  await wait(`document.querySelectorAll('.program').length === 8`);
  assert.equal(await evaluate(`document.querySelector('.metric strong').textContent`), '245');
  assert.equal(await evaluate(`document.documentElement.scrollWidth <= innerWidth`), true);
  await evaluate(`document.getElementById('more').click()`);
  assert.equal(await evaluate(`document.querySelectorAll('.program').length`), 16);
  await evaluate(`document.querySelector('#filters select[name=campus]').value='moscow';document.querySelector('#filters select[name=campus]').dispatchEvent(new Event('change',{bubbles:true}))`);
  assert.equal(await evaluate(`[...document.querySelectorAll('.location')].every(n=>n.textContent.startsWith('Москва'))`), true);
  await evaluate(`document.querySelector('details').open=true;window.scrollTo(0,document.getElementById('results-section').offsetTop)`);
  const screenshot = await call('Page.captureScreenshot', { format: 'png' });
  writeFileSync('.tools/miniapp-mobile.png', Buffer.from(screenshot.data, 'base64'));
  await call('Page.reload');
  await wait(`document.querySelectorAll('.program').length > 0`);
  assert.equal(await evaluate(`document.querySelector('#filters select[name=campus]').value`), 'moscow');
  assert.equal(await evaluate(`document.querySelector('#subjects input').value`), '80');
  await evaluate(`document.getElementById('reset-filters').click()`);
  assert.equal(await evaluate(`document.querySelector('#filters select[name=campus]').value`), 'branches');
  await evaluate(`document.querySelectorAll('#subjects input').forEach((input,i)=>input.value=[0,9,10].includes(i)?80:'');document.querySelector('#scores-form').requestSubmit()`);
  assert.equal(await evaluate(`document.getElementById('empty').hidden`), false);
  await evaluate(`document.querySelector('#subjects input').value=101;document.querySelector('#scores-form').requestSubmit()`);
  assert.equal(await evaluate(`document.querySelector('#subjects input').validity.rangeOverflow`), true);
  await call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  assert.equal(await evaluate(`document.documentElement.scrollWidth <= innerWidth`), true);
  await call('Network.setBlockedURLs', { urls: ['https://st.max.ru/*', '*api/calculator/catalog*'] });
  await call('Page.reload');
  await wait(`document.getElementById('load-error') && !document.getElementById('load-error').hidden`);
  await call('Network.setBlockedURLs', { urls: ['https://st.max.ru/*'] });
  await evaluate(`document.getElementById('retry').click()`);
  await wait(`!document.getElementById('calculator').hidden`);
  // The career test must remain usable even if the catalog is unavailable.
  await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await evaluate(`document.getElementById('show-career').click();document.querySelector('#career-content .primary').click()`);
  await evaluate(`document.querySelector('#career-content form').requestSubmit()`);
  assert.equal(await evaluate(`document.querySelector('#career-content .career-eyebrow').textContent`), 'Ситуация 1 из 6');
  assert.equal(await evaluate(`document.querySelector('.career-second').hidden`), true);
  await evaluate(`document.querySelector('#career-content input[name=choice][value="0"]').click();document.querySelector('#career-content form').requestSubmit()`);
  assert.equal(await evaluate(`document.querySelector('.career-second').hidden`), false);
  assert.equal(await evaluate(`document.querySelector('#career-content .career-eyebrow').textContent`), 'Ситуация 1 из 6');
  const answer = `document.querySelector('#career-content input[name=choice][value="0"]').click();document.querySelector('#career-content input[name=decision][value="0"]').click();document.querySelector('#career-content input[name=interest][value="2"]').click();document.querySelector('#career-content form').requestSubmit()`;
  const resolveTie = `document.querySelector('#career-content input[name=final-role][value="0"]').click();document.querySelector('#career-content form').requestSubmit()`;
  await evaluate(answer);
  await call('Page.reload');
  await wait(`document.getElementById('show-career') && document.querySelector('#career-content form')`);
  await evaluate(`document.getElementById('show-career').click()`);
  assert.equal(await evaluate(`document.querySelector('#career-content .career-eyebrow').textContent`), 'Ситуация 2 из 6');
  await evaluate(`document.querySelector('#career-content .career-actions .secondary').click()`);
  assert.equal(await evaluate(`document.querySelector('#career-content input[name=choice]:checked').value`), '0');
  await evaluate(`document.querySelector('#career-content form').requestSubmit()`);
  await call('Network.setBlockedURLs', { urls: ['https://st.max.ru/*', '*api/calculator/catalog*'] });
  for (let i = 1; i < 6; i++) await evaluate(answer);
  await wait(`document.querySelector('#career-content input[name=final-role]')`);
  await call('Page.reload');
  await wait(`document.querySelector('#career-content input[name=final-role]')`);
  await evaluate(`document.getElementById('show-career').click()`);
  await evaluate(resolveTie);
  await wait(`document.querySelectorAll('.career-role').length === 1`);
  assert.equal(await evaluate(`document.querySelector('#career-content h2').textContent`), 'Твой профиль: Финансовый аналитик');
  await wait(`document.querySelector('.career-role .text-button')`);
  await call('Network.setBlockedURLs', { urls: ['https://st.max.ru/*'] });
  await evaluate(`document.querySelectorAll('.career-role .text-button').forEach(b=>b.click())`);
  await wait(`document.querySelectorAll('.career-role a').length > 0`);
  assert.equal(await evaluate(`document.documentElement.scrollWidth <= innerWidth`), true);
  await evaluate(`window.scrollTo(0,document.getElementById('career-page').offsetTop)`);
  const careerScreenshot = await call('Page.captureScreenshot', { format: 'png' });
  writeFileSync('.tools/career-mobile.png', Buffer.from(careerScreenshot.data, 'base64'));
  await call('Page.reload');
  await wait(`document.querySelectorAll('.career-role').length === 1`);
  await evaluate(`document.getElementById('show-career').click();document.querySelector('#career-content > .text-button').click()`);
  for (let i = 0; i < 6; i++) {
    await evaluate(`document.querySelector('#career-content input[name=interest][value="0"]').click();document.querySelector('#career-content form').requestSubmit()`);
  }
  await evaluate(resolveTie);
  assert.match(await evaluate(`document.querySelector('#career-content .career-lead').textContent`), /Ни один/);
  await evaluate(`document.querySelector('#career-content > .primary').click()`);
  assert.equal(await evaluate(`document.getElementById('career-page').hidden`), true);
  assert.equal(await evaluate(`document.querySelector('#subjects input').value`), '80');
  await evaluate(`document.getElementById('show-career').click();document.querySelector('.career-reset').open=true;document.querySelector('.career-reset button').click()`);
  assert.equal(await evaluate(`document.querySelector('#career-content input:checked')`), null);
  await evaluate(`window.scrollTo(0,document.getElementById('career-page').offsetTop)`);
  const caseScreenshot = await call('Page.captureScreenshot', { format: 'png' });
  writeFileSync('.tools/career-case-mobile.png', Buffer.from(caseScreenshot.data, 'base64'));
  for (let i = 0; i < 6; i++) {
    if (i === 4) {
      await evaluate(`document.querySelector('#career-content input[name=choice][value="1"]').click();document.querySelector('#career-content input[name=decision][value="1"]').click();document.querySelector('#career-content input[name=interest][value="2"]').click();document.querySelector('#career-content form').requestSubmit()`);
    } else await evaluate(answer);
  }
  assert.equal(await evaluate(`document.querySelectorAll('.career-role').length`), 1);
  assert.equal(await evaluate(`document.querySelector('#career-content h2').textContent`), 'Твой профиль: Исследователь данных');
  await call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  assert.equal(await evaluate(`document.documentElement.scrollWidth <= innerWidth`), true);
  assert.deepEqual(exceptions, []);
  console.log('UI OK: mobile/desktop, validation, calculation, filters, details, pagination, persistence, empty results and network retry');
  console.log('Career UI OK: required answers, resume, back, ties, catalog retry, results persistence, editing, no interest, calculator transition and reset');
} finally { ws.close(); }
