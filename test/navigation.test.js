import test from 'node:test';
import assert from 'node:assert/strict';
import { lessonBuildings, buildingMapLinks } from '../src/navigation.js';

test('buildings group duplicate rooms, preserve source addresses and order by first lesson', () => {
  const lesson = { building: '  4-й Вешняковский проезд, 4  ', auditorium: 'В4/1515', date: '2026-09-22', beginLesson: '10:10' };
  const result = lessonBuildings([lesson, lesson, { ...lesson, auditorium: 'В4/2229' },
    { ...lesson, building: 'Ленинградский проспект, 49/2', date: '2026-09-21' },
    { ...lesson, building: null }, { ...lesson, building: 'Zoom 123' }, { ...lesson, building: 'Дистанционно' }]);
  assert.equal(result.buildings.length, 2);
  assert.equal(result.missing, 3);
  assert.equal(result.buildings[0].address, 'Ленинградский проспект, 49/2');
  assert.equal(result.buildings[1].address, 'Москва, 4-й Вешняковский проезд, 4к3');
  assert.deepEqual([...result.buildings[1].rooms], ['В4/1515', 'В4/2229']);
});

test('incomplete Veshnyakovsky address uses confirmed building 3 for search and route', () => {
  for (const address of ['4-й Вешняковский проезд, 4', 'Москва, 4-й Вешняковский проезд, д. 4',
    'Москва, 4-й Вешняковский проезд, 4к3']) {
    const links = buildingMapLinks(address);
    assert.equal(links.length, 2);
    assert.equal(new URL(links[0].url).searchParams.get('text'),
      'Москва, 4-й Вешняковский проезд, 4к3');
    assert.equal(new URL(links[1].url).searchParams.get('rtext'), '~Москва, 4-й Вешняковский проезд, 4к3');
  }
});

test('map links encode addresses and compound addresses do not choose a route destination', () => {
  const address = 'улица 1 & корпус 2';
  const links = buildingMapLinks(address);
  assert.equal(new URL(links[0].url).searchParams.get('text'), address);
  assert.equal(new URL(links[1].url).searchParams.get('rtext'), `~${address}`);
  assert.ok(links.every(link => new URL(link.url).hostname === 'yandex.ru'));
  assert.equal(buildingMapLinks('ул. Касаткина 15, строение 1; 17, строение 1').length, 1);
});

test('building numbers remain part of addresses and map destinations', () => {
  const addresses = ['4-й Вешняковский проезд, д. 4, корп. 1', '4-й Вешняковский проезд, д. 4, корп. 2'];
  const { buildings } = lessonBuildings(addresses.map(building => ({ building,
    auditorium: '101', date: '2026-09-22', beginLesson: '10:10' })));
  assert.deepEqual(buildings.map(b => b.address), addresses);
  for (const { address } of buildings) {
    const links = buildingMapLinks(address);
    assert.equal(new URL(links[0].url).searchParams.get('text'), address);
    assert.equal(new URL(links[1].url).searchParams.get('rtext'), `~${address}`);
  }
});
