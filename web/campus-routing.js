// Route only over published corridor edges, room doors and explicit connections.
// Weights rank schematic paths; they are not metres or walking times.
export function createCampusRouter(model) {
  const nodes = new Map(), edges = new Map(), rooms = new Map(model.rooms.map(r => [r.key,r]));
  const local = (floorId,id) => `${floorId}|${id}`;
  function node(id,floorId,point) { nodes.set(id,{id,floorId,point}); edges.set(id,[]); return id; }
  function link(a,b,kind='walk',weight) {
    if (!nodes.has(a)||!nodes.has(b)) throw Error(`Missing route node: ${a} / ${b}`);
    const p=nodes.get(a).point,q=nodes.get(b).point;
    const cost=weight ?? Math.max(.001,Math.hypot(p[0]-q[0],p[1]-q[1])/100);
    edges.get(a).push({to:b,kind,cost});edges.get(b).push({to:a,kind,cost});
  }
  const doorIds = new Map();
  for (const floor of model.floors.values()) {
    for (const [id,p] of Object.entries(floor.navigation.nodes)) node(local(floor.id,id),floor.id,p);
    for (const [a,b] of floor.navigation.edges) link(local(floor.id,a),local(floor.id,b));
    for (const room of floor.rooms) {
      if (room.routable===false || room.type==='emergency') continue;
      const ids=(room.doors || [{point:room.door,access:room.access}]).map((door,i)=>{
        const id=node(`${room.key}|door:${i}`,floor.id,door.point);
        link(id,local(floor.id,door.access)); return id;
      });
      doorIds.set(room.key,ids);
      // Do not join multiple doors through a classroom: it is not a corridor.
    }
  }
  const endpoint = end => end.nodeId ? local(end.floorId,end.nodeId) : doorIds.get(`${end.floorId}:${end.roomId}`)?.[0];
  for (const c of model.connections) {
    if (c.closed) continue;
    link(endpoint(c.from),endpoint(c.to),c.kind,{passage:1,stairs:4,lift:3,outdoor:10}[c.kind]);
  }
  function route(fromKey,toKey,mode='auto') {
    if (!['auto','stairs','lift'].includes(mode)) return {error:'Выбери способ перехода между этажами.'};
    if (!doorIds.has(fromKey)||!doorIds.has(toKey)) return {error:'Проход к выбранному помещению недоступен на плане.'};
    if (fromKey===toKey) return {error:'Ты уже в выбранном помещении. Укажи другую точку.'};
    const targets=new Set(doorIds.get(toKey)), distance=new Map(), previous=new Map(), visited=new Set();
    // Virtual endpoints connect only their own doors for this query.
    for (const id of doorIds.get(fromKey)) distance.set(id,0);
    let finish;
    while (true) {
      let current, best=Infinity;
      for (const [id,d] of distance) if (!visited.has(id)&&d<best) {current=id;best=d;}
      if (!current) break;
      if (targets.has(current)) {finish=current;break;}
      visited.add(current);
      for (const edge of edges.get(current)) {
        if ((mode==='stairs'&&edge.kind==='lift')||(mode==='lift'&&edge.kind==='stairs')) continue;
        const next=best+edge.cost;
        if (next<(distance.get(edge.to)??Infinity)) {distance.set(edge.to,next);previous.set(edge.to,{from:current,kind:edge.kind});}
      }
    }
    if (!finish) return {error:mode==='lift'?'Путь с лифтом без лестниц не найден. Попробуй другой способ.':'Между этими точками нет подтверждённого прохода на плане.'};
    const path=[finish], kinds=[];
    while(previous.has(path[0])) {const p=previous.get(path[0]);path.unshift(p.from);kinds.unshift(p.kind);}
    const stages=[];let stage={floorId:nodes.get(path[0]).floorId,points:[nodes.get(path[0]).point]};
    for(let i=0;i<kinds.length;i++) {
      let next=nodes.get(path[i+1]);
      if(next.floorId===stage.floorId) {stage.points.push(next.point);continue;}
      const kind=kinds[i];
      // Stay in the same stairwell / lift shaft across intermediate floors.
      if(kind==='stairs'||kind==='lift') while(kinds[i+1]===kind) {i++;next=nodes.get(path[i+1]);}
      stage.exit={kind,toFloorId:next.floorId};stages.push(stage);
      stage={floorId:next.floorId,points:[next.point]};
    }
    stages.push(stage);
    return {from:rooms.get(fromKey),to:rooms.get(toKey),mode,stages,path:path.map(id=>nodes.get(id)),kinds};
  }
  return {route};
}

export function floorTitle(model,id) {
  const f=model.floors.get(id);
  return `${model.buildings.find(b=>b.id===f.buildingId).name} · ${f.number} этаж`;
}
export function routeInstruction(model,stage) {
  const exit=stage.exit;
  if(!exit)return 'Дойди по линии до двери выбранного помещения.';
  const target=floorTitle(model,exit.toFloorId);
  if(exit.kind==='stairs')return `По лестнице → ${target}`;
  if(exit.kind==='lift')return `На лифте → ${target}`;
  if(exit.kind==='outdoor')return `Выйди во внутренний двор и пройди ко входу → ${target}`;
  return `Через переход → ${target}`;
}
