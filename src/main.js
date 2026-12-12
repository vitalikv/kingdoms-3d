import './style.css';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import workersURL from './assets/workers.glb?url';
import {buildLandscape} from './landscape.js';
import {loadTextures,makeSky,SUN} from './materials.js';
import TerrainWorker from './terrain.worker.js?worker&inline';
import {TYPES,SIZES,smooth,clearPitch} from './terrain.js';
import {roster,partyRadius} from './roster.js';

const $=q=>document.querySelector(q);
const canvas=$('#view');
const stage=$('#stage');
const seed=$('#seed');
const mini=$('#mini');
const ctx=mini.getContext('2d');
const order=$('#order');
let blockedUntil=0;
const settings={type:0,size:SIZES[1],seed:Number(seed.value)};
const sizes=['Малая','Средняя','Большая'];
const clamp=T.MathUtils.clamp;
const lowMotion=matchMedia('(prefers-reduced-motion: reduce)');
let playing=false,overview=false,loading=true,openWhenReady=false;
let textures,models,worker,renderer,world,shadow,aspect;
let t=0,last=0,dirty=true;
const scene=new T.Scene();
scene.background=new T.Color('#c1d9dd');
const camera=new T.PerspectiveCamera(44,1,.3,3200);
const focus=new T.Vector3();
const sun=new T.DirectionalLight();
scene.add(sun,sun.target);
const pointer=new Map(),keys=new Set();
let distance=36, pitch=.71, yaw=-.48;
const mobile=()=>window.innerWidth<=760&&window.innerHeight>540;

function light() {
  const scale=clamp(Math.round(distance*.85/8)*8,36,258);
  const x=Math.round(focus.x/16)*16,z=Math.round(focus.z/16)*16;
  const key=[x,z,scale].join('/');
  if(shadow===key)return;
  shadow=key;
  sun.target.position.set(x,focus.y,z);
  sun.position.copy(sun.target.position).addScaledVector(SUN,400);
  Object.assign(sun.shadow.camera,{left:-scale,right:scale,bottom:-scale,top:scale,near:.5,far:800});
  sun.shadow.bias=-.00032*Math.min(1,(scale/100)**2);
  sun.shadow.camera.updateProjectionMatrix();
  renderer.shadowMap.needsUpdate=true;
}
function resetCamera(showAll=false) {
  overview=showAll;
  if(showAll) {
    focus.set(0,0,0);
    yaw=0;pitch=1.54;
    const frame=playing ? 1 : (mobile() ? .94 : .60);
    distance=settings.size*1.34/Math.min(1,aspect*frame);
    if(!playing&&mobile())distance=Math.max(distance,settings.size*2.88);
  } else {
    const {x,z}=playing ? world.start : {x:world.startX,z:0};
    const mountain=settings.type===2;
    focus.set(x,Math.max(0,world.at(x,z))+(playing ? .92 : mountain ? 29 : 9),z);
    yaw=world.start.yaw;
    pitch=playing ? .43 : mobile() ? .5 : .267;
    // Leave room for equipment on the outer two units on narrow screens.
    const partyDistance=(partyRadius+1)/(aspect*Math.tan(T.MathUtils.degToRad(camera.fov/2)));
    distance=playing ? Math.max(7.5,partyDistance) : mountain ? 188 : mobile() ? 157 : 129;
    if(!playing){
      // Pick a clear view of the valley when a nearby peak fills the frame.
      const base=yaw;
      let best=Infinity;
      for(const delta of [0,.45,-.45,.9,-.9,1.35,-1.35,1.8,-1.8,2.4,-2.4,Math.PI]){
        const score=clearPitch(world.at,focus,base+delta,pitch,distance)+Math.abs(delta)*.065;
        if(score<best){best=score;yaw=base+delta}
        if(best<=pitch+.015)break;
      }
    }
  }
  $('#overview span').textContent=overview?'К ландшафту':'Вся карта';
  $('#overview use').setAttribute('href',overview?'#focus':'#map');
  dirty=true;
}
function resize() {
  const w=innerWidth,h=innerHeight;
  aspect=w/h;
  renderer.setSize(w,h,false);
  camera.aspect=aspect;
  camera.updateProjectionMatrix();
  if(world&&(!playing||overview))resetCamera(overview);
  dirty=true;
}
function renderCamera() {
  const w=innerWidth,h=innerHeight;
  camera.clearViewOffset();
  if(!playing) {
    if(mobile())camera.setViewOffset(w,h,0,h*(overview ? .239 : .197),w,h);
    else {
      const offset=clamp($('#menu').getBoundingClientRect().right*.475/w,.16,.245);
      camera.setViewOffset(w,h,-w*offset,h*.012,w,h);
    }
  }
  const angle=clearPitch(world.at,focus,yaw,
    T.MathUtils.lerp(pitch,1.53,smooth(260,settings.size*1.32,distance)),distance);
  const flat=distance*Math.cos(angle);
  camera.position.set(focus.x+Math.sin(yaw)*flat,focus.y+Math.sin(angle)*distance,focus.z+Math.cos(yaw)*flat);
  camera.position.y=Math.max(camera.position.y,world.at(camera.position.x,camera.position.z)+Math.min(4,distance*.36));
  camera.lookAt(focus);
  camera.near=Math.max(.22,distance*.004);
  camera.far=distance+settings.size*4;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  light();
  world.update(renderer,scene,camera,focus,distance);
  if(playing)drawMini();
  dirty=false;
}
const floor=new T.Plane(new T.Vector3(0,1,0),0);
const caster=new T.Raycaster(), point=new T.Vector3();
function drawMini() {
  floor.constant=-focus.y;
  const side=mini.width;
  ctx.drawImage(world.preview,0,0,side,side);
  ctx.strokeStyle='#fff5c3';ctx.lineWidth=3.5;
  ctx.fillStyle='#fffbca2b';ctx.beginPath();
  for(const [x,y] of [[-1,-1],[1,-1],[1,1],[-1,1]]) {
    caster.setFromCamera({x,y},camera);
    if(!caster.ray.intersectPlane(floor,point))caster.ray.at(settings.size*3,point);
    ctx.lineTo((.5+point.x/settings.size)*side,(.5+point.z/settings.size)*side);
  }
  ctx.closePath();ctx.fill();ctx.stroke();
  function drawWorker(unit) {
    const p=unit.rig.position;
    ctx.beginPath();
    ctx.arc((.5+p.x/settings.size)*side,(.5+p.z/settings.size)*side,6,0,Math.PI*2);
    ctx.fillStyle=unit===world.workers.selected ? '#ffca50' : '#fff3cd';
    ctx.strokeStyle='#48311a';ctx.lineWidth=2;
    ctx.fill();ctx.stroke();
  }
  const {units,selected}=world.workers;
  for(const unit of units)if(unit!==selected)drawWorker(unit);
  if(selected)drawWorker(selected);
}
function showOrder() {
  const unit=world.workers.selected;
  stage.classList.toggle('selected',!!unit);
  order.hidden=!unit;
  if(!unit)return;
  const blocked=performance.now()<blockedUntil;
  const text=blocked ? 'Сюда нельзя пройти' : unit.path.length ? 'В пути' : 'Укажите точку на земле';
  const label=roster[unit.name].label+' · '+text;
  if(order.textContent!==label)order.textContent=label;
}
function command(e) {
  const rect=canvas.getBoundingClientRect();
  caster.setFromCamera({
    x:(e.clientX-rect.left)/rect.width*2-1,
    y:1-(e.clientY-rect.top)/rect.height*2
  },camera);
  blockedUntil=world.workers.click(caster) ? 0 : performance.now()+1550;
  showOrder();
  dirty=true;
}
function deselect() {
  world.workers.deselect();
  blockedUntil=0;
  showOrder();
  dirty=true;
}
function updateLabels() {
  $('#type').textContent=TYPES[settings.type];
  $('#size').textContent=`${sizes[SIZES.indexOf(settings.size)]} · ${settings.size} × ${settings.size}`;
  $('#map-name').textContent=TYPES[settings.type];
}
function generate() {
  updateLabels();
  loading=true;
  openWhenReady=false;
  $('#busy').classList.toggle('updating',!!world);
  $('#busy').hidden=false;
  worker?.terminate();
  const task=new TerrainWorker();
  worker=task;
  task.onerror=showError;
  task.onmessage=({data})=>{
    task.terminate();
    if(worker!==task)return;
    worker=null;
    try {
      const next=buildLandscape(data,textures,models);
      world?.dispose();
      world=next;
      scene.add(world.root);
      shadow=null;
      resetCamera(overview);
      loading=false;
      $('#play').disabled=false;
      $('#busy').hidden=true;
      if(openWhenReady)changeMode(true);
    }catch(error){showError(error)}
  };
  task.postMessage(settings);
}
function applySeed() {
  const value=seed.value.trim();
  if(!value)seed.value=String(settings.seed);
  const next=Number(seed.value);
  if(next!==settings.seed){settings.seed=next;generate()}
}
function changeMode(play) {
  if(play)applySeed();
  if(loading){openWhenReady=play;return}
  playing=play;
  keys.clear();pointer.clear();
  canvas.classList.remove('hold');
  deselect();
  stage.classList.toggle('playing',play);
  $('#menu').hidden=play;
  $('#hud').hidden=!play;
  $('#overview').hidden=play;
  resetCamera();
  document.activeElement?.blur();
}
function zoom(amount) {
  overview=false;
  distance=clamp(distance*amount,4.5,settings.size*1.38/Math.min(1,aspect));
  dirty=true;
}
function move(sideways,forward) {
  const c=Math.cos(yaw),s=Math.sin(yaw),limit=settings.size*.49;
  focus.x=clamp(focus.x+sideways*c-forward*s,-limit,limit);
  focus.z=clamp(focus.z-sideways*s-forward*c,-limit,limit);
  focus.y=Math.max(.2,world.at(focus.x,focus.z))+.95;
  dirty=true;
}
function turn(a,b=0) {
  yaw+=a;
  pitch=clamp(pitch+b,.23,1.52);
  dirty=true;
}

function controls() {
  document.querySelectorAll('[data-step]').forEach(button=>button.addEventListener('click',()=>{
    const dir=Number(button.dataset.step);
    if(button.dataset.key==='size')settings.size=SIZES[(SIZES.indexOf(settings.size)+dir+SIZES.length)%SIZES.length];
    else settings.type=(settings.type+dir+TYPES.length)%TYPES.length;
    generate();
  }));
  seed.addEventListener('input',()=>{seed.value=seed.value.replace(/\D/g,'').slice(0,8)});
  seed.addEventListener('change',applySeed);
  seed.addEventListener('keydown',e=>{if(e.key==='Enter'){seed.blur();applySeed()}});
  $('#generate').onclick=()=>{
    const code=crypto.getRandomValues(new Uint32Array(1))[0]%90000+10000;
    seed.value=String(code===settings.seed?code+1:code);
    applySeed();
  };
  $('#play').onclick=()=>changeMode(true);
  $('#back').onclick=()=>changeMode(false);
  $('#overview').onclick=()=>resetCamera(!overview);
  $('#center').onclick=()=>resetCamera();
  $('#north').onclick=()=>{yaw=0;pitch=.92;dirty=true};
  $('#in').onclick=()=>zoom(.8);
  $('#out').onclick=()=>zoom(1.25);
  $('#full').hidden=!document.fullscreenEnabled;
  $('#full').onclick=async()=>{
    try {
      if(document.fullscreenElement)await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    }catch{ $('#full').hidden=true }
  };
  document.addEventListener('fullscreenchange',()=>{
    const full=!!document.fullscreenElement;
    $('#full use').setAttribute('href',full?'#fold':'#expand');
    $('#full').title=full?'Выйти из полноэкранного режима':'На весь экран';
    $('#full').setAttribute('aria-label',$('#full').title);
  });
  const locate=e=>{
    const rect=mini.getBoundingClientRect();
    focus.x=((e.clientX-rect.x)/rect.width-.5)*settings.size;
    focus.z=((e.clientY-rect.y)/rect.height-.5)*settings.size;
    move(0,0);
  };
  mini.onpointerdown=e=>{mini.setPointerCapture(e.pointerId);locate(e)};
  mini.onpointermove=e=>{if(mini.hasPointerCapture(e.pointerId))locate(e)};
  canvas.addEventListener('wheel',e=>{
    if(!playing)return;
    e.preventDefault();
    zoom(Math.exp(clamp(e.deltaY,-150,150)*.00165));
  },{passive:false});
  canvas.oncontextmenu=e=>e.preventDefault();
  canvas.onpointerdown=e=>{
    if(!playing)return;
    canvas.setPointerCapture(e.pointerId);
    pointer.set(e.pointerId,{x:e.clientX,y:e.clientY,button:e.button,drag:false});
    if(pointer.size>1)for(const p of pointer.values())p.drag=true;
  };
  canvas.onpointermove=e=>{
    const pos=pointer.get(e.pointerId);
    if(!pos||!playing)return;
    const dx=e.clientX-pos.x,dy=e.clientY-pos.y;
    if(!pos.drag && Math.hypot(dx,dy)<6)return;
    pos.drag=true;
    canvas.classList.add('hold');
    const rotateButton=e.pointerType==='mouse' ? 0 : 2;
    if(pointer.size===2) {
      const other=[...pointer.values()].find(p=>p!==pos);
      const old=Math.hypot(pos.x-other.x,pos.y-other.y);
      zoom(Math.max(5,old)/Math.max(5,Math.hypot(e.clientX-other.x,e.clientY-other.y)));
    }else if(pos.button===rotateButton||pos.button===1)turn(-dx*.005,dy*.005);
    else {
      const unit=distance*2*Math.tan(camera.fov*Math.PI/360)/innerHeight;
      move(-dx*unit,dy*unit/Math.sin(pitch));
    }
    pos.x=e.clientX;pos.y=e.clientY;
  };
  canvas.onlostpointercapture=canvas.onpointerup=canvas.onpointercancel=e=>{
    const pos=pointer.get(e.pointerId);
    pointer.delete(e.pointerId);
    if(!pointer.size)canvas.classList.remove('hold');
    if(playing && e.type==='pointerup' && pos?.button===0 && !pos.drag &&
       Math.hypot(e.clientX-pos.x,e.clientY-pos.y)<6)command(e);
  };
  window.addEventListener('keydown',e=>{
    if(!playing||e.ctrlKey||e.altKey||e.metaKey)return;
    if(e.code==='Escape' && !e.repeat) {
      if(world.workers.selected)deselect();
      else changeMode(false);
    }
    if(e.code==='Home')resetCamera();
    if(e.code==='Minus')zoom(1.2);
    if(e.code==='Equal')zoom(.84);
    if(/^(Arrow|Key[WASDQE])/.test(e.code)) {
      keys.add(e.code);e.preventDefault();
    }
  });
  window.addEventListener('keyup',e=>keys.delete(e.code));
  window.addEventListener('blur',()=>keys.clear());
  window.addEventListener('resize',resize);
}
function frame(now) {
  requestAnimationFrame(frame);
  if(loading)return;
  if(!dirty&&!keys.size&&now-last<1000/(playing?40:26))return;
  const dt=Math.min(.09,(now-last)/1000);
  last=now;
  if(!lowMotion.matches)t+=dt;
  if(playing&&keys.size) {
    const key=(a,b)=>Number(keys.has(a)||keys.has(b));
    const dx=key('KeyD','ArrowRight')-key('KeyA','ArrowLeft');
    const dz=key('KeyW','ArrowUp')-key('KeyS','ArrowDown');
    const amount=dt*distance*.58/Math.max(1,Math.hypot(dx,dz));
    const turnBy=key('KeyE')-key('KeyQ');
    if(turnBy)turn(turnBy*dt*1.65);
    if(dx||dz)move(dx*amount,dz*amount);
  }
  const walking=playing && world.workers.update(dt);
  if(walking)renderer.shadowMap.needsUpdate=true;
  if(blockedUntil && now>=blockedUntil) {
    blockedUntil=0;
    showOrder();
  }
  if(!dirty && !walking && (lowMotion.matches||distance>720))return;
  if(dirty)renderCamera();
  else if(walking) {
    world.reflect(renderer,scene);
    drawMini();
  }
  if(walking)showOrder();
  world.animate(t);
  renderer.render(scene,camera);
}
async function init() {
  updateLabels();
  renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});
  renderer.setPixelRatio(Math.min(1.6,devicePixelRatio));
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFShadowMap;
  renderer.shadowMap.autoUpdate=false;
  sun.castShadow=true;
  sun.shadow.mapSize.set(2048,2048);
  sun.shadow.normalBias=.036;
  sun.shadow.radius=2;
  const [images,units]=await Promise.all([loadTextures(),new GLTFLoader().loadAsync(workersURL)]);
  textures=images;
  models=units;
  scene.add(makeSky(textures.noise));
  resize();
  generate();
  controls();
  frame(performance.now());
}
function showError(e){
  console.error(e);
  $('#busy').classList.remove('updating');
  $('#busy').textContent='Не удалось создать карту. Проверьте поддержку WebGL 2 и обновите страницу.';
}
init().catch(showError);
