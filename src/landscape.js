import * as T from 'three';
import {sampler, smooth, TILE, tileIndices} from './terrain.js';
import {groundMaterial, waterMaterial, workerMaterial, sharedUniforms} from './materials.js';
import {makeVegetation} from './foliage.js';
import {makeWorkers} from './workers.js';

function mapPreview({values,field,cells,size,patches}) {
  const side=512;
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=side;
  const ctx=canvas.getContext('2d');
  const image=ctx.createImageData(side,side), data=image.data;
  for(let j=0,k=0;j<side;j++)for(let i=0;i<side;i++,k+=4){
    const l=Math.round(i*cells/side)+Math.round(j*cells/side)*(cells+1);
    const y=values[l], u=l*4;
    if(y<0) {
      data[k]=37;
      data[k+1]=111+y*6;
      data[k+2]=123+y*4;
    }else{
      const a=field[u]-128, b=field[u+1]-128;
      const relief=(1-(a+.55*b)/218)*(.53+.47*field[u+3]/255);
      const rock=smooth(39,87,Math.hypot(a,b)), snow=smooth(32,44,y)*(1-rock);
      const dry=1-field[u+2]/255;
      data[k]=(89+dry*60+38*rock+112*snow)*relief;
      data[k+1]=(121+dry*21+12*rock+101*snow)*relief;
      data[k+2]=(67+dry*19+56*rock+151*snow)*relief;
    }
    data[k+3]=255;
  }
  ctx.putImageData(image,0,0);
  ctx.translate(side/2,side/2);
  ctx.scale(side/size,side/size);
  ctx.fillStyle='#153c2bb0';
  for(const p of patches)for(const trees of [p.pine,p.birch]) {
    for(let i=0;i<trees.length;i+=6)ctx.fillRect(trees[i]-1.5,trees[i+2]-1.5,3,3);
  }
  return canvas;
}

// Positions and indices are shared by all tiles. The vertex shader fetches
// the height and normal in world space, including across LOD boundaries.
function makeTiles(root,env,uniforms) {
  const land=groundMaterial(uniforms);
  const water=waterMaterial(uniforms);
  const span=env.step*TILE;
  const vertices=[];
  for(let z=0;z<=TILE;z++)for(let x=0;x<=TILE;x++)vertices.push(x,0,z);
  const attribute=new T.Float32BufferAttribute(vertices,3);
  const levels=[1,2,4,8].map(stride=>{
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',attribute);
    geometry.setIndex(tileIndices(stride));
    const batch=new T.InstancedMesh(geometry,land,env.patches.length);
    const lake=new T.InstancedMesh(geometry,water,env.patches.length);
    batch.name='terrain';lake.name='water';
    for(const obj of [batch,lake]) {
      obj.frustumCulled=false;
      obj.receiveShadow=true;
      root.add(obj);
    }
    return {geometry,batch,lake};
  });

  const matrix=new T.Matrix4(), frustum=new T.Frustum();
  const tiles=env.patches.map(({x,z})=>{
    const i0=(x+env.size/2)/env.step, j0=(z+env.size/2)/env.step;
    let low=Infinity, high=-Infinity;
    for(let j=0;j<=TILE;j++) {
      const row=(j0+j)*(env.cells+1)+i0;
      for(let i=0;i<=TILE;i++){
        const h=env.values[row+i];
        low=Math.min(low,h);high=Math.max(high,h);
      }
    }
    const bounds=new T.Box3(new T.Vector3(x,low,z),new T.Vector3(x+span,Math.max(0,high),z+span));
    return {bounds,matrix:new T.Matrix4().makeTranslation(x,0,z),wet:low<0,
      rim:i0===0||j0===0||i0+TILE===env.cells||j0+TILE===env.cells};
  });
  return {
    update(camera,reflecting) {
      frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
      for(const {batch,lake} of levels)batch.count=lake.count=0;
      let waterInView=false;
      for(const tile of tiles) {
        const d=tile.bounds.distanceToPoint(camera.position);
        const visible=frustum.intersectsBox(tile.bounds);
        if(visible && tile.wet)waterInView=true;
        // A sparse 16-unit grid can skip an entire tributary. Keep the
        // shoreline at 2-4 units or better, including in the full overview.
        const lod=d<161 ? 0 : tile.wet || d<343 ? 1 : d<849 ? 2 : 3;
        const {batch,lake}=levels[lod];
        if(visible || reflecting && d<557)batch.setMatrixAt(batch.count++,tile.matrix);
        if(tile.rim || tile.wet && visible)lake.setMatrixAt(lake.count++,tile.matrix);
      }
      for(const {batch,lake} of levels){
        batch.instanceMatrix.needsUpdate=lake.instanceMatrix.needsUpdate=true;
      }
      return waterInView;
    },
    showWater(visible) {
      for(const {lake} of levels)lake.visible=visible;
    },
    dispose(){
      for(const {geometry,batch,lake} of levels){
        geometry.dispose();batch.dispose();lake.dispose();
      }
      land.dispose();water.dispose();
    }
  };
}

export function buildLandscape(env,textures,models) {
  const root=new T.Group();
  const at=sampler(env);
  const uniforms=sharedUniforms(env,textures);
  const mirror=new T.PerspectiveCamera();
  const target=new T.WebGLRenderTarget(640,384);
  uniforms.reflection={value:target.texture};
  uniforms.mirrorMatrix={value:new T.Matrix4()};
  uniforms.mirrorAmount={value:0};
  const tiles=makeTiles(root,env,uniforms);
  const vegetation=makeVegetation(root,env,uniforms,at);
  const workers=makeWorkers(env,at,models,workerMaterial(uniforms),uniforms);
  root.add(workers.root);
  const preview=mapPreview(env);
  function reflect(renderer,scene) {
    if(!uniforms.mirrorAmount.value)return;
    tiles.showWater(false);
    renderer.setRenderTarget(target);
    renderer.render(scene,mirror);
    renderer.setRenderTarget(null);
    tiles.showWater(true);
  }
  return {
    root,preview,at,workers,reflect,startX:env.startX,start:env.start,
    animate(t) {
      uniforms.clock.value=t;
    },
    update(renderer,scene,camera,focus,distance){
      const air=1-smooth(175,825,distance);
      uniforms.range.value=distance;
      uniforms.air.value=air;
      const strength=1-smooth(95,294,distance);
      const hasWater=tiles.update(camera,strength>0);
      vegetation.update(camera,focus,distance,air);
      uniforms.mirrorAmount.value=hasWater ? strength : 0;
      if(!hasWater || !strength)return;

      // Cache the reflected view until the camera or workers move.
      mirror.position.copy(camera.position);
      mirror.position.y*=-1;
      mirror.up.set(0,-1,0);
      mirror.lookAt(focus.x,-focus.y,focus.z);
      mirror.projectionMatrix.copy(camera.projectionMatrix);
      mirror.projectionMatrix.elements[9]*=-1;
      mirror.updateMatrixWorld();
      uniforms.mirrorMatrix.value.multiplyMatrices(mirror.projectionMatrix,mirror.matrixWorldInverse);
      reflect(renderer,scene);
    },
    dispose(){
      root.removeFromParent();
      tiles.dispose();
      vegetation.dispose();
      workers.dispose();
      uniforms.heights.value.dispose();
      uniforms.surface.value.dispose();
      target.dispose();
    }
  };
}
