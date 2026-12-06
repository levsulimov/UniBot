import test from 'node:test';
import assert from 'node:assert/strict';
import { createCampusRouter } from '../web/campus-routing.js';
test('a classroom with two doors cannot bridge otherwise disconnected corridors',()=>{
  const room=(id,access,doors)=>({id,key:`c1:1:${id}`,type:'room',door:[0,0],access,doors});
  const rooms=[room('A','west'),room('B','east'),room('shared','west',[{point:[1,0],access:'west'},{point:[9,0],access:'east'}])];
  const floor={id:'c1:1',rooms,navigation:{nodes:{west:[0,0],east:[10,0]},edges:[]}};
  const router=createCampusRouter({rooms,floors:new Map([[floor.id,floor]]),connections:[]});
  assert.ok(router.route('c1:1:A','c1:1:B').error);
  assert.equal(router.route('c1:1:shared','c1:1:B').error,undefined);
});
