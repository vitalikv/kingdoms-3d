import * as T from 'three';
import {randomGenerator,TILE} from './terrain.js';
import {landscapeMaterial} from './materials.js';
import {partyRadius} from './roster.js';

// A branch, a spray of leaves and a clump of meadow grass. Each mask is
// generated once and shared by the colour pass and the shadow caster.
function foliageTexture(kind) {
  const rand=randomGenerator(23017);
  const c=document.createElement('canvas');
  c.width=c.height=256;
  const g=c.getContext('2d');
  const gray=v=>'rgb('+v+','+v+','+v+')';
  function stroke(x,y,u,v,w,color){
    g.beginPath();
    g.moveTo(x,y);g.lineTo(u,v);
    g.strokeStyle=gray(color);
    g.lineWidth=w;
    g.stroke();
  }
  g.lineCap='round';
  if(kind==='pine'){
    stroke(128,256,128,9,6,137);
    for(let i=0;i<15;i++) {
      const t=i/15, y=236-t*220;
      for(const sign of [-1,1]) {
        const length=(.32+.78*rand())*Math.pow(1-t,.55);
        const dx=105*sign*length, dy=-length*(34+rand()*74);
        stroke(128,y,128+dx,y+dy,4,125);
        for(let j=0;j<14;j++){
          const a=j/14, x=128+dx*a, v=y+dy*a;
          const scale=(1.34-a)*(.59+rand())*(1-t*.58);
          const angle=Math.atan2(dy,dx)+(j%2?1:-1)*(.42+rand()*.65);
          const u=x+Math.cos(angle)*29*scale, w=v+Math.sin(angle)*29*scale;
          stroke(x,v,u,w,2+rand()*4,82+rand()*123);
          for(let k=0;k<6;k++){
            const l=rand();
            stroke(x+(u-x)*l,v+(w-v)*l,u+rand()*19-9,w+rand()*19-9,1+rand()*2,90+rand()*165);
          }
        }
      }
    }
  }else if(kind==='birch'){
    for(let i=0;i<70;i++){
      const angle=rand()*6.28, r=90*Math.sqrt(rand());
      const x=128+Math.cos(angle)*r, y=123+Math.sin(angle)*r;
      const shade=77+108*rand()+r*.46;
      for(let j=0;j<20;j++){
        g.beginPath();
        g.ellipse(x+rand()*45-23,y+rand()*47-22,2+rand()*5,3+rand()*7,rand()*3,0,6.29);
        g.fillStyle=gray(shade+rand()*65-27);
        g.fill();
      }
    }
  }else{
    for(let i=0;i<63;i++){
      const x=45+rand()*166, dx=(x-128)*.49+rand()*55-28;
      const y=15+rand()*209;
      g.beginPath();
      g.moveTo(x,256);
      g.quadraticCurveTo(x+dx*.27,y,x+dx,y);
      g.quadraticCurveTo(x+dx*.3+3,y,x+1+rand()*3,256);
      g.fillStyle=gray(125+rand()*130);g.fill();
    }
  }
  const mask=new T.CanvasTexture(c);
  mask.wrapT=T.MirroredRepeatWrapping;
  return mask;
}

function plantGeometry(kind,lod) {
  const pos=[],norm=[],uv=[],indices=[];
  const rand=randomGenerator(kind==='pine'?114:3257);
  function vertex(x,y,z,u,v) {
    pos.push(x,y,z);
    const height=kind==='pine'? .41 : .57;
    const N=new T.Vector3(x,kind==='grass' ? 1.4 : (y-height)*.49+.089,z).normalize();
    norm.push(N.x,N.y,N.z);
    uv.push(u,v);
  }
  // Tapered cylinder/cone, also used to give distant treetops solid volume.
  function taper(y0,y1,r0,r1,sides,trunk){
    const base=pos.length/3, u=trunk ? .45 : .55;
    for(let j=0;j<sides;j++){
      const a=j*2*Math.PI/sides;
      const x=Math.cos(a),z=Math.sin(a);
      vertex(x*r0,y0,z*r0,u,-.5);
      vertex(x*r1,y1,z*r1,u,-.5);
      const i=base+2*j, k=base+2*((j+1)%sides);
      indices.push(i,i+1,k);
      if(r1)indices.push(k,i+1,k+1);
    }
  }
  function card(a,r1,y1,r2,y2,w,x=0,z=0){
    const i=pos.length/3, c=Math.cos(a),s=Math.sin(a);
    for(const side of [-1,1]){
      const u=(side+1)*.5;
      vertex(x+c*r1-s*w*side,y1,z+s*r1+c*w*side,u,0);
      vertex(x+c*r2-s*w*side,y2,z+s*r2+c*w*side,u,1);
    }
    indices.push(i,i+1,i+2,i+1,i+3,i+2);
  }

  if(kind==='grass'){
    for(let i=0;i<3;i++) card(i*1.05,0,-.12,.28,1,.71);
  }else if(lod===2){
    if(kind==='pine')taper(.1,1,.177,0,6,false);
    else {
      taper(.19,.62,.034,.315,6,false);
      taper(.62,1,.315,0,6,false);
    }
  }else if(kind==='pine'){
    taper(-.07,1,.015,.002,lod?4:7,true);
    if(lod)taper(.171,.985,.124,.003,6,false);
    const levels=lod?8:16;
    for(let j=0;j<levels;j++){
      const k=j/levels;
      const r=.217*(1-.84*k)*(.87+.25*rand());
      const y=.265+.711*k;
      const count=lod?5:7;
      for(let i=0;i<count;i++){
        const a=i*6.283/count+j*2.39+rand()*.4;
        const tip=y-(.92*rand()+.17)*r+.038*k;
        card(a,-.007,y+.035*rand(),r*(.83+.47*rand()),tip,r*(lod ? .94 : .665));
      }
    }
  }else{
    taper(-.095,.77,.023,.009,lod?4:7,true);
    const count=lod?13:31;
    for(let i=0;i<count;i++){
      const k=i/count, a=i*2.4, r=Math.sin((k+.16)*2.65)*(.096+rand()*.097);
      const x=r*Math.cos(a), z=r*Math.sin(a), width=(lod ? .25 : .194)*(.83+rand()*.29);
      const y=.366+k*.52+rand()*.07;
      for(let j=0;j<(lod?2:3);j++){
        const tilt=rand()*1.34;
        const u=Math.sin(tilt)*width, v=Math.cos(tilt)*width;
        card(a+j*1.96,-u,y-v,u,y+v,width,x,z);
      }
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geo.setAttribute('normal',new T.Float32BufferAttribute(norm,3));
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

function rockGeometry(lod){
  const geo=new T.IcosahedronGeometry(1,lod===0?2:0);
  const a=geo.attributes.position;
  for(let i=0;i<a.count;i++){
    const x=a.getX(i), y=a.getY(i), z=a.getZ(i);
    const r=1+.14*Math.sin(6*x+z*2)*Math.cos(y*7)+.09*Math.sin(z*5-y*2);
    a.setXYZ(i,r*(x+.21*y),r*(y*.69+.08*x),r*z*.78);
  }
  geo.computeVertexNormals();
  return geo;
}

const propVertex=`
  wPos=(instanceMatrix*vec4(position,1.)).xyz;
  #ifdef MEADOW
    // Keep the command markers visible through tall grass.
    if(selection.z>0.) {
      vec2 foot=instanceMatrix[3].xz;
      float cover=smoothstep(.58,.88,distance(foot,selection.xy));
      if(destination.z>0.)cover*=smoothstep(.34,.62,distance(foot,destination.xy));
      wPos.y=mix(instanceMatrix[3].y,wPos.y,cover);
    }
  #endif
  wNormal=normalize(mat3(instanceMatrix)*normal);
  climate=texture2D(surface,(instanceMatrix[3].xz+span*.5+spacing*.5)/(span+spacing)).ba;
  tint=instanceColor;
  vTex=uv;
  localY=position.y;
`;
const propVaryings=`
  uniform vec3 selection, destination;
  varying vec2 vTex;
  varying vec3 tint;
  varying float localY;
  uniform sampler2D foliage, rock;
`;

function plantMaterial(uniforms,texture,kind){
  const mat=landscapeMaterial({...uniforms,foliage:{value:texture}},propVertex,`
    bool solid=vTex.y<0.;
    bool bark=solid && vTex.x<.5;
    vec4 leaf=texture2D(foliage,vTex);
    #ifdef MEADOW
      if(leaf.a<.085) discard;
      float alpha=smoothstep(.07,.55,leaf.a);
    #else
      if(!solid && leaf.a<.23) discard;
      float alpha=solid ? 1. : smoothstep(.19,.62,leaf.a);
    #endif
    vec3 n=normalize(wNormal);
    vec3 color=bark ? vec3(.34,.254,.178) : tint*mix(.65,1.45,solid ? .62 : leaf.g);
    float ao=.65+.44*clamp(localY,.0,1.);
    float shade=.84+.16*climate.y;
    float sun=sunlight();
    vec3 c=light(color,n,sun)*ao*shade;
    if(!bark)c+=color*(.064+.084*sun);
    gl_FragColor=vec4(atmosphere(c),alpha);
  `,propVaryings);
  mat.side=T.DoubleSide;
  mat.alphaToCoverage=true;
  if(kind==='grass')mat.defines.MEADOW=1;
  return mat;
}

function stoneMaterial(uniforms){
  return landscapeMaterial(uniforms,propVertex,`
    vec3 N=normalize(wNormal);
    vec3 weights=N*N;
    vec3 stone=texture2D(rock,wPos.xz*.37).rgb*weights.y+
      texture2D(rock,wPos.xy*.37).rgb*weights.z+texture2D(rock,wPos.zy*.37).rgb*weights.x;
    vec3 color=mix(stone,vec3(stone.g),.61)*tint;
    color*=.65+.35*smoothstep(-.07,.42,wPos.y);
    color*=.77+.23*smoothstep(0.,.39,localY);
    gl_FragColor=vec4(atmosphere(light(color,N,sunlight())),1.);
  `,propVaryings);
}

// Position, size, angle and colour variation are generated once per seed.
const transform=new T.Object3D();
const color=new T.Color();
function place(mesh,i,kind,x,y,z,scale,angle,t) {
  transform.position.set(x,y,z);
  transform.rotation.y=angle;
  transform.scale.setScalar(scale);
  if(kind==='pine'||kind==='birch'){
    const width=.77+.39*t;
    transform.scale.x*=width;
    transform.scale.z*=1.83-width;
  }
  transform.updateMatrix();
  mesh.setMatrixAt(i,transform.matrix);
  if(kind==='rock')color.setRGB(.86+t*.46,.9+t*.46,.938+t*.47);
  if(kind==='pine')color.setRGB(.112+t*.136,.215+t*.12,.167+t*.06);
  if(kind==='birch')color.setRGB(.186+t*.192,.286+t*.142,.135+t*.051);
  if(kind==='grass')color.setRGB(.22+t*.25,.284+t*.15,.129+t*.087);
  mesh.setColorAt(i,color);
}

export function makeVegetation(root,env,uniforms,at) {
  const batches=[];
  const resources=[];
  const span=TILE*env.step;
  for(const kind of ['pine','birch','rock']){
    const stone=kind==='rock';
    const texture=stone?null:foliageTexture(kind);
    const material=stone?stoneMaterial(uniforms):plantMaterial(uniforms,texture,kind);
    const geometries=stone?[rockGeometry(0),rockGeometry(1)]:[0,1,2].map(lod=>plantGeometry(kind,lod));
    resources.push(material,...geometries);
    const depth=stone?null:new T.MeshDepthMaterial({
      depthPacking:T.RGBADepthPacking,map:texture,alphaTest:.34,side:T.DoubleSide
    });
    if(texture)resources.push(texture,depth);
    for(const patch of env.patches){
      const items=patch[kind];
      if(!items.length)continue;
      const mesh=new T.InstancedMesh(geometries[0],material,items.length/6);
      mesh.name=kind;
      for(let k=0;k<items.length;k+=6)
        place(mesh,k/6,kind,items[k],items[k+1],items[k+2],items[k+3],items[k+4],items[k+5]);
      mesh.castShadow=mesh.receiveShadow=true;
      if(depth)mesh.customDepthMaterial=depth;
      mesh.computeBoundingSphere();
      root.add(mesh);
      batches.push({mesh,geometries,x:patch.x+span/2,z:patch.z+span/2,stone});
    }
  }

  // Tufts are only large enough to see within a few dozen metres. Reuse
  // a fixed buffer for the neighbourhood of the camera when it moves.
  const texture=foliageTexture('grass');
  const blades=plantGeometry('grass',0);
  const material=plantMaterial(uniforms,texture,'grass');
  const grass=new T.InstancedMesh(blades,material,24000);
  const clearingRadiusSq=(partyRadius+.8)**2;
  // The first close-up may contain no grass (open water or a summit).
  grass.setColorAt(0,color);
  resources.push(texture,blades,material);
  grass.frustumCulled=false;
  grass.receiveShadow=true;
  root.add(grass);
  let oldX,oldZ;
  function groundCover(focus,distance){
    grass.visible=distance<84;
    if(!grass.visible)return;
    const cx=Math.round(focus.x/12), cz=Math.round(focus.z/12);
    if(cx===oldX && cz===oldZ)return;
    oldX=cx;oldZ=cz;
    let count=0;
    for(let i=cx-4;i<=cx+4;i++)for(let j=cz-4;j<=cz+4;j++){
      const random=randomGenerator(71637*i+32983*j);
      for(let k=0;k<290;k++){
        const x=12*(i+random()-.5), z=12*(j+random()-.5);
        const y=at(x,z);
        const t=random(), scale=.145+random()**2*.45, yaw=random()*6.28;
        if(y<.09 || y>44 || Math.abs(at(x+.5,z)-y)+Math.abs(at(x,z+.5)-y)>.37)continue;
        const damp=y<.64;
        if(damp && Math.sin(x*.71)+Math.sin(z*1.14)<.35)continue;
        const clearing=(x-env.start.x)**2+(z-env.start.z)**2<clearingRadiusSq;
        place(grass,count++,'grass',x,y-.025,z,scale*(clearing ? .24 : damp ? 2.36 : 1),yaw,t);
      }
    }
    grass.count=count;
    grass.instanceMatrix.needsUpdate=true;
    grass.instanceColor.needsUpdate=true;
  }

  return {
    update(camera,focus,distance,air){
      groundCover(focus,distance);
      for(const {mesh,geometries,x,z,stone} of batches){
        const d=Math.hypot(x-camera.position.x,z-camera.position.z,camera.position.y)-span*.72;
        mesh.visible=(d-distance*.64)*air<693 && (!stone || d<298);
        if(!mesh.visible)continue;
        const lod=d<151 ? 0 : d<524 || stone ? 1 : 2;
        mesh.geometry=geometries[lod];
        mesh.castShadow=lod<2;
      }
    },
    dispose(){
      for(const resource of resources)resource.dispose();
      for(const {mesh} of batches)mesh.dispose();
      grass.dispose();
    }
  };
}
