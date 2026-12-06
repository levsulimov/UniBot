import { createCampusRouter, floorTitle, routeInstruction } from './campus-routing.js';
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const btn=(text,action)=>{const n=el('button',text);n.type='button';n.onclick=action;return n;};
export function createCampusNavigator(model,atlas,onChange) {
  const router=createCampusRouter(model), endpoints={from:null,to:null}, fields={};
  const state={route:null,index:0};
  const form=el('form',undefined,'campus-route-form'); form.hidden=true;
  const open=btn('Маршрут',()=>{form.hidden=!form.hidden;open.setAttribute('aria-expanded',String(!form.hidden));});
  open.id='campus-route-open';open.setAttribute('aria-expanded','false');open.setAttribute('aria-controls','campus-route-form');form.id='campus-route-form';
  atlas.querySelector('.indoor-toolbar').append(open);
  const labelRoom=room=>`${room.label}${room.mapSubtitle?' · '+room.mapSubtitle:''} · ${floorTitle(model,room.floorId || room.key.split(':').slice(0,2).join(':'))}`;
  const rows=el('div',undefined,'route-endpoints');
  function invalidate(){state.route=null;state.index=0;render();onChange(null);}
  function setEndpoint(which,room){
    if(room.routable===false||room.type==='emergency')return;
    endpoints[which]=room;fields[which].input.value=labelRoom(room);fields[which].results.hidden=true;
    invalidate();form.hidden=false;open.setAttribute('aria-expanded','true');error.textContent='';
    if(!endpoints[which==='from'?'to':'from'])fields[which==='from'?'to':'from'].input.focus();
  }
  for(const [which,title]of [['from','Откуда'],['to','Куда']]){
    const wrap=el('div',undefined,'route-endpoint'),label=el('label',title),input=el('input'),results=el('div',undefined,'route-room-results');
    input.id=`campus-route-${which}`;input.type='search';input.placeholder='Номер аудитории';input.autocomplete='off';input.maxLength=80;
    label.htmlFor=input.id;results.id=`${input.id}-results`;results.hidden=true;input.setAttribute('aria-controls',results.id);
    fields[which]={input,results};
    input.oninput=()=>{
      endpoints[which]=null;invalidate();results.replaceChildren();results.hidden=!input.value.trim();
      if(results.hidden)return;
      const matches=model.search(input.value).filter(r=>r.routable!==false&&r.type!=='emergency');
      if(!matches.length)results.textContent='Нет доступных помещений';
      for(const room of matches)results.append(btn(labelRoom(room),()=>setEndpoint(which,room)));
    };
    input.onkeydown=e=>{if(e.key==='Escape')results.hidden=true;if(e.key==='ArrowDown'){e.preventDefault();results.querySelector('button')?.focus();}if(e.key==='Enter'&&!results.hidden){e.preventDefault();if(results.querySelectorAll('button').length===1)results.querySelector('button').click();else results.querySelector('button')?.focus();}};
    wrap.append(label,input,results);rows.append(wrap);
  }
  const swap=btn('⇄',()=>{[endpoints.from,endpoints.to]=[endpoints.to,endpoints.from];for(const key of ['from','to']){fields[key].input.value=endpoints[key]?labelRoom(endpoints[key]):'';fields[key].results.hidden=true;}invalidate();});
  swap.setAttribute('aria-label','Поменять начало и конец маршрута');rows.append(swap);
  const options=el('div',undefined,'route-form-actions'),mode=el('select');mode.id='campus-route-mode';mode.setAttribute('aria-label','Переход между этажами');
  for(const [value,title]of [['auto','Лестница или лифт'],['stairs','Только лестницы'],['lift','Лифт, без лестниц']]){const option=el('option',title);option.value=value;mode.append(option);}
  mode.onchange=invalidate;
  const submit=el('button','Построить');submit.type='submit';submit.id='campus-route-build';
  const close=btn('×',()=>{form.hidden=true;open.setAttribute('aria-expanded','false');});close.setAttribute('aria-label','Закрыть выбор маршрута');
  options.append(mode,submit,close);
  const error=el('p',undefined,'route-error');error.id='campus-route-error';error.setAttribute('role','status');
  form.append(rows,options,error);atlas.insertBefore(form,atlas.querySelector('.indoor-viewport'));
  const dock=el('div',undefined,'campus-route-dock');dock.id='campus-route-dock';dock.hidden=true;dock.setAttribute('aria-live','polite');atlas.insertBefore(dock,atlas.querySelector('.indoor-caption'));
  function render(){
    dock.hidden=!state.route;dock.replaceChildren();if(!state.route)return;
    const stage=state.route.stages[state.index],head=el('div',undefined,'route-stage-head');
    const title=btn(`${state.index+1}/${state.route.stages.length} · ${floorTitle(model,stage.floorId)}`,()=>onChange(state.route,state.index));
    title.setAttribute('aria-label','Показать текущий шаг на карте');
    const cancel=btn('×',()=>{invalidate();});cancel.setAttribute('aria-label','Завершить маршрут');head.append(title,cancel);
    const instruction=el('p',stage.exit?routeInstruction(model,stage):`Дойди по линии до «${state.route.to.label}».`);
    instruction.title=`${labelRoom(state.route.from)} → ${labelRoom(state.route.to)}`;
    const actions=el('div',undefined,'route-stage-actions');
    const prev=btn('← Назад',()=>showStage(state.index-1));prev.id='campus-route-prev';prev.disabled=state.index===0;
    const next=btn(state.index===state.route.stages.length-1?'Завершить':'Далее →',()=>state.index===state.route.stages.length-1?invalidate():showStage(state.index+1));next.id='campus-route-next';
    actions.append(prev,next);dock.append(head,instruction,actions);
  }
  function showStage(index){state.index=index;render();onChange(state.route,index);}
  form.onsubmit=e=>{
    e.preventDefault();error.textContent='';
    if(!endpoints.from||!endpoints.to){error.textContent='Выбери обе точки из поиска или на карте.';return;}
    const result=router.route(endpoints.from.key,endpoints.to.key,mode.value);
    if(result.error){invalidate();error.textContent=result.error;return;}
    state.route=result;state.index=0;form.hidden=true;open.setAttribute('aria-expanded','false');render();onChange(result,0);
  };
  return {state,setEndpoint,clear(){invalidate();form.hidden=true;open.setAttribute('aria-expanded','false');}};
}
