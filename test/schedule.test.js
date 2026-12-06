import test from 'node:test';
import assert from 'node:assert/strict';
import { ScheduleClient, schedulePages, shiftDay, validDate } from '../src/schedule.js';

const lesson = { date: '2026-09-21', beginLesson: '10:10', endLesson: '11:40',
  discipline: 'Базы данных', lecturer: 'Преподаватель', auditorium: '1515', building: 'Корпус 4' };
const group = { type: 'group', id: '164562', label: 'ПИ25-2' };
function client(responses) {
  const urls = [];
  return { urls, api: new ScheduleClient(async (url, options) => {
    urls.push(url);
    assert.ok(options.signal instanceof AbortSignal);
    return { ok: true, json: async () => responses.shift() };
  }) };
}

test('exact group match, encoded search, one-day query, sorted and cancelled lessons filtered', async () => {
  const { api, urls } = client([[{ ...group, id: '1', label: 'ПИ25-2в' }, group], [lesson,
    { ...lesson, beginLesson: '08:30' }, { ...lesson, deletion_mark: 1 }, { ...lesson, date: '2026-09-22' }]]);
  const result = await api.load('пи25-2', '2026-09-21');
  assert.equal(result.group, 'ПИ25-2');
  assert.equal(result.lessons.length, 2);
  assert.equal(result.lessons[0].beginLesson, '08:30');
  assert.equal(urls[0].searchParams.get('term'), 'пи25-2');
  assert.equal(urls[1].pathname, '/api/schedule/group/164562');
  assert.equal(urls[1].searchParams.get('start'), '2026.09.21');
  assert.equal(urls[1].searchParams.get('finish'), '2026.09.21');
});

test('partial and ambiguous names never silently select another group', async () => {
  for (const groups of [[{ ...group, label: 'ПИ25-2в' }], [group, { ...group, id: '2' }], []]) {
    const { api, urls } = client([groups]);
    assert.equal((await api.load('ПИ25-2', '2026-09-21')).found, false);
    assert.equal(urls.length, 1);
  }
});

test('navigation date range includes later days and rejects invalid ranges', async () => {
  const { api, urls } = client([[group], [lesson, { ...lesson, date: '2026-09-30' },
    { ...lesson, date: '2026-10-05' }, { ...lesson, deletion_mark: 1 }]]);
  const result = await api.load('ПИ25-2', '2026-09-21', '2026-10-04');
  assert.equal(result.lessons.length, 2);
  assert.equal(urls[1].searchParams.get('finish'), '2026.10.04');
  await assert.rejects(api.load('ПИ25-2', '2026-09-21', '2026-09-20'));
  await assert.rejects(api.load('ПИ25-2', '2026-09-21', '2026-12-01'));
});

test('HTTP errors, malformed responses and network errors reject instead of showing an empty day', async () => {
  for (const fetcher of [async () => ({ ok: false, status: 503 }),
    async () => ({ ok: true, json: async () => ({ error: 'failure' }) }),
    async () => { throw new Error('network'); }]) {
    await assert.rejects(new ScheduleClient(fetcher).load('ПИ25-2', '2026-09-21'));
  }
  await assert.rejects(client([[group], [{}]]).api.load('ПИ25-2', '2026-09-21'));
});

test('empty days, lesson fields and long pages fit MAX without dropping content', () => {
  assert.match(schedulePages(group.label, lesson.date, [])[0], /занятий нет/);
  const pages = schedulePages(group.label, lesson.date, [{ ...lesson, note: 'X'.repeat(12000) }]);
  assert.ok(pages.length > 1);
  assert.ok(pages.every(page => page.length <= 4000));
  assert.equal(pages.join('').match(/X/g).length, 12000);
  assert.match(pages[0], /10:10–11:40 · Базы данных/);
  assert.match(pages[0], /Аудитория: 1515/);
});

test('date validation and navigation across month/year boundaries', () => {
  assert.equal(validDate('2026-02-30'), false);
  assert.equal(validDate('invalid'), false);
  assert.equal(shiftDay('2026-12-31', 1), '2027-01-01');
  assert.equal(shiftDay('2026-03-01', -1), '2026-02-28');
});
