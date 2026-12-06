import test from 'node:test';
import assert from 'node:assert/strict';
import { EmployeeDirectory, employeeContacts, employeeSearchResults, matchingEmployee } from '../src/employee-directory.js';

const card = name => `<article class="person-card _small"><h4>${name}</h4><a href="/university/employee/abramova-marina-aleksandrovna">Подробнее</a></article>`;
const profile = `<div class="staff-detail-block__person-wrapper"><div class="staff-detail-block__person-item">
  <div class="ui-links"><span class="ui-links__label">Телефон</span><div class="ui-links__wrapper"><a href="tel:84995034775">8 (499)503-4775</a></div></div>
  <div class="ui-links"><span class="ui-links__label">E-mail</span><div class="ui-links__wrapper"><a href="tel:mabramova@fa.ru">mabramova@fa.ru</a></div></div>
  </div></div><div class="staff-detail-block__main">Other content</div>`;

test('employee directory reads labelled contacts despite incorrect mail link markup', () => {
  assert.deepEqual(employeeContacts(profile), { email: 'mabramova@fa.ru', phone: '8 (499)503-4775' });
  assert.equal(employeeSearchResults(card('Абрамова Марина Александровна'))[0].name, 'Абрамова Марина Александровна');
  assert.equal(matchingEmployee('Абрамова М. А.', 'Абрамова Марина Александровна'), true);
  assert.equal(matchingEmployee('Абрамова М.А.', 'Абрамова Марина Александровна'), true);
  assert.equal(matchingEmployee('Абрамова Мария Александровна', 'Абрамова Марина Александровна'), false);
});

test('employee directory accepts one matching person and caches its profile', async () => {
  const urls = [];
  const directory = new EmployeeDirectory(async url => {
    urls.push(String(url));
    return { ok: true, text: async () => String(url).includes('/ajax/') ? card('Абрамова Марина Александровна') : profile };
  });
  const first = await directory.lookup('Абрамова М. А.');
  assert.equal(first.email, 'mabramova@fa.ru');
  assert.equal(first.phone, '8 (499)503-4775');
  assert.equal(urls.length, 2);
  assert.equal((await directory.lookup('Абрамова М. А.')).url, first.url);
  assert.equal(urls.length, 2);
});

test('ambiguous people do not expose another person’s contacts', async () => {
  let requests = 0;
  const directory = new EmployeeDirectory(async () => {
    requests++;
    return { ok: true, text: async () => card('Абрамова Марина Александровна') + card('Абрамова Мария Александровна') };
  });
  assert.equal(await directory.lookup('Абрамова М. А.'), null);
  assert.equal(requests, 1);
});
