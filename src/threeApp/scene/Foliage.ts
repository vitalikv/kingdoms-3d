import * as T from 'three';
import { randomGenerator, TILE } from '../terrain/Terrain';
import { landscapeMaterial, type SharedUniforms } from './Materials';
import { partyRadius } from '../units/Roster';
import { pickProp, type PropBatch, type PropHit } from '../interaction/PropPicking';
import { isTree, staysAfterHarvest } from '../terrain/Resources';
import { hallClearance } from '../terrain/TownHall';
import { getContext2D } from './Canvas2D';
import { PROP_KINDS, type Environment, type HeightSampler, type PropKind } from '../terrain/TerrainTypes';

type Plant = 'pine' | 'birch' | 'grass';
const sceneryModels = { berry: 'BerryBush', clay: 'ClayDeposit', ironOre: 'IronDeposit', gold: 'GoldDeposit' };

interface Batch extends PropBatch {
  geometries: T.BufferGeometry[];
  x: number;
  z: number;
}

// A branch, a spray of leaves and a clump of meadow grass. Each mask is
// generated once and shared by the colour pass and the shadow caster.
function foliageTexture(kind: Plant) {
  const rand = randomGenerator(23017);
  const c = new OffscreenCanvas(256, 256);
  const g = getContext2D(c);
  const gray = (v: number) => 'rgb(' + v + ',' + v + ',' + v + ')';
  function stroke(x: number, y: number, u: number, v: number, w: number, color: number) {
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(u, v);
    g.strokeStyle = gray(color);
    g.lineWidth = w;
    g.stroke();
  }
  g.lineCap = 'round';
  if (kind === 'pine') {
    stroke(128, 256, 128, 9, 6, 137);
    for (let i = 0; i < 15; i++) {
      const t = i / 15,
        y = 236 - t * 220;
      for (const sign of [-1, 1]) {
        const length = (0.32 + 0.78 * rand()) * Math.pow(1 - t, 0.55);
        const dx = 105 * sign * length,
          dy = -length * (34 + rand() * 74);
        stroke(128, y, 128 + dx, y + dy, 4, 125);
        for (let j = 0; j < 14; j++) {
          const a = j / 14,
            x = 128 + dx * a,
            v = y + dy * a;
          const scale = (1.34 - a) * (0.59 + rand()) * (1 - t * 0.58);
          const angle = Math.atan2(dy, dx) + (j % 2 ? 1 : -1) * (0.42 + rand() * 0.65);
          const u = x + Math.cos(angle) * 29 * scale,
            w = v + Math.sin(angle) * 29 * scale;
          stroke(x, v, u, w, 2 + rand() * 4, 82 + rand() * 123);
          for (let k = 0; k < 6; k++) {
            const l = rand();
            stroke(
              x + (u - x) * l,
              v + (w - v) * l,
              u + rand() * 19 - 9,
              w + rand() * 19 - 9,
              1 + rand() * 2,
              90 + rand() * 165
            );
          }
        }
      }
    }
  } else if (kind === 'birch') {
    for (let i = 0; i < 70; i++) {
      const angle = rand() * 6.28,
        r = 90 * Math.sqrt(rand());
      const x = 128 + Math.cos(angle) * r,
        y = 123 + Math.sin(angle) * r;
      const shade = 77 + 108 * rand() + r * 0.46;
      for (let j = 0; j < 20; j++) {
        g.beginPath();
        g.ellipse(x + rand() * 45 - 23, y + rand() * 47 - 22, 2 + rand() * 5, 3 + rand() * 7, rand() * 3, 0, 6.29);
        g.fillStyle = gray(shade + rand() * 65 - 27);
        g.fill();
      }
    }
  } else {
    for (let i = 0; i < 63; i++) {
      const x = 45 + rand() * 166,
        dx = (x - 128) * 0.49 + rand() * 55 - 28;
      const y = 15 + rand() * 209;
      g.beginPath();
      g.moveTo(x, 256);
      g.quadraticCurveTo(x + dx * 0.27, y, x + dx, y);
      g.quadraticCurveTo(x + dx * 0.3 + 3, y, x + 1 + rand() * 3, 256);
      g.fillStyle = gray(125 + rand() * 130);
      g.fill();
    }
  }
  const mask = new T.CanvasTexture(c);
  mask.wrapT = T.MirroredRepeatWrapping;
  return mask;
}

function plantGeometry(kind: Plant, lod: number) {
  const pos: number[] = [],
    norm: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  const rand = randomGenerator(kind === 'pine' ? 114 : 3257);
  function vertex(x: number, y: number, z: number, u: number, v: number) {
    pos.push(x, y, z);
    const height = kind === 'pine' ? 0.41 : 0.57;
    const N = new T.Vector3(x, kind === 'grass' ? 1.4 : (y - height) * 0.49 + 0.089, z).normalize();
    norm.push(N.x, N.y, N.z);
    uv.push(u, v);
  }
  // Tapered cylinder/cone, also used to give distant treetops solid volume.
  function taper(y0: number, y1: number, r0: number, r1: number, sides: number, trunk: boolean) {
    const base = pos.length / 3,
      u = trunk ? 0.45 : 0.55;
    for (let j = 0; j < sides; j++) {
      const a = (j * 2 * Math.PI) / sides;
      const x = Math.cos(a),
        z = Math.sin(a);
      vertex(x * r0, y0, z * r0, u, -0.5);
      vertex(x * r1, y1, z * r1, u, -0.5);
      const i = base + 2 * j,
        k = base + 2 * ((j + 1) % sides);
      indices.push(i, i + 1, k);
      if (r1) indices.push(k, i + 1, k + 1);
    }
  }
  function card(a: number, r1: number, y1: number, r2: number, y2: number, w: number, x = 0, z = 0) {
    const i = pos.length / 3,
      c = Math.cos(a),
      s = Math.sin(a);
    for (const side of [-1, 1]) {
      const u = (side + 1) * 0.5;
      vertex(x + c * r1 - s * w * side, y1, z + s * r1 + c * w * side, u, 0);
      vertex(x + c * r2 - s * w * side, y2, z + s * r2 + c * w * side, u, 1);
    }
    indices.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
  }

  if (kind === 'grass') {
    for (let i = 0; i < 3; i++) card(i * 1.05, 0, -0.12, 0.28, 1, 0.71);
  } else if (lod === 2) {
    if (kind === 'pine') taper(0.1, 1, 0.177, 0, 6, false);
    else {
      taper(0.19, 0.62, 0.034, 0.315, 6, false);
      taper(0.62, 1, 0.315, 0, 6, false);
    }
  } else if (kind === 'pine') {
    taper(-0.07, 1, 0.015, 0.002, lod ? 4 : 7, true);
    if (lod) taper(0.171, 0.985, 0.124, 0.003, 6, false);
    const levels = lod ? 8 : 16;
    for (let j = 0; j < levels; j++) {
      const k = j / levels;
      const r = 0.217 * (1 - 0.84 * k) * (0.87 + 0.25 * rand());
      const y = 0.265 + 0.711 * k;
      const count = lod ? 5 : 7;
      for (let i = 0; i < count; i++) {
        const a = (i * 6.283) / count + j * 2.39 + rand() * 0.4;
        const tip = y - (0.92 * rand() + 0.17) * r + 0.038 * k;
        card(a, -0.007, y + 0.035 * rand(), r * (0.83 + 0.47 * rand()), tip, r * (lod ? 0.94 : 0.665));
      }
    }
  } else {
    taper(-0.095, 0.77, 0.023, 0.009, lod ? 4 : 7, true);
    const count = lod ? 13 : 31;
    for (let i = 0; i < count; i++) {
      const k = i / count,
        a = i * 2.4,
        r = Math.sin((k + 0.16) * 2.65) * (0.096 + rand() * 0.097);
      const x = r * Math.cos(a),
        z = r * Math.sin(a),
        width = (lod ? 0.25 : 0.194) * (0.83 + rand() * 0.29);
      const y = 0.366 + k * 0.52 + rand() * 0.07;
      for (let j = 0; j < (lod ? 2 : 3); j++) {
        const tilt = rand() * 1.34;
        const u = Math.sin(tilt) * width,
          v = Math.cos(tilt) * width;
        card(a + j * 1.96, -u, y - v, u, y + v, width, x, z);
      }
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new T.Float32BufferAttribute(norm, 3));
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

function rockGeometry(lod: number) {
  const geo = new T.IcosahedronGeometry(1, lod === 0 ? 2 : 0);
  const a = geo.attributes.position;
  for (let i = 0; i < a.count; i++) {
    const x = a.getX(i),
      y = a.getY(i),
      z = a.getZ(i);
    const r = 1 + 0.14 * Math.sin(6 * x + z * 2) * Math.cos(y * 7) + 0.09 * Math.sin(z * 5 - y * 2);
    a.setXYZ(i, r * (x + 0.21 * y), r * (y * 0.69 + 0.08 * x), r * z * 0.78);
  }
  geo.computeVertexNormals();
  return geo;
}

function stumpGeometry() {
  const geo = new T.CylinderGeometry(.17, .21, .46, 11).translate(0, .35, 0);
  const color = new T.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 3), 3);
  const bark = new T.Color('#69442c'), cut = new T.Color('#dba963');
  for (let i = 0; i < color.count; i++) {
    const c = geo.attributes.normal.getY(i) > .5 ? cut : bark;
    color.setXYZ(i, c.r, c.g, c.b);
  }
  geo.setAttribute('color', color);
  return geo;
}

// В обеих версиях BerryBush красные ягоды и чашелистики имеют
// собственные треугольники. Сохраняем ветки и листву исходной модели.
function pickedBush(source: T.BufferGeometry) {
  const geo = source.clone(), color = geo.attributes.color;
  const triangles = geo.index!.array, keep = [];
  for (let i = 0; i < triangles.length; i += 3) {
    const v = triangles[i];
    if (color.getX(v) > 3 * color.getY(v)) continue;
    keep.push(v, triangles[i + 1], triangles[i + 2]);
  }
  return geo.setIndex(keep);
}

const propVertex = `
  wPos=(instanceMatrix*vec4(position,1.)).xyz;
  vec2 foot=instanceMatrix[3].xz;
  marked=source.z>0. && distance(foot,source.xy)<.001 ? 1. : 0.;
  #ifdef MEADOW
    // Keep the command markers visible through tall grass.
    if(selection.z>0. || source.z>0.) {
      float cover=source.z>0. ? smoothstep(source.z+.06,source.z+.36,distance(foot,source.xy))
                               : smoothstep(.58,.88,distance(foot,selection.xy));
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
const propVaryings = `
  uniform vec3 selection, destination, source;
  varying vec2 vTex;
  varying vec3 tint;
  varying float localY, marked;
  uniform sampler2D foliage, rock;
  vec3 highlight(vec3 c,vec3 n) {
    if(marked<.5) return c;
    float edge=1.-abs(dot(n,normalize(cameraPosition-wPos)));
    return mix(c,vec3(1.,.79,.25),.1+.52*edge*edge);
  }
`;

function plantMaterial(uniforms: SharedUniforms, texture: T.Texture, kind: Plant, worker: T.Vector3) {
  const mat = landscapeMaterial(
    { ...uniforms, foliage: { value: texture }, worker: { value: worker } },
    propVertex,
    `
    bool solid=vTex.y<0.;
    bool bark=solid && vTex.x<.5;
    vec4 leaf=texture2D(foliage,vTex);
    #ifdef MEADOW
      if(leaf.a<.085) discard;
      float alpha=smoothstep(.07,.55,leaf.a);
    #else
      if(!solid && leaf.a<.23) discard;
      float alpha=solid ? 1. : smoothstep(.19,.62,leaf.a);
      // Прореживаем только ветви перед выбранным работником. Ствол и тени остаются.
      if(!solid && worker.y>0. && cameraPosition.y>0.) {
        vec3 sight=worker-cameraPosition;
        vec3 point=wPos-cameraPosition;
        float t=dot(point,sight)/dot(sight,sight);
        if(t>0. && t<1.) {
          alpha*=smoothstep(1.,1.62,length(point-sight*t)/t);
          if(alpha<.09) discard;
        }
      }
    #endif
    vec3 n=normalize(wNormal);
    vec3 color=bark ? vec3(.34,.254,.178) : tint*mix(.65,1.45,solid ? .62 : leaf.g);
    float ao=.65+.44*clamp(localY,.0,1.);
    float shade=.84+.16*climate.y;
    float sun=sunlight();
    vec3 c=light(color,n,sun)*ao*shade;
    if(!bark)c+=color*(.064+.084*sun);
    gl_FragColor=vec4(atmosphere(highlight(c,n)),alpha);
  `,
    propVaryings + 'uniform vec3 worker;'
  );
  mat.side = T.DoubleSide;
  mat.alphaToCoverage = true;
  if (kind === 'grass') mat.defines.MEADOW = 1;
  return mat;
}

function stoneMaterial(uniforms: SharedUniforms) {
  return landscapeMaterial(
    uniforms,
    propVertex,
    `
    vec3 N=normalize(wNormal);
    vec3 weights=N*N;
    vec3 stone=texture2D(rock,wPos.xz*.37).rgb*weights.y+
      texture2D(rock,wPos.xy*.37).rgb*weights.z+texture2D(rock,wPos.zy*.37).rgb*weights.x;
    vec3 color=mix(stone,vec3(stone.g),.61)*tint;
    color*=.65+.35*smoothstep(-.07,.42,wPos.y);
    color*=.77+.23*smoothstep(0.,.39,localY);
    gl_FragColor=vec4(atmosphere(highlight(light(color,N,sunlight()),N)),1.);
  `,
    propVaryings
  );
}

function resourceMaterial(uniforms: SharedUniforms, mineral: boolean) {
  const material = landscapeMaterial(
    uniforms,
    propVertex + 'paint=color.rgb;',
    `
      vec3 n=normalize(cross(dFdx(wPos),dFdy(wPos)));
      vec3 base=sRGBTransferOETF(vec4(paint,1.)).rgb*tint;
      #ifdef MINERAL
        vec3 chips=texture2D(rock,(wPos.xz+wPos.y*vec2(.73,-.84))*.43).rgb;
        base*=.69+.75*chips.g;
      #endif
      vec3 c=(light(base,n,sunlight())+.18*base)*mix(.65,1.,smoothstep(.0,.48,localY));
      gl_FragColor=vec4(atmosphere(highlight(c,n)),1.);
    `,
    propVaryings + 'varying vec3 paint;'
  );
  material.vertexColors = true;
  material.side = T.DoubleSide;
  if (mineral) material.defines.MINERAL = 1;
  return material;
}

export class Foliage {
  public readonly worker = new T.Vector3();
  private readonly batches: Batch[] = [];
  private readonly resources: (T.Material | T.Texture | T.BufferGeometry)[] = [];
  private readonly transform = new T.Object3D();
  private readonly color = new T.Color();
  private readonly span: number;
  private readonly at: HeightSampler;
  private readonly env: Environment;
  private readonly grass: T.InstancedMesh;
  private readonly bush: T.ShaderMaterial;
  private stump?: T.BufferGeometry;
  private picked?: T.BufferGeometry[];
  private oldX?: number;
  private oldZ?: number;

  constructor(root: T.Group, env: Environment, uniforms: SharedUniforms, at: HeightSampler, scenery: T.Object3D) {
    this.at = at;
    this.env = env;
    this.span = TILE * env.step;
    const { batches, resources, span } = this;
    const bush = this.bush = resourceMaterial(uniforms, false);
    const mineral = resourceMaterial(uniforms, true);
    resources.push(bush, mineral);
    for (const kind of PROP_KINDS) {
      let material: T.ShaderMaterial;
      let geometries: T.BufferGeometry[];
      let depth: T.MeshDepthMaterial | undefined;
      let mask: ImageData | undefined;
      if (kind === 'rock') {
        material = stoneMaterial(uniforms);
        geometries = [rockGeometry(0), rockGeometry(1)];
        resources.push(material, ...geometries);
      } else if (isTree(kind)) {
        const texture = foliageTexture(kind);
        const canvas = texture.image as OffscreenCanvas;
        mask = getContext2D(canvas).getImageData(0, 0, canvas.width, canvas.height);
        material = plantMaterial(uniforms, texture, kind, this.worker);
        geometries = [0, 1, 2].map((lod) => plantGeometry(kind, lod));
        depth = new T.MeshDepthMaterial({
          depthPacking: T.RGBADepthPacking,
          map: texture,
          alphaTest: 0.34,
          side: T.DoubleSide,
        });
        resources.push(material, ...geometries, texture, depth);
      } else {
        // Геометрия GLB принадлежит RendererManager и используется на следующих картах.
        material = kind === 'berry' ? bush : mineral;
        geometries = ['', 'Low'].map((suffix) => {
          const name = sceneryModels[kind] + suffix;
          const model = scenery.getObjectByName(name);
          if (!(model instanceof T.Mesh)) throw new Error('Не найдена модель ' + name);
          return model.geometry;
        });
      }
      for (const patch of env.patches) {
        const items = patch[kind];
        if (!items.length) continue;
        const mesh = new T.InstancedMesh(geometries[0], material, items.length / 6);
        mesh.name = kind;
        for (let k = 0; k < items.length; k += 6)
          this.place(
            mesh,
            k / 6,
            kind,
            items[k],
            items[k + 1],
            items[k + 2],
            items[k + 3],
            items[k + 4],
            items[k + 5]
          );
        mesh.castShadow = mesh.receiveShadow = true;
        if (depth) mesh.customDepthMaterial = depth;
        mesh.computeBoundingSphere();
        root.add(mesh);
        batches.push({ mesh, geometries, x: patch.x + span / 2, z: patch.z + span / 2, kind, patch, mask });
      }
    }

    // Буфер травы перемещается вместе с камерой.
    const texture = foliageTexture('grass');
    const blades = plantGeometry('grass', 0);
    const material = plantMaterial(uniforms, texture, 'grass', this.worker);
    const grass = new T.InstancedMesh(blades, material, 24000);
    this.grass = grass;
    // Создаём буфер цвета даже для участков без травы.
    grass.setColorAt(0, this.color);
    resources.push(texture, blades, material);
    grass.frustumCulled = false;
    grass.receiveShadow = true;
    root.add(grass);
  }

  private place(
    mesh: T.InstancedMesh,
    i: number,
    kind: PropKind | 'grass',
    x: number,
    y: number,
    z: number,
    scale: number,
    angle: number,
    t: number
  ): void {
    const { transform, color } = this;
    transform.position.set(x, y, z);
    transform.rotation.y = angle;
    transform.scale.setScalar(scale);
    if (kind === 'pine' || kind === 'birch') {
      const width = 0.77 + 0.39 * t;
      transform.scale.x *= width;
      transform.scale.z *= 1.83 - width;
    }
    transform.updateMatrix();
    mesh.setMatrixAt(i, transform.matrix);
    color.setScalar(0.89 + t * 0.21);
    if (kind === 'rock') color.setRGB(0.86 + t * 0.46, 0.9 + t * 0.46, 0.938 + t * 0.47);
    if (kind === 'pine') color.setRGB(0.112 + t * 0.136, 0.215 + t * 0.12, 0.167 + t * 0.06);
    if (kind === 'birch') color.setRGB(0.186 + t * 0.192, 0.286 + t * 0.142, 0.135 + t * 0.051);
    if (kind === 'grass') color.setRGB(0.22 + t * 0.25, 0.284 + t * 0.15, 0.129 + t * 0.087);
    mesh.setColorAt(i, color);
  }

  public refreshSite(): void {
    this.oldX = this.oldZ = undefined;
    const { hall } = this.env;
    if (!hall) return;
    for (const { x, z, kind, patch, mesh } of this.batches) {
      if (Math.max(Math.abs(x - hall.x), Math.abs(z - hall.z)) > this.span / 2 + 14) continue;
      const items = patch[kind];
      for (let k = 0; k < items.length; k += 6)
        mesh.instanceMatrix.array[(k / 6) * 16 + 13] = items[k + 1];
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }

  public deplete({ patch, kind, index }: PropHit): void {
    const original = this.batches.find(b => b.patch === patch && b.kind === kind && !b.indices)!;
    const { mesh } = original;
    // Убираем ровно один экземпляр без сдвига индексов остальных поручений.
    mesh.setMatrixAt(index, new T.Matrix4().makeScale(0, 0, 0));
    mesh.instanceMatrix.needsUpdate = true;
    if (!staysAfterHarvest(kind)) return;
    let batch = this.batches.find(b => b.patch === patch && b.kind === kind && b.indices);
    if (!batch) {
      if (kind === 'berry' && !this.picked) {
        this.picked = original.geometries.map(pickedBush);
        this.resources.push(...this.picked);
      } else if (isTree(kind) && !this.stump) {
        this.stump = stumpGeometry();
        this.resources.push(this.stump);
      }
      const geometries = kind === 'berry' ? this.picked! : [this.stump!, this.stump!];
      const remains = new T.InstancedMesh(geometries[0], this.bush, mesh.count);
      remains.count = 0;
      remains.visible = mesh.visible;
      remains.castShadow = remains.receiveShadow = true;
      batch = { mesh: remains, geometries, x: original.x, z: original.z, kind, patch, indices: [] };
      this.batches.push(batch);
      mesh.parent!.add(remains);
    }
    const items = patch[kind], i = index * 6;
    const scale = kind === 'berry' ? items[i + 3] : .72 + items[i + 3] * .04;
    const remains = batch.mesh;
    batch.indices!.push(index);
    this.place(remains, remains.count++, 'berry', items[i], items[i + 1], items[i + 2], scale, items[i + 4], items[i + 5]);
    remains.instanceMatrix.needsUpdate = remains.instanceColor!.needsUpdate = true;
    remains.computeBoundingSphere();
  }

  private groundCover(focus: T.Vector3, distance: number): void {
    const { grass, at, env: { start, hall } } = this;
    const clearingRadiusSq = (partyRadius + 0.8) ** 2;
    grass.visible = distance < 84;
    if (!grass.visible) return;
    const cx = Math.round(focus.x / 12),
      cz = Math.round(focus.z / 12);
    if (cx === this.oldX && cz === this.oldZ) return;
    this.oldX = cx;
    this.oldZ = cz;
    let count = 0;
    for (let i = cx - 4; i <= cx + 4; i++)
      for (let j = cz - 4; j <= cz + 4; j++) {
        const random = randomGenerator(71637 * i + 32983 * j);
        for (let k = 0; k < 290; k++) {
          const x = 12 * (i + random() - 0.5),
            z = 12 * (j + random() - 0.5);
          const y = at(x, z);
          const t = random(),
            scale = 0.145 + random() ** 2 * 0.45,
            yaw = random() * 6.28;
          if (y < 0.09 || y > 44 || Math.abs(at(x + 0.5, z) - y) + Math.abs(at(x, z + 0.5) - y) > 0.37) continue;
          if (hall && Math.abs(x - hall.x) < 8 && Math.abs(z - hall.z) < 8 && hallClearance(hall, x, z) < 1.2) continue;
          const damp = y < 0.64;
          if (damp && Math.sin(x * 0.71) + Math.sin(z * 1.14) < 0.35) continue;
          const clearing = hall && (x - start.x) ** 2 + (z - start.z) ** 2 < clearingRadiusSq;
          this.place(
            grass,
            count++,
            'grass',
            x,
            y - 0.025,
            z,
            scale * (clearing ? 0.24 : damp ? 2.36 : 1),
            yaw,
            t
          );
        }
      }
    grass.count = count;
    grass.instanceMatrix.needsUpdate = true;
    if (grass.instanceColor) grass.instanceColor.needsUpdate = true;
  }

  public pick(caster: T.Raycaster, limit: number) {
    return pickProp(caster, this.batches, limit, this.worker.y > 0 ? this.worker : undefined);
  }

  public update(camera: T.Camera, focus: T.Vector3, distance: number, air: number): void {
    const { batches, span } = this;
    this.groundCover(focus, distance);
    for (const { mesh, geometries, x, z, kind, indices } of batches) {
      const tree = !indices && isTree(kind);
      const d = Math.hypot(x - camera.position.x, z - camera.position.z, camera.position.y) - span * 0.72;
      mesh.visible = (d - distance * 0.64) * air < 693 && (tree || d < 298);
      if (!mesh.visible) continue;
      const detailRange = tree || kind === 'rock' ? 151 : 65;
      const lod = d < detailRange ? 0 : tree && d >= 524 ? 2 : 1;
      mesh.geometry = geometries[lod];
      mesh.castShadow = lod < 2;
    }
  }

  public dispose(): void {
    for (const resource of this.resources) resource.dispose();
    for (const { mesh } of this.batches) mesh.dispose();
    this.grass.dispose();
  }
}
