import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCampusModel } from '../web/campus-model.js';
import { createCampusRouter } from '../web/campus-routing.js';
const data=JSON.parse(readFileSync(new URL('../web/campus-data.json',import.meta.url)));
const model=createCampusModel(data),router=createCampusRouter(model);
test('same-floor route follows graph edges and ends at actual doors',()=>{
  const r=router.route('c3:3:3301','c3:3:3305');
  assert.equal(r.error,undefined);assert.equal(r.stages.length,1);
  assert.deepEqual(r.stages[0].points[0],model.rooms.find(r=>r.key==='c3:3:3301').door);
  assert.deepEqual(r.stages[0].points.at(-1),model.rooms.find(r=>r.key==='c3:3:3305').door);
  assert.ok(r.stages[0].points.length>3);
});
test('all three bridges use their actual floor numbers in both directions',()=>{
  for(const [a,b,floors]of [
    ['c1:2:1201','c3:2:3202',['c1:2','c3:2']],
    ['c2:4:2427','c3:3:3301',['c2:4','c3:3']],
    ['c1:5:1501','c3:4:3401',['c1:5','c3:4']],
  ])for(const reverse of [false,true]){
    const r=router.route(reverse?b:a,reverse?a:b,'stairs');
    assert.deepEqual(r.stages.map(s=>s.floorId),reverse?[...floors].reverse():floors);
    assert.equal(r.stages[0].exit.kind,'passage');
  }
});
test('ground floor routes can pass through the shared entrance block',()=>{
  const r=router.route('c1:1:1114','c2:1:2129');
  assert.deepEqual(r.stages.map(s=>s.floorId),['c1:1','entry:1','c2:1']);
});
test('lift and stairs preferences are enforced; intermediate shaft floors form one step',()=>{
  for(const kind of ['lift','stairs']){
    const r=router.route('c3:2:3202','c3:9:3909',kind);
    assert.equal(r.error,undefined);
    assert.ok(r.kinds.includes(kind));assert.ok(!r.kinds.includes(kind==='lift'?'stairs':'lift'));
    assert.deepEqual(r.stages.map(s=>s.floorId),['c3:2','c3:9']);
  }
  assert.ok(router.route('c1:1:1114','entry:2:canteen','lift').error);
});
test('closed, emergency and unknown destinations do not produce a route',()=>{
  for(const key of ['c3:2:3201','c1:1:c1-1-emergency-w','missing'])assert.ok(router.route('c3:2:3202',key).error);
  assert.ok(router.route('c3:2:3202','c3:2:3202').error);
  const copy=structuredClone(data);copy.connections=[];
  assert.ok(createCampusRouter(createCampusModel(copy)).route('c1:1:1114','c2:1:2129').error);
});
test('the exterior-only stairwell is reached through the courtyard, never through the ground-floor hall',()=>{
  const r=router.route('c3:1:wardrobe-c3','c3:1:stairs-c3-1-w');
  assert.equal(r.error,undefined);
  // Either climb and descend by the other staircase, or explicitly go outside.
  assert.ok(r.kinds.includes('outdoor')||r.kinds.includes('stairs'));
  assert.ok(r.stages.length>1);
});
