import * as T from 'three';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
import {findPath,terrainHit} from './navigation.js';
import {roster} from './roster.js';

const speed=1.65, stride=1.26;
const feet=new T.Vector3(),head=new T.Vector3();

function pick(units,caster,limit) {
  const [hit]=caster.intersectObjects(units.map(u=>u.mesh),false);
  if(hit && hit.distance<=limit)return units.find(u=>u.mesh===hit.object);
  // Keep the gaps between legs and small, distant figures easy to tap.
  let closest=null, best=Infinity;
  for(const unit of units) {
    feet.copy(unit.rig.position);
    feet.y+=.16;
    head.copy(feet);
    head.y+=1.38;
    const distance=caster.ray.origin.distanceTo(feet);
    const miss=caster.ray.distanceSqToSegment(feet,head);
    if(distance<=limit+.15 && miss<best && miss<Math.max(.19,distance*.006)**2) {
      closest=unit;
      best=miss;
    }
  }
  return closest;
}

function advance(unit,dt,at) {
  const {rig,path,walk,mixer}=unit;
  const p=rig.position;
  if(!path.length && !unit.weight)return false;
  let step=0;
  if(path.length) {
    const dx=path[0].x-p.x,dz=path[0].z-p.z;
    const length=Math.hypot(dx,dz);
    const angle=Math.atan2(dx,dz)-unit.restYaw-rig.rotation.y;
    const turn=Math.atan2(Math.sin(angle),Math.cos(angle));
    rig.rotation.y+=T.MathUtils.clamp(turn,-dt*10,dt*10);
    step=Math.min(length,speed*dt*Math.max(0,Math.cos(turn)));
    if(step>=length) {
      p.x=path[0].x;p.z=path[0].z;
      path.shift();
    }else{
      p.x+=dx*step/length;
      p.z+=dz*step/length;
    }
    p.y=at(p.x,p.z)-.018;
  }
  // Fade back to the original standing pose. Phase follows distance, not fps.
  unit.weight=T.MathUtils.clamp(unit.weight+(step>0?1:-1)*dt*7,0,1);
  walk.setEffectiveWeight(unit.weight);
  mixer.update(step/stride);
  return true;
}

export function makeWorkers(env,at,models,paint,uniforms) {
  const root=clone(models.scene);
  const units=env.start.workers.map(({name,x,y,z})=>{
    const mesh=root.getObjectByName(name),rig=mesh.parent;
    rig.position.set(x,y-.018,z);
    rig.rotation.y=env.start.yaw;
    mesh.material=paint;
    mesh.castShadow=mesh.receiveShadow=true;
    const mixer=new T.AnimationMixer(rig);
    const clip=T.AnimationClip.findByName(models.animations,name+'Walk');
    const walk=mixer.clipAction(clip).setEffectiveWeight(0).play();
    return {name,mesh,rig,mixer,walk,restYaw:T.MathUtils.degToRad(roster[name].facing),weight:0,path:[]};
  });
  let selected=null;
  function mark() {
    const p=selected?.rig.position, goal=selected?.path.at(-1);
    uniforms.selection.value.set(p?.x??0,p?.z??0,p?1:0);
    uniforms.destination.value.set(goal?.x??0,goal?.z??0,goal?1:0);
  }
  function select(unit) {
    selected=unit;
    mark();
  }
  function click(caster) {
    const hit=terrainHit(caster.ray,env,at);
    const unit=pick(units,caster,hit ? hit.distance+.02 : Infinity);
    if(unit) {
      select(unit===selected ? null : unit);
    }else if(selected) {
      if(!hit)return false;
      const others=units.filter(u=>u!==selected).map(u=>u.path.at(-1)??u.rig.position);
      const path=findPath(env,selected.rig.position,{x:hit.x,z:hit.z},others);
      if(!path)return false;
      selected.path=path;
      mark();
    }
    return true;
  }
  return {
    root,units,click,
    get selected(){return selected},
    deselect(){select(null)},
    update(dt) {
      let changed=false;
      for(const unit of units)if(advance(unit,dt,at))changed=true;
      if(changed)mark();
      return changed;
    },
    dispose() {
      for(const {mesh,mixer} of units) {
        mixer.stopAllAction();
        mesh.skeleton.dispose();
      }
      paint.dispose();
    }
  };
}
