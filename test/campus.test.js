import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCampusModel, floorBounds, lessonRoomMatch } from '../web/campus-model.js';
const data = JSON.parse(readFileSync(new URL('../web/campus-data.json',import.meta.url)));
const model = createCampusModel(data);
test('schedule room links resolve campus prefixes and exact numbers without guessing ambiguous or foreign rooms',()=>{
  const building='Москва, 4-й Вешняковский проезд, 4к3';
  assert.equal(lessonRoomMatch(model,{building,auditorium:'В4/1515'}).rooms[0].key,'c1:5:1515');
  assert.equal(lessonRoomMatch(model,{auditorium:'В4/3301'}).rooms[0].key,'c3:3:3301');
  assert.equal(lessonRoomMatch(model,{building,auditorium:'3510'}).rooms.length,2);
  for (const auditorium of ['2227_ОВП', 'В4/2227_ОВП', 'ауд. 2227_ОВП', '2227-ОВП', '2227 ОВП', '2227(ОВП)', '2227ОВП']) {
    const match = lessonRoomMatch(model, { building, auditorium });
    assert.equal(match.query, '2227');
    assert.equal(match.rooms.length, 1);
    assert.equal(match.rooms[0].key, 'c2:2:2227');
  }
  assert.equal(lessonRoomMatch(model, { building, auditorium: '3510_ОВП' }).rooms.length, 2);
  assert.equal(lessonRoomMatch(model, { building, auditorium: '22270_ОВП' }).rooms.length, 0);
  for (const auditorium of ['В4/ауд.3204(кк)', 'B4/ауд.3204(кк)', 'ауд. В4/ауд. 3204 (кк)', 'В4/аудитория № 3204_КК']) {
    const match = lessonRoomMatch(model, { auditorium });
    assert.equal(match.query, '3204');
    assert.equal(match.rooms.length, 1);
    assert.equal(match.rooms[0].key, 'c3:2:3204');
  }
  assert.equal(lessonRoomMatch(model, { building: 'Ленинградский проспект, 49', auditorium: 'В4/ауд.3204(кк)' }).rooms.length, 0);
  assert.equal(lessonRoomMatch(model, { auditorium: 'В4/ауд.3601-а' }).rooms[0].floor, 6);
  assert.equal(lessonRoomMatch(model,{building,auditorium:'3601'}).rooms[0].floor,6);
  assert.equal(lessonRoomMatch(model,{building,auditorium:'3601-а'}).rooms[0].floor,6);
  assert.equal(lessonRoomMatch(model,{building,auditorium:'301'}).rooms.length,0);
  assert.equal(lessonRoomMatch(model,{building:'Ленинградский проспект, 49',auditorium:'3301'}).rooms.length,0);
  assert.equal(lessonRoomMatch(model,{auditorium:'3301'}).rooms.length,0);
});
test('all 21 floor plans have unique room identities, bounded geometry and valid navigation references',()=>{
  assert.equal(data.floors.length,21);
  assert.equal(new Set(model.rooms.map(r=>r.key)).size,320);
  for(const floor of data.floors){
    const b=floorBounds(floor),nodes=floor.navigation.nodes;
    assert.ok(b.w>0&&b.h>0);
    for(const [a,z] of floor.navigation.edges){assert.ok(nodes[a],`${floor.id}:${a}`);assert.ok(nodes[z],`${floor.id}:${z}`);}
    for(const room of floor.rooms){
      assert.ok(nodes[room.access],`${room.key}: access`);
      for(const door of room.doors||[])assert.ok(nodes[door.access],`${room.key}: additional door`);
      assert.ok(room.rect.every(Number.isFinite));
    }
  }
  for(const connection of data.connections)for(const end of [connection.from,connection.to]){
    const floor=model.floors.get(end.floorId);
    assert.ok(end.nodeId?floor.navigation.nodes[end.nodeId]:floor.rooms.some(r=>r.id===end.roomId));
  }
});
test('room search distinguishes duplicate numbers, upper amphitheatre entrances and unknown rooms',()=>{
  const laboratories=model.search('3510'); assert.equal(laboratories.length,2);assert.notEqual(laboratories[0].key,laboratories[1].key);
  assert.ok(model.search('3601').some(r=>r.floor===7));
  assert.equal(model.search('99999').length,0);
  assert.equal(model.search('МЕДИАТЕКА')[0].label,'2132');
  assert.equal(model.rooms.find(r=>r.key==='c3:2:3201').routable,false);
});
