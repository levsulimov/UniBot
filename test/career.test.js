import test from 'node:test';
import assert from 'node:assert/strict';
import { roles, situations, validAnswers, summarize, finalists, suggestedPrograms } from '../web/career-data.js';
import { loadContent } from '../src/content.js';

test('all roles have equal opportunities and reference actual catalog directions', () => {
  const opportunities = Object.fromEntries(Object.keys(roles).map(id => [id, 0]));
  for (const situation of situations) {
    assert.equal(new Set(situation.options.map(o => o.role)).size, 3);
    assert.ok(situation.facts.length >= 3 && situation.twist && situation.mission);
    [...situation.options, ...situation.decisions].forEach(option => { assert.ok(roles[option.role]); opportunities[option.role]++; });
  }
  assert.deepEqual(Object.values(opportunities), [6, 6, 6, 6, 6, 6]);
  const programs = loadContent().applicants.programs.items;
  for (const id of Object.keys(roles)) {
    assert.equal(suggestedPrograms(programs, id).length, roles[id].codes.length);
  }
});

test('result counts choices separately from interest and retains exact ties', () => {
  const answers = situations.map(() => ({ choice: 0, decision: 0, interest: 2 }));
  const rows = summarize(answers);
  assert.equal(rows.reduce((sum, row) => sum + row.choices, 0), 12);
  assert.equal(rows.length, 6);
  assert.ok(rows.every(row => row.choices === 2 && row.interest === 4 && row.evidence.length === 1));
  assert.equal(finalists(answers).length, 6);
  answers[1].interest = 0;
  assert.equal(summarize(answers).at(-1).id, 'data');
  answers[4] = { choice: 1, decision: 1, interest: 0 };
  assert.equal(summarize(answers)[0].id, 'data');
  assert.equal(summarize(answers)[0].choices, 4);
  assert.deepEqual(finalists(answers).map(row => row.id), ['data']);
});

test('incomplete or corrupt saved answers cannot produce a result', () => {
  const draft = situations.map(() => null);
  assert.equal(validAnswers(draft), true);
  assert.throws(() => summarize(draft));
  for (const invalid of [null, [], [{ choice: 0, interest: 2 }],
    situations.map(() => ({ choice: 99, decision: 0, interest: 2 })),
    situations.map(() => ({ choice: 0, decision: 0, interest: -1 })),
    situations.map(() => ({ choice: '0', decision: 0, interest: 2 })),
    situations.map(() => ({ choice: 0, decision: 3, interest: 2 })),
    situations.map(() => ({ choice: 0, interest: 2 }))]) {
    assert.equal(validAnswers(invalid), false);
    assert.throws(() => summarize(invalid));
  }
  assert.ok(summarize(situations.map(() => ({ choice: 0, decision: 0, interest: 0 }))).every(r => r.interest === 0));
});
