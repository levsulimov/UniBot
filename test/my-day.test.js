import test from 'node:test';
import assert from 'node:assert/strict';
import { dayLessons, dayComplete } from '../web/my-day.js';
test('my day retains every lesson of the selected day, including completed and simultaneous classes', () => {
 const a={date:'2026-09-29',beginLesson:'09:00',endLesson:'10:30'}, b={...a,beginLesson:'10:40',endLesson:'12:10'}, other={...a,date:'2026-09-30'}, subgroup={...a,subGroup:'2'};
 const source=[b,other,a,subgroup];
 assert.deepEqual(dayLessons(source,'2026-09-29'),[a,subgroup,b]);
 assert.deepEqual(source,[b,other,a,subgroup]);
 assert.deepEqual(dayLessons(source,'2026-09-28'),[]);
});
test('end-of-day screen appears only once every valid lesson has finished', () => {
 const lessons=[{date:'2026-09-29',beginLesson:'09:00',endLesson:'10:30'}, {date:'2026-09-29',beginLesson:'12:00',endLesson:'13:30'}];
 assert.equal(dayComplete(lessons,Date.parse('2026-09-29T10:45:00+03:00')),false);
 assert.equal(dayComplete(lessons,Date.parse('2026-09-29T13:29:59+03:00')),false);
 assert.equal(dayComplete(lessons,Date.parse('2026-09-29T13:30:00+03:00')),true);
 assert.equal(dayComplete([],Date.now()),false);
 assert.equal(dayComplete([{...lessons[0],endLesson:''}],Date.now()),false);
});
