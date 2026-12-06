import { createCampusModel, floorBounds, lessonRoomMatch } from './campus-model.js';
import { createCampusNavigator } from './campus-navigator.js';
import { floorTitle } from './campus-routing.js';
import { animate, tween } from './motion.js';
const NS = 'http://www.w3.org/2000/svg';
function shape(tag, attrs = {}, text) {
  const n = document.createElementNS(NS, tag);
  for (const [k,v] of Object.entries(attrs)) n.setAttribute(k,v);
  if (text !== undefined) n.textContent = text;
  return n;
}
function button(text, action) {
  const n = document.createElement('button'); n.type = 'button'; n.textContent = text; n.onclick = action; return n;
}
export function createCampusMap(root = document) {
  const $ = id => root.getElementById(id), svg = $('campus-plan'), atlas = $('campus-atlas');
  let model, loading, navigator, building = 'c3', number = 2, floor, view, fitted, selected, rotated = false;
  const remembered = { c1: 1, c2: 1, c3: 2, entry: 1 }, pointers = new Map();
  let gesture, origin, moved = false;
  let lessonRequest = 0;
  let stopCamera;
  const point = p => rotated ? [p[1],floor.width-p[0]] : p;
  const points = list => list.map(p => point(p).join(',')).join(' ');
  const update = () => svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`);
  function fit() { stopCamera?.(); if (fitted) { view = { ...fitted }; update(); } }
  function zoom(factor, anchor) {
    stopCamera?.();
    if (!view) return;
    const w = Math.min(fitted.w*1.5, Math.max(fitted.w/8, view.w*factor)), ratio = w/view.w;
    const c = anchor || [view.x+view.w/2,view.y+view.h/2];
    view = { x:c[0]-(c[0]-view.x)*ratio, y:c[1]-(c[1]-view.y)*ratio, w, h:view.h*ratio }; update();
  }
  function screenPoint(x,y) {
    const m = svg.getScreenCTM(); if (!m) return [0,0];
    const p = new DOMPoint(x,y).matrixTransform(m.inverse()); return [p.x,p.y];
  }
  function choose(room, focus = false) {
    selected = room.key;
    svg.querySelectorAll('[data-room]').forEach(n => { const active = n.dataset.room === selected; n.classList.toggle('is-selected',active); n.setAttribute('aria-pressed',String(active)); });
    const text = document.createElement('div'), title = document.createElement('strong'), meta = document.createElement('span');
    title.textContent = room.mapSubtitle ? `${room.label} · ${room.mapSubtitle}` : room.name || (room.purpose ? `${room.label} · ${room.purpose}` : /^\d/.test(room.label) ? `Аудитория ${room.label}` : room.label);
    meta.textContent = `${floorTitle(model,floor.id)}${room.routable === false ? ' · проход недоступен' : ''}`;
    text.append(title,meta);
    const close = button('×', () => { $('campus-room-detail').hidden = true; selected = null; svg.querySelectorAll('.is-selected').forEach(n => { n.classList.remove('is-selected'); n.setAttribute('aria-pressed','false'); }); });
    close.setAttribute('aria-label','Закрыть карточку помещения');
    $('campus-room-detail').replaceChildren(text,close); $('campus-room-detail').hidden = false;
    if(room.routable!==false&&room.type!=='emergency') {
      const actions=document.createElement('div');actions.className='room-route-actions';
      actions.append(button('Отсюда',()=>navigator.setEndpoint('from',room)),button('Сюда',()=>navigator.setEndpoint('to',room)));
      $('campus-room-detail').append(actions);
    }
    if (focus) {
      const [x,y] = point(room.point), w = Math.max(rotated ? room.rect[3] : room.rect[2],240)*2.4, h = w*fitted.h/fitted.w;
      stopCamera?.();
      const from = { ...view }, to = {x:x-w/2,y:y-h/2,w,h};
      stopCamera = tween(0, 1, t => {
        view = Object.fromEntries(Object.keys(to).map(key => [key, from[key] + (to[key] - from[key]) * t])); update();
      });
    }
  }
  function draw() {
    floor = model.floor(building,number); if (!floor) return;
    const b = floorBounds(floor);
    rotated = b.w > b.h && svg.clientHeight > svg.clientWidth;
    fitted = rotated ? {x:b.y,y:floor.width-b.x-b.w,w:b.h,h:b.w} : b;
    svg.replaceChildren(); svg.setAttribute('aria-label',`${floorTitle(model,floor.id)}. Аудитории и помещения`);
    if (floor.outline) svg.append(shape('polygon',{points:points(floor.outline),class:'floor-outline'}));
    for (const [x,y,w,h] of floor.blockedAreas || []) svg.append(shape('polygon',{points:points([[x,y],[x+w,y],[x+w,y+h],[x,y+h]]),class:'floor-blocked'}));
    for (const room of floor.rooms) {
      const [x,y,w,h] = room.rect;
      const g = shape('g',{class:`floor-room room-${room.type}`,'data-room':room.key,role:'button',tabindex:'0','aria-label':room.name || `${room.label}${room.purpose ? ' · '+room.purpose : ''}`,'aria-pressed':'false'});
      g.append(shape('polygon',{points:points(room.polygon || [[x,y],[x+w,y],[x+w,y+h],[x,y+h]]),class:'room-shape'}));
      const [tx,ty] = point(room.labelPoint || room.point), available = rotated ? h : w;
      const label = room.label === 'Лестница' ? '↟' : room.type === 'restroom' && !/^\d/.test(room.label) ? 'WC' : room.label;
      const words = label.split(/\s+/), lines = label.length > 13 && words.length > 1 ? words.slice(0,3) : [label];
      const font = Math.min(25,Math.max(10,available/(Math.max(...lines.map(s=>s.length))*.63+1)));
      const t = shape('text',{x:tx,y:ty,'font-size':font,class:'room-label'});
      lines.forEach((line,i)=>t.append(shape('tspan',{x:tx,dy:i===0?-(lines.length-1)*font*.58:font*1.16},line)));
      g.append(t,shape('title',{},room.name || room.purpose || room.label));
      for (const door of room.doors || [{point:room.door}]) if (door.point) { const [dx,dy] = point(door.point); g.append(shape('circle',{cx:dx,cy:dy,r:5,class:'room-door'})); }
      g.addEventListener('keydown',e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();choose(room);}});
      g.addEventListener('click',e=>{if(e.detail===0)choose(room);});
      svg.append(g);
    }
    for (const wall of floor.walls || []) svg.append(shape('polyline',{points:points(wall),class:'floor-wall'}));
    for (const win of floor.windows || []) svg.append(shape('polyline',{points:points(win),class:'floor-window'}));
    for(const stage of navigator?.state.route?.stages || []) if(stage.floorId===floor.id){
      const path = shape('polyline',{points:points(stage.points),class:'navigator-path','vector-effect':'non-scaling-stroke'});
      svg.append(path);
      animate(path, [{ opacity: 0, strokeWidth: 1 }, { opacity: 1, strokeWidth: 4 }], { duration: 450 });
      for(const [p,label]of [[stage.points[0],stage===navigator.state.route.stages[0]?'А':'•'],[stage.points.at(-1),stage.exit?'→':'Б']]){
        const [x,y]=point(p),g=shape('g',{class:'navigator-marker'});
        g.append(shape('circle',{cx:x,cy:y,r:18}),shape('text',{x,y,'font-size':21},label));svg.append(g);
      }
    }
    for(const connection of model.connections.filter(c=>['passage','outdoor'].includes(c.kind)&&!c.closed)){
      const own=connection.from.floorId===floor.id?connection.from:connection.to.floorId===floor.id?connection.to:null;if(!own)continue;
      const to=own===connection.from?connection.to:connection.from;
      const p=floor.navigation.nodes[own.nodeId];if(!p)continue;
      const [x,y]=point(p),label=`${connection.kind==='outdoor'?'Через двор':'Переход'} → ${floorTitle(model,to.floorId)}`;
      const transfer=shape('g',{class:'floor-transfer','data-transfer':to.floorId,role:'button',tabindex:0,'aria-label':label});
      transfer.append(shape('circle',{cx:x,cy:y,r:20}),shape('text',{x,y,'font-size':25},'↗'),shape('title',{},label));
      const go=()=>{const f=model.floors.get(to.floorId);void select(f.buildingId,f.number);};
      transfer.addEventListener('keydown',e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();go();}});
      transfer.addEventListener('click',e=>{if(e.detail===0)go();});svg.append(transfer);
    }
    $('campus-room-detail').hidden = true;
    const known = floor.rooms.find(r=>r.key===selected); if (known) choose(known);
    $('campus-floor-name').textContent = floorTitle(model,floor.id); fit();
  }
  function controls() {
    $('campus-buildings').replaceChildren(...model.buildings.map(b=>{
      const n=button(b.name,()=>void select(b.id,remembered[b.id])); n.dataset.campusBuilding=b.id; n.setAttribute('aria-pressed',String(b.id===building)); return n;
    }));
    $('campus-floors').replaceChildren(...model.buildings.find(b=>b.id===building).floors.map(f=>{
      const n=button(String(f),()=>void select(building,f)); n.dataset.campusFloor=f; n.setAttribute('aria-label',`Этаж ${f}`); n.setAttribute('aria-pressed',String(f===number)); return n;
    }));
  }
  async function load() {
    if (model) return;
    if (!loading) {
      $('campus-loading').hidden=false; $('campus-loading').textContent='Загружаем планы…';
      loading=fetch('/app/campus-data.json',{signal:AbortSignal.timeout(15000)}).then(async r=>{
        if(!r.ok)throw Error('Campus data unavailable'); model=createCampusModel(await r.json());
        navigator=createCampusNavigator(model,atlas,(route,index)=>{
          if(route){const f=model.floors.get(route.stages[index].floorId);void select(f.buildingId,f.number);}
          else if(floor)draw();
        });
        $('campus-loading').hidden=true;
      }).catch(e=>{loading=undefined;throw e;});
    }
    return loading;
  }
  async function select(id=building,value=remembered[id]) {
    try { await load(); if(!model.floor(id,value))return; building=id;number=value;remembered[id]=value;selected=null;controls();draw(); }
    catch { $('campus-loading').replaceChildren(document.createTextNode('Не удалось загрузить планы. '),button('Повторить',()=>void select(id,value))); }
  }
  function showMatches(found,message) {
    const results=$('campus-search-results');results.replaceChildren();results.hidden=false;
    if(message){const note=document.createElement('p');note.textContent=message;results.append(note);}
    for(const room of found) results.append(button(`${room.label}${room.mapSubtitle?' · '+room.mapSubtitle:''} · ${floorTitle(model,room.floorId)}${room.purpose?' · '+room.purpose:''}`,async()=>{
      await select(room.buildingId,room.floor);choose(room,true);results.hidden=true;$('campus-search').value=room.label;
    }));
  }
  async function openLesson(lesson) {
    const request=++lessonRequest;
    try {
      await load();if(request!==lessonRequest)return;
      selected=null;navigator.clear();
      const match=lessonRoomMatch(model,lesson);
      $('campus-search').value=match.query;
      if(match.rooms.length===1){
        const room=match.rooms[0];await select(room.buildingId,room.floor);
        if(request!==lessonRequest)return;
        choose(room,true);$('campus-search-results').hidden=true;
        $('campus-room-detail').setAttribute('role','status');
      }else{
        showMatches(match.rooms,match.message);$('campus-search').focus({preventScroll:true});
      }
    }catch{
      if(request===lessonRequest){$('campus-loading').hidden=false;$('campus-loading').replaceChildren(document.createTextNode('Не удалось открыть аудиторию. '),button('Повторить',()=>void openLesson(lesson)));}
    }
  }
  $('campus-search').addEventListener('input',()=>{
    const results=$('campus-search-results'),query=$('campus-search').value.trim(); results.replaceChildren();results.hidden=!query;
    if(!query||!model)return;
    const found=model.search(query);showMatches(found,found.length?'':'Помещение не найдено');
  });
  $('campus-search').addEventListener('keydown',e=>{
    if(e.key==='Escape')$('campus-search-results').hidden=true;
    if(e.key==='Enter'){e.preventDefault();$('campus-search-results').querySelector('button')?.click();}
    if(e.key==='ArrowDown'){e.preventDefault();$('campus-search-results').querySelector('button')?.focus();}
  });
  root.addEventListener('click',e=>{if(atlas.contains(e.target)&&!e.target.closest('.indoor-search'))$('campus-search-results').hidden=true;});
  $('campus-zoom-in').onclick=()=>zoom(.75);$('campus-zoom-out').onclick=()=>zoom(1.33);$('campus-fit').onclick=fit;
  function expand(value){atlas.classList.toggle('is-expanded',value);root.body.classList.toggle('campus-expanded',value);$('campus-expand').setAttribute('aria-pressed',String(value));$('campus-expand').setAttribute('aria-label',value?'Свернуть карту':'Развернуть карту');}
  $('campus-expand').onclick=()=>expand(!atlas.classList.contains('is-expanded'));
  root.addEventListener('keydown',e=>{if(e.key==='Escape')expand(false);});
  window.addEventListener('unibot:route',e=>{if(e.detail==='navigation')void select();else{lessonRequest++;stopCamera?.();expand(false);}});
  svg.addEventListener('wheel',e=>{if(!view)return;e.preventDefault();zoom(e.deltaY>0?1.12:.89,screenPoint(e.clientX,e.clientY));},{passive:false});
  svg.addEventListener('pointerdown',e=>{if(!view)return;stopCamera?.();pointers.set(e.pointerId,[e.clientX,e.clientY]);gesture=[...pointers.values()];origin=[e.clientX,e.clientY];moved=pointers.size>1;svg.setPointerCapture(e.pointerId);});
  svg.addEventListener('pointermove',e=>{
    if(!pointers.has(e.pointerId))return;pointers.set(e.pointerId,[e.clientX,e.clientY]);const now=[...pointers.values()];
    if(now.length===2&&gesture.length===2){const distance=p=>Math.hypot(p[0][0]-p[1][0],p[0][1]-p[1][1]);const d=distance(now);if(d>1)zoom(distance(gesture)/d);moved=true;}
    else if(now.length===1){const a=screenPoint(...gesture[0]),b=screenPoint(...now[0]);if(Math.hypot(now[0][0]-origin[0],now[0][1]-origin[1])>4)moved=true;view.x+=a[0]-b[0];view.y+=a[1]-b[1];update();}
    gesture=now;
  });
  svg.addEventListener('pointerup',e=>{
    if(!moved&&pointers.size===1&&floor){
      const hit=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-room],[data-transfer]');
      if(hit?.dataset.transfer){const f=model.floors.get(hit.dataset.transfer);void select(f.buildingId,f.number);}
      else {const room=floor.rooms.find(r=>r.key===hit?.dataset.room);if(room)choose(room);}
    }
    pointers.delete(e.pointerId);gesture=[...pointers.values()];
  });
  svg.addEventListener('pointercancel',e=>{pointers.delete(e.pointerId);gesture=[...pointers.values()];});
  svg.addEventListener('keydown',e=>{
    if(e.target!==svg||!view)return;const offsets={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
    if(offsets[e.key]){e.preventDefault();view.x+=offsets[e.key][0]*view.w*.08;view.y+=offsets[e.key][1]*view.h*.08;update();}
    if(['+','=','-','0'].includes(e.key)){e.preventDefault();e.key==='0'?fit():zoom(e.key==='-'?1.3:.77);}
  });
  new ResizeObserver(()=>{if(model&&$('campus-map').clientWidth)draw();}).observe($('campus-map'));
  return {select,openLesson};
}
