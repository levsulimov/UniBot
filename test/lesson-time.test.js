import test from 'node:test';
import assert from 'node:assert/strict';
import { isLessonCurrent } from '../web/lesson-time.js';

test('current lesson uses Moscow date and inclusive start, exclusive end', () => {
  const active = time => isLessonCurrent('2026-09-29', '09:00', '10:30', new Date(time));
  assert.equal(active('2026-09-29T05:59:59Z'), false);
  assert.equal(active('2026-09-29T06:00:00Z'), true);
  assert.equal(active('2026-09-29T07:29:59Z'), true);
  assert.equal(active('2026-09-29T07:30:00Z'), false);
  assert.equal(active('2026-09-28T06:30:00Z'), false);
  assert.equal(isLessonCurrent('2026-09-29', '00:00', '01:00', new Date('2026-09-28T21:30:00Z')), true);
});
test('missing, malformed or reversed lesson times never highlight', () => {
  const now = new Date('2026-09-29T06:30:00Z');
  for (const [begin, end] of [['', '10:30'], ['09:00', ''], ['09:00', '25:00'], ['09:99', '10:30'], ['10:30', '09:00'], ['09:00', '09:00']]) {
    assert.equal(isLessonCurrent('2026-09-29', begin, end, now), false);
  }
});
