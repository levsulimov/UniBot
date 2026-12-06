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
  await call('Network.setBlockedURLs', { urls: ['https://st.max.ru/*'] });
  await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await call('Page.navigate', { url: 'http://127.0.0.1:3001/app/' });
  await wait(`document.querySelector('[data-page=home]') && !document.querySelector('[data-page=home]').hidden`);
  await wait(`getComputedStyle(document.querySelector('.app-splash')).visibility === 'hidden' || getComputedStyle(document.querySelector('.app-splash')).display === 'none'`);
  await evaluate(`localStorage.removeItem('unibot-group-v1')`);
  const route = async name => {
    await evaluate(`document.querySelector('[data-route="${name}"]').click()`);
    await wait(`new URL(location.href).searchParams.get('section') === '${name}'`);
    assert.equal(await evaluate(`document.querySelectorAll('[data-page]:not([hidden])').length`), 1);
    assert.equal(await evaluate(`document.documentElement.scrollWidth <= innerWidth`), true);
  };
  const shot = async path => {
    const screenshot = await call('Page.captureScreenshot', { format: 'png' });
    writeFileSync(path, Buffer.from(screenshot.data, 'base64'));
  };
  await shot('.tools/portal-mobile.png');
  await call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 980, deviceScaleFactor: 1, mobile: false });
  await shot('.tools/portal-desktop.png');
  await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await route('admission');
  await route('programs');
  await wait(`document.querySelectorAll('#program-list .program').length === 12`);
  await evaluate(`document.querySelector('#program-search input').value='НЕСУЩЕСТВУЮЩАЯ ПРОГРАММА';document.querySelector('#program-search input').dispatchEvent(new Event('input',{bubbles:true}))`);
  assert.equal(await evaluate(`document.querySelectorAll('#program-list .program').length`), 0);
  await evaluate(`document.querySelector('#program-search input').value='';document.querySelector('#program-search input').dispatchEvent(new Event('input',{bubbles:true}));document.getElementById('catalog-more').click()`);
  assert.equal(await evaluate(`document.querySelectorAll('#program-list .program').length`), 24);
  await evaluate(`document.querySelector('#program-list details').open=true`);
  assert.ok(await evaluate(`document.querySelector('#program-list a').href.startsWith('https://www.fa.ru/')`));
  for (const name of ['dates', 'dormitories', 'scholarships', 'process', 'events']) {
    await route(name);
    await wait(`document.querySelector('#article-body .article-source')`);
    assert.ok(await evaluate(`document.querySelector('#article-body a').href.startsWith('https://www.fa.ru/')`));
    if (name === 'events') assert.ok(await evaluate(`document.querySelector('#article-body .empty') !== null`));
    else {
      await evaluate(`document.querySelector('#article-body details').open=true`);
      assert.ok(await evaluate(`document.querySelector('#article-body .article-copy').textContent.length > 0`));
    }
  }
  await route('schedule');
  await evaluate(`
    window.realFetch = window.fetch;
    window.scheduleFail = false;
    window.fetch = async (url, options) => {
      if (!String(url).startsWith('/api/app/schedule')) return window.realFetch(url, options);
      if (window.scheduleFail) return new Response(JSON.stringify({error:'РУЗ временно недоступен'}),{status:503});
      const params = new URL(url,location.origin).searchParams;
      if(params.get('group')==='missing')return new Response(JSON.stringify({found:false,suggestions:['ПИ25-2']}));
      const lesson = { date:params.get('date'),beginLesson:'09:00',endLesson:'10:30',discipline:'Анализ данных',kindOfWork:'Практика',building:'Москва, 4-й Вешняковский проезд, 4к3',auditorium:window.testAuditorium || 'В4/3301' };
      return new Response(JSON.stringify({found:true,group:params.get('group'),lessons:[lesson],finish:params.get('date'),missing:1,buildings:[{address:lesson.building,rooms:['101'],next:lesson,links:[{text:'Построить маршрут',url:'https://yandex.ru/maps/?text=test'}]}]}));
    };
    document.querySelector('#schedule-form input[name=group]').value='ПИ25-2';
    document.querySelector('#schedule-form').requestSubmit();
  `);
  await wait(`document.querySelector('#schedule-results .lesson')`);
  assert.match(await evaluate(`document.querySelector('#schedule-results').textContent`), /Анализ данных/);
  assert.equal(await evaluate(`localStorage.getItem('unibot-group-v1')`), 'ПИ25-2');
  const oldDate = await evaluate(`document.querySelector('#schedule-form input[name=date]').value`);
  await evaluate(`document.getElementById('next-day').click()`);
  await wait(`document.querySelector('#schedule-results .lesson')`);
  assert.notEqual(await evaluate(`document.querySelector('#schedule-form input[name=date]').value`), oldDate);
  await shot('.tools/portal-schedule.png');
  await evaluate(`document.querySelector('.lesson-map-button').click()`);
  await wait(`document.querySelector('#campus-plan .is-selected')?.dataset.room === 'c3:3:3301'`);
  assert.equal(await evaluate(`new URL(location.href).searchParams.get('section')`),'navigation');
  assert.equal(await evaluate(`document.getElementById('campus-floor-name').textContent`),'Корпус 3 · 3 этаж');
  await route('schedule');
  await evaluate(`window.testAuditorium='В4/3510';document.querySelector('#schedule-form').requestSubmit()`);
  await wait(`document.querySelector('.lesson-map-button')`);
  await evaluate(`document.querySelector('.lesson-map-button').click()`);
  await wait(`!document.getElementById('campus-search-results').hidden && document.querySelectorAll('#campus-search-results button').length === 2`);
  await route('schedule');
  await evaluate(`window.testAuditorium='99999';document.querySelector('#schedule-form').requestSubmit()`);
  await wait(`document.querySelector('.lesson-map-button')`);
  await evaluate(`document.querySelector('.lesson-map-button').click()`);
  await wait(`!document.getElementById('campus-search-results').hidden && document.getElementById('campus-search-results').textContent.includes('пока не найдена')`);
  assert.equal(await evaluate(`document.querySelector('#campus-plan .is-selected')`),null);
  await route('schedule');
  await evaluate(`window.testAuditorium=undefined`);
  await evaluate(`window.scheduleFail=true;document.querySelector('#schedule-form').requestSubmit()`);
  await wait(`document.querySelector('#schedule-results .error')`);
  await evaluate(`window.scheduleFail=false;document.querySelector('#schedule-results button').click()`);
  await wait(`document.querySelector('#schedule-results .lesson')`);
  await evaluate(`document.querySelector('#schedule-form input[name=group]').value='missing';document.querySelector('#schedule-form').requestSubmit()`);
  await wait(`document.querySelector('#schedule-results .suggestion')`);
  await evaluate(`document.querySelector('#schedule-results .suggestion').click()`);
  await wait(`document.querySelector('#schedule-results .lesson')`);
  await route('navigation');
  await wait(`document.querySelector('#campus-plan [data-room]')`);
  assert.equal(await evaluate(`document.querySelectorAll('#campus-floors button').length`),9);
  await evaluate(`document.querySelector('[data-campus-building="c2"]').click()`);
  await wait(`document.getElementById('campus-floor-name').textContent === 'Корпус 2 · 1 этаж'`);
  assert.equal(await evaluate(`document.querySelectorAll('#campus-floors button').length`),5);
  await evaluate(`document.getElementById('campus-search').value='3510';document.getElementById('campus-search').dispatchEvent(new Event('input'))`);
  assert.equal(await evaluate(`document.querySelectorAll('#campus-search-results button').length`),2);
  await evaluate(`document.querySelector('#campus-search-results button').click()`);
  await wait(`document.querySelector('#campus-plan .is-selected')`);
  assert.equal(await evaluate(`document.getElementById('campus-floor-name').textContent`),'Корпус 3 · 5 этаж');
  const beforeZoom=await evaluate(`document.getElementById('campus-plan').getAttribute('viewBox')`);
  await evaluate(`document.getElementById('campus-zoom-in').click()`);
  assert.notEqual(await evaluate(`document.getElementById('campus-plan').getAttribute('viewBox')`),beforeZoom);
  await evaluate(`document.getElementById('campus-fit').click();document.getElementById('campus-expand').click()`);
  assert.equal(await evaluate(`document.getElementById('campus-atlas').classList.contains('is-expanded')`),true);
  await evaluate(`document.getElementById('campus-expand').click();document.querySelector('.campus-schedule').open=true`);
  await delay(100);
  const targetRoom = await evaluate(`(()=>{const r=document.querySelector('[data-room="c3:5:3505"] .room-shape').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
  await call('Input.dispatchMouseEvent',{type:'mousePressed',...targetRoom,button:'left',clickCount:1});
  await call('Input.dispatchMouseEvent',{type:'mouseReleased',...targetRoom,button:'left',clickCount:1});
  assert.equal(await evaluate(`document.querySelector('#campus-plan .is-selected').dataset.room`),'c3:5:3505');
  const preDrag = await evaluate(`document.getElementById('campus-plan').getAttribute('viewBox')`);
  await call('Input.dispatchMouseEvent',{type:'mousePressed',...targetRoom,button:'left',clickCount:1});
  await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:targetRoom.x-35,y:targetRoom.y+20,buttons:1});
  await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:targetRoom.x-35,y:targetRoom.y+20,button:'left',clickCount:1});
  assert.notEqual(await evaluate(`document.getElementById('campus-plan').getAttribute('viewBox')`),preDrag);
  await evaluate(`document.getElementById('campus-fit').click();document.querySelector('#campus-room-detail button').click()`);
  await shot('.tools/portal-campus-map.png');
  await evaluate(`document.querySelector('#map-form').requestSubmit()`);
  await wait(`document.querySelector('.building-card')`);
  assert.match(await evaluate(`document.querySelector('.building-card').textContent`), /4к3/);
  await evaluate(`document.querySelector('.building-card button').click()`);
  assert.equal(await evaluate(`document.querySelector('[data-campus-building="c3"]').getAttribute('aria-pressed')`), 'true');
  assert.equal(await evaluate(`document.documentElement.scrollWidth <= innerWidth`), true);
  await route('career');
  await route('calculator');
  await route('home');
  await call('Page.reload');
  await wait(`document.getElementById('home-group')?.textContent.includes('ПИ25-2')`);
  await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  await delay(200); // Let theme transitions settle before visual capture.
  await shot('.tools/portal-dark.png');
  await call('Emulation.setDeviceMetricsOverride', { width: 320, height: 740, deviceScaleFactor: 1, mobile: true });
  assert.equal(await evaluate(`document.documentElement.scrollWidth <= innerWidth`), true);
  await route('study');
  assert.equal(await evaluate(`document.documentElement.scrollWidth <= innerWidth`), true);
  await route('navigation');
  assert.equal(await evaluate(`document.documentElement.scrollWidth <= innerWidth`), true);
  await wait(`document.querySelector('#campus-plan [data-room]')`);
  await shot('.tools/campus-dark-320.png');
  await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await call('Emulation.setDeviceMetricsOverride', { width:1280,height:980,deviceScaleFactor:1,mobile:false });
  for(const [building,count] of [['c1',5],['c2',5],['c3',9]]) {
    await evaluate(`document.querySelector('[data-campus-building="${building}"]').click()`);
    await wait(`document.querySelector('[data-campus-building="${building}"]').getAttribute('aria-pressed') === 'true'`);
    for(let floor=1;floor<=count;floor++) {
      await evaluate(`document.querySelector('[data-campus-floor="${floor}"]').click()`);
      await wait(`document.getElementById('campus-floor-name').textContent === 'Корпус ${building.slice(1)} · ${floor} этаж'`);
      assert.ok(await evaluate(`document.querySelectorAll('#campus-plan [data-room]').length > 0`));
    }
  }
  await evaluate(`document.querySelector('[data-campus-floor="2"]').click()`);
  await wait(`document.getElementById('campus-floor-name').textContent === 'Корпус 3 · 2 этаж'`);
  await shot('.tools/campus-desktop.png');
  await evaluate(`document.getElementById('campus-route-open').click()`);
  for(const [field,query]of [['from','2427'],['to','3301']]){
    await evaluate(`(()=>{const n=document.getElementById('campus-route-${field}');n.value='${query}';n.dispatchEvent(new Event('input'));document.querySelector('#campus-route-${field}-results button').click();})()`);
  }
  await evaluate(`document.getElementById('campus-route-mode').value='stairs';document.getElementById('campus-route-build').click()`);
  await wait(`document.querySelector('.navigator-path') && document.getElementById('campus-floor-name').textContent === 'Корпус 2 · 4 этаж'`);
  assert.match(await evaluate(`document.getElementById('campus-route-dock').textContent`),/Корпус 3 · 3 этаж/);
  await evaluate(`document.getElementById('campus-route-next').click()`);
  await wait(`document.getElementById('campus-floor-name').textContent === 'Корпус 3 · 3 этаж'`);
  assert.ok(await evaluate(`document.querySelectorAll('.navigator-path').length > 0`));
  await shot('.tools/campus-navigator-desktop.png');
  await call('Emulation.setDeviceMetricsOverride',{width:320,height:740,deviceScaleFactor:1,mobile:true});
  await delay(100);
  assert.equal(await evaluate(`document.documentElement.scrollWidth <= innerWidth`),true);
  await shot('.tools/campus-navigator-mobile.png');
  await evaluate(`document.getElementById('campus-route-open').click();document.getElementById('campus-route-from').value='99999';document.getElementById('campus-route-from').dispatchEvent(new Event('input'))`);
  assert.equal(await evaluate(`document.querySelector('.navigator-path') === null`),true);
  await evaluate(`document.getElementById('campus-route-build').click()`);
  assert.ok(await evaluate(`document.getElementById('campus-route-error').textContent.length > 0`));
  assert.deepEqual(exceptions, []);
  console.log('Portal UI OK: home, all sections, catalog search/pagination, sources, schedule with mocked RUZ, retry, suggestions, maps, saved group, 320/390/1280px and dark mode');
} finally { ws.close(); }
