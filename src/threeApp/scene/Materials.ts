import * as T from 'three';
import { randomGenerator } from '../terrain/Terrain.ts';
import type { Environment } from '../terrain/TerrainTypes';
import type { AssetUrls } from '../worker/WorkerTypes';

export const SUN = new T.Vector3(-1, 0.86, -0.5).normalize();

export async function loadTextures(urls: AssetUrls) {
  // У ImageBitmap ориентация задаётся при декодировании, до загрузки в WebGL.
  const loader = new T.ImageBitmapLoader().setOptions({ imageOrientation: 'flipY', premultiplyAlpha: 'none' });
  const [grass, scree, cliff, rock] = await Promise.all(
    [urls.grass, urls.scree, urls.cliff, urls.rock].map(async (url) => {
      const texture = new T.Texture(await loader.loadAsync(url));
      texture.needsUpdate = true;
      return texture;
    })
  );
  const random = randomGenerator(631);
  const bytes = Uint8Array.from({ length: 256 * 256 * 4 }, () => random() * 256);
  const noise = new T.DataTexture(bytes, 256, 256);
  noise.magFilter = T.LinearFilter;
  noise.minFilter = T.LinearMipmapLinearFilter;
  noise.generateMipmaps = true;
  noise.needsUpdate = true;
  for (const texture of [grass, scree, cliff, rock, noise]) {
    texture.wrapS = texture.wrapT = T.RepeatWrapping;
    texture.anisotropy = 4;
  }
  return { grass, scree, cliff, rock, noise };
}

export type Textures = Awaited<ReturnType<typeof loadTextures>>;
export type SharedUniforms = ReturnType<typeof sharedUniforms>;

export function sharedUniforms(env: Environment, textures: Textures, reflection: T.Texture) {
  const side = env.cells + 1;
  const heights = new T.DataTexture(env.values, side, side, T.RedFormat, T.FloatType);
  const surface = new T.DataTexture(env.field, side, side);
  surface.magFilter = surface.minFilter = T.LinearFilter;
  heights.needsUpdate = surface.needsUpdate = true;
  return {
    grass: { value: textures.grass },
    scree: { value: textures.scree },
    cliff: { value: textures.cliff },
    rock: { value: textures.rock },
    noise: { value: textures.noise },
    heights: { value: heights },
    surface: { value: surface },
    span: { value: env.size },
    spacing: { value: env.step },
    selection: { value: new T.Vector3() },
    source: { value: new T.Vector3() },
    destination: { value: new T.Vector3() },
    range: { value: 100 },
    air: { value: 1 },
    clock: { value: 0 },
    hall: { value: new T.Vector4(env.size, env.size, 1, 0) },
    sunDir: { value: SUN },
    reflection: { value: reflection },
    mirrorMatrix: { value: new T.Matrix4() },
    mirrorAmount: { value: 0 },
  };
}

// All outdoor materials share the same sunlight, distance haze and shadow map.
// Colour calculations use display values throughout, including the reflection.
const shared = `
  uniform float range, air, clock, span, spacing;
  uniform sampler2D surface, noise;
  uniform vec3 sunDir;
  varying vec3 wPos, wNormal;
  varying vec2 climate;
`;

export function landscapeMaterial(
  uniforms: Record<string, T.IUniform>,
  vertex: string,
  fragment: string,
  extra = ''
) {
  return new T.ShaderMaterial({
    uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.lights), ...uniforms },
    lights: true,
    vertexShader:
      shared +
      extra +
      `
      #include <common>
      #include <shadowmap_pars_vertex>
      void main() {
        ${vertex}
        gl_Position=projectionMatrix*viewMatrix*vec4(wPos,1.);
        #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
          vDirectionalShadowCoord[0]=directionalShadowMatrix[0]*vec4(wPos+wNormal*.05,1.);
        #endif
      }`,
    fragmentShader:
      shared +
      extra +
      `
      #include <common>
      #include <packing>
      #include <lights_pars_begin>
      #include <shadowmap_pars_fragment>
      #include <shadowmask_pars_fragment>

      float sunlight(){
        float shade=1.;
        #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
          vec2 uv=abs(vDirectionalShadowCoord[0].xy-.5);
          float fade=max(smoothstep(.39,.5,max(uv.x,uv.y)),smoothstep(220.,405.,range));
          shade=mix(getShadowMask(),1.,fade);
        #endif
        return shade;
      }
      vec3 light(vec3 base, vec3 N, float shade){
        float direct=clamp(dot(N,sunDir)*.97+.16,0.,1.);
        vec3 ambient=vec3(.435,.51,.63)*(.83+.17*N.y);
        vec3 c=base*(ambient+vec3(.86,.738,.538)*direct*shade);
        return c;
      }
      vec3 atmosphere(vec3 c){
        float dist=length(cameraPosition-wPos);
        float depth=max(dist-range*.64,0.)*air;
        float mist=1.-exp(-.00215*depth);
        float horizon=smoothstep(224.,614.,depth);
        vec3 haze=mix(vec3(.58,.705,.79),vec3(.86,.888,.875),horizon);
        return mix(c,haze,max(mist,horizon));
      }
      void main() {
        ${fragment}
      }`,
  });
}

export function hallMaterial(uniforms: SharedUniforms, atlas: T.Texture) {
  const material = landscapeMaterial(
    { ...uniforms, atlas: { value: atlas }, selected: { value: false }, preview: { value: 0 } },
    `
      wPos=(modelMatrix*vec4(position,1.)).xyz;
      wNormal=vec3(0.,1.,0.);
      paint=color.rgb;
      vTex=uv;
      height=position.y;
    `,
    `
      vec3 n=normalize(cross(dFdx(wPos),dFdy(wPos)));
      vec3 base=sRGBTransferOETF(vec4(texture2D(atlas,vTex).rgb*paint,1.)).rgb;
      vec3 c=light(base,n,sunlight())+base*(.16+.1*max(n.y,0.));
      c*=mix(.54,1.,smoothstep(-.06,.48,height));
      if(preview != 0.) {
        vec3 tint=preview > 0. ? vec3(.40,1.,.65) : vec3(1.,.19,.12);
        float rim=pow(1.-abs(dot(n,normalize(cameraPosition-wPos))),3.);
        gl_FragColor=vec4(mix(c*1.1,tint,.25+.45*rim)+.02,.68);
        return;
      }
      if(selected) {
        float rim=1.-abs(dot(n,normalize(cameraPosition-wPos)));
        c=mix(c,vec3(1.,.79,.25),.08+.5*rim*rim);
      }
      gl_FragColor=vec4(atmosphere(c),1.);
    `,
    `uniform sampler2D atlas; uniform bool selected; uniform float preview; varying vec2 vTex; varying vec3 paint; varying float height;`
  );
  material.vertexColors = true;
  material.side = T.DoubleSide;
  return material;
}

export function workerMaterial(uniforms: SharedUniforms, crowd?: { shader: string; uniforms: Record<string, T.IUniform> }) {
  const material = landscapeMaterial(
    uniforms,
    crowd ? `
    int id=int(cameraPosition.y<0. ? rows.y : rows.x);
    wPos=animatedPosition(id);
    wNormal=vec3(0.,1.,0.);
    paint=color.rgb;
    dye=mix(vec3(1.),texelFetch(people,ivec2(mask>1.5 ? 3 : 2,id),0).rgb,min(mask,1.));
    ` : `
    #include <begin_vertex>
    #include <skinbase_vertex>
    #include <skinning_vertex>
    wPos=(modelMatrix*vec4(transformed,1.)).xyz;
    wNormal=vec3(0.,1.,0.);
    paint=color.rgb;
  `,
    `
    // The Blender meshes store linear vertex paint and baked occlusion.
    // Reconstruct the flat face normal without splitting the vertices.
    vec3 n=normalize(cross(dFdx(wPos),dFdy(wPos)));
    vec3 base=sRGBTransferOETF(vec4(paint,1.)).rgb;
    ${crowd ? 'base=min(base*dye,vec3(1.));' : ''}
    float fill=.16+.18*max(0.,dot(n,normalize(cameraPosition-wPos)));
    vec3 c=light(base,n,sunlight())+base*fill;
    gl_FragColor=vec4(atmosphere(c),1.);
  `,
    `
    #include <skinning_pars_vertex>
    varying vec3 paint;
    ${crowd ? 'varying vec3 dye;' : ''}
  `
  );
  material.vertexColors = true;
  if (crowd) {
    material.vertexShader = crowd.shader + material.vertexShader;
    Object.assign(material.uniforms, crowd.uniforms);
  }
  material.side = T.DoubleSide;
  return material;
}

const gridVertex = `
  vec2 xz=instanceMatrix[3].xz+position.xz*spacing;
  ivec2 ij=ivec2((xz+span*.5)/spacing+.5);
  float h=texelFetch(heights,ij,0).r;
  wNormal=vec3(0.,1.,0.);
  wPos=vec3(xz.x,h,xz.y);
`;

export function groundMaterial(uniforms: SharedUniforms) {
  return landscapeMaterial(
    uniforms,
    gridVertex,
    `
    if(cameraPosition.y<0. && wPos.y<0.) discard;
    vec2 p=wPos.xz;
    float h=wPos.y;
    vec4 data=texture2D(surface,(p+span*.5+spacing*.5)/(span+spacing));
    vec2 slope=data.rg*2.-1.;
    vec3 N=vec3(slope.x,sqrt(max(.0,1.-dot(slope,slope))),slope.y);
    vec3 fine=texture2D(grass,p*.089).rgb;
    float soil=dot(fine,vec3(.29,.64,.07))-.244;
    float grit=dot(texture2D(scree,p*.143).rgb,vec3(.36,.5,.14))-.47;
    vec3 cloud=texture2D(noise,p/17500.).rgb-.5;
    vec3 tufts=texture2D(noise,p/373.).rgb-.5;
    vec3 speckle=texture2D(noise,p/75.).rgb-.5;
    float grain=texture2D(noise,p/1540.).g-.5+.54*tufts.y+.45*speckle.x;
    float moisture=data.b+.22*cloud.b+.16*grain+.60*soil+.11*tufts.r;
    float alpine=smoothstep(17.,36.,h);
    float dry=smoothstep(.06,.68,.78-moisture+alpine*.32);
    vec3 grassColor=mix(vec3(.212,.321,.176),vec3(.593,.542,.296),dry);
    grassColor*=1.+soil*1.88+.20*grain+.16*cloud.r+.12*tufts.b+.19*speckle.r;
    grassColor+=grit*.17;
    grassColor=mix(grassColor,vec3(.245,.251,.161)+soil,.33*smoothstep(.59,.83,moisture));

    // Project the strata onto cliff faces, and keep gravel on horizontal beds.
    vec3 weights=pow(abs(N),vec3(3.));
    weights/=max(dot(weights,vec3(1.)),.001);
    vec2 shift=vec2(1.33,-.79)*(cloud.r*4.+grain*.4)+tufts.xz*.21;
    vec2 face=p+shift;
    float strata=texture2D(cliff,vec2(face.y,h+.31*face.y+shift.y)*.048).r*weights.x
                +texture2D(cliff,vec2(face.x,h-.24*face.x+shift.y)*.048).r*weights.z
                +texture2D(cliff,face*.042).r*weights.y;
    float stone=texture2D(rock,(p+vec2(.3,1.)*h)*.12).g;
    float chips=(strata-.52)*.64+(stone-.37)*.85+.65*grit+.18*tufts.g;
    float steep=1.-N.y;
    float cliffMask=smoothstep(.09,.32,steep+.19*alpine+.115*grain-.22*chips);
    vec3 crag=mix(vec3(.365,.35,.313),vec3(.485,.483,.456),alpine);
    crag+=.62*chips+.11*grain;
    vec3 ground=mix(grassColor,crag,cliffMask);
    // Утоптанная земля перед входом и контактная тень под фундаментом.
    vec2 local=mat2(hall.z,hall.w,-hall.w,hall.z)*(p-hall.xy);
    vec2 edge=abs(local)-vec2(4.,3.);
    float wall=max(edge.x,edge.y);
    float yard=length((local-vec2(0.,5.))*vec2(.81,.65));
    float dirt=1.-smoothstep(.2,1.9,min(wall+.58,yard-1.47)+.95*grain+.84*soil);
    ground=mix(ground,vec3(.47,.37,.253)+.39*grit+.18*grain,dirt);
    ground*=.56+.44*smoothstep(-.12,.54,wall);
    float gravel=1.-smoothstep(.21,1.43,h+.38*grain+.54*grit+.18*cloud.g);
    vec3 bank=vec3(.557,.496,.383)+.78*grit+.29*chips;
    bank*=.69+.33*smoothstep(-.05,.51,h+.2*grain);
    ground=mix(ground,bank,gravel*(1.-cliffMask*.85));
    float snow=smoothstep(32.,44.,h+5.*cloud.r+5.*grain+7.*chips-34.*steep+3.*N.x);
    snow*=1.-smoothstep(.31,.77,steep+.14*grain-.26*chips);
    ground=mix(ground,vec3(.88,.9,.921)+.19*chips+.058*grain,snow);
    float cloudShadow=1.-.24*smoothstep(.05,.46,cloud.g+.18*grain);
    float lit=sunlight()*cloudShadow;
    float shade=data.a;
    vec3 c=light(ground,N,lit)*mix(vec3(.08,.16,.28),vec3(1.),shade);
    // Draw the marks on the actual terrain so they follow slopes and ridges.
    if(selection.z>0. || source.z>0.) {
      float r=max(max(.52,source.z),range*.007);
      float width=source.z>0. ? min(r,.28+range*.024) : r;
      float feather=max(.009,range*.001);
      float radius=distance(p,source.z>0. ? source.xy : selection.xy);
      float rim=abs(radius-r);
      c=mix(c,vec3(1.,.73,.19),.14*(1.-smoothstep(r-feather,r,radius)));
      c=mix(c,vec3(.16,.095,.03),1.-smoothstep(.062*width,.062*width+feather,rim));
      c=mix(c,vec3(1.,.875,.41),1.-smoothstep(.035*width,.035*width+feather,rim));
      if(destination.z>0.) {
        float target=distance(p,destination.xy);
        float dotRing=min(abs(target-.48*r),target*.4);
        c=mix(c,vec3(1.,.94,.69),1.-smoothstep(.043*r,.043*r+feather,dotRing));
      }
    }
    gl_FragColor=vec4(atmosphere(c),1.);
  `,
    `
    uniform vec3 selection, destination, source;
    uniform vec4 hall;
    uniform sampler2D heights, grass, cliff, rock, scree;
  `
  );
}

export function waterMaterial(uniforms: SharedUniforms) {
  const water = landscapeMaterial(
    uniforms,
    gridVertex +
      `
    bed=-h;
    wPos.y=0.;
    wNormal=vec3(0.,1.,0.);
    // The entire outermost row is below water. Extend only this row.
    if(abs(xz.x)>=span*.5) wPos.x*=12.;
    if(abs(xz.y)>=span*.5) wPos.z*=12.;
    mirrorCoord=mirrorMatrix*vec4(wPos,1.);
  `,
    `
    vec2 p=wPos.xz;
    float t=clock;
    float rim=max(abs(p.x),abs(p.y))-span*.5;
    float d=mix(max(.0,bed),7.,smoothstep(-6.,1.,rim));
    vec3 eye=normalize(cameraPosition-wPos);
    vec2 warp=texture2D(noise,p/540.+t*.0012).xy-.5;
    vec2 flow=p+warp*.45;
    vec2 a=texture2D(noise,flow/vec2(88.,39.)+vec2(.004,-.009)*t).rg;
    vec2 b=texture2D(noise,flow/vec2(185.,74.)-vec2(.001,-.003)*t).ba;
    vec2 wave=(a+b-1.)+.48*warp;
    vec3 normal=normalize(vec3(wave.x*.16,1.,wave.y*.19));
    float facing=clamp(dot(eye,normal),.0,1.);
    float fresnel=.14+.81*pow(1.-facing,3.);
    vec2 uv=mirrorCoord.xy/mirrorCoord.w*.5+.5;
    float strength=min(1.,74./max(1.,length(cameraPosition-wPos)));
    vec3 reflected=texture2D(reflection,clamp(uv+wave*.034*strength,.002,.998)).rgb;
    float sky=1.-smoothstep(.0,.44,eye.y);
    vec3 airColor=mix(vec3(.48,.666,.802),vec3(.86,.888,.875),sky);
    reflected=mix(airColor,reflected,mirrorAmount);
    float sun=sunlight();
    float shallow=1.-smoothstep(.05,3.8,d+.15*warp.r);
    vec3 blue=mix(vec3(.048,.205,.251),vec3(.135,.40,.377),shallow);
    blue=mix(blue,vec3(.049,.15,.182),smoothstep(4.5,8.,d));
    blue*=.67+.33*sun;
    vec3 c=mix(blue,reflected,fresnel);
    float sparkle=pow(max(0.,dot(normal,normalize(eye+sunDir))),350.);
    c+=vec3(1.,.917,.706)*sparkle*1.6*sun;
    c+=.055*wave.y+.015*warp.y;
    float edge=1.-smoothstep(.0,.21,d+.14*wave.y);
    c+=edge*vec3(.28,.26,.185);
    gl_FragColor=vec4(atmosphere(c),.42+.58*smoothstep(0.,1.32,d));
  `,
    `
    uniform sampler2D heights, reflection;
    uniform mat4 mirrorMatrix;
    uniform float mirrorAmount;
    varying float bed;
    varying vec4 mirrorCoord;
  `
  );
  water.transparent = true;
  water.depthWrite = false;
  return water;
}

export function makeSky(noise: T.Texture) {
  const material = new T.ShaderMaterial({
    uniforms: { noise: { value: noise }, sunDir: { value: SUN } },
    vertexShader: `
      varying vec3 dir;
      void main(){
        dir=position;
        gl_Position=(projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.)).xyww;
      }`,
    fragmentShader: `
      varying vec3 dir;
      uniform sampler2D noise;
      uniform vec3 sunDir;
      void main(){
        vec3 ray=normalize(dir);
        float elevation=max(ray.y,0.);
        float blue=1.-exp(-elevation*4.);
        vec3 color=mix(vec3(.86,.888,.875),vec3(.291,.538,.75),blue);
        vec2 p=ray.xz/(elevation+.05);
        float clouds=texture2D(noise,p*.015).r*.52+texture2D(noise,p*.032).r*.29
          +texture2D(noise,p*.071).g*.13+texture2D(noise,p*.146).a*.06;
        color=mix(color,vec3(1.,.974,.921),smoothstep(.44,.67,clouds)*blue*.84);
        color+=.26*pow(max(0.,dot(ray,sunDir)),12.);
        gl_FragColor=vec4(color,1.);
      }`,
    depthWrite: false,
    side: T.BackSide,
  });
  const sky = new T.Mesh(new T.SphereGeometry(20, 24, 16), material);
  sky.frustumCulled = false;
  sky.renderOrder = -1;
  return sky;
}
