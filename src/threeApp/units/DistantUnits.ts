import * as T from 'three';
import { workerMaterial, type SharedUniforms } from '../scene/Materials.ts';
import { detailLevel, poseRows } from './UnitLOD.ts';
import type { Party } from './Party.ts';
import type { Look, Motion, Wardrobe } from './Wardrobe.ts';

// Each row of poses is one local skeleton. Each row of people describes one
// resident. Vertices of different parts reference the same row for that resident.
const skinning = `
  uniform highp sampler2D poses, people;
  attribute vec4 skinIndex, skinWeight;
  attribute vec3 rows;
  attribute float mask;
  vec3 bonePoint(int joint, int frame) {
    ivec2 uv=ivec2(joint*4,frame);
    return texelFetch(poses,uv,0).xyz*position.x
          +texelFetch(poses,uv+ivec2(1,0),0).xyz*position.y
          +texelFetch(poses,uv+ivec2(2,0),0).xyz*position.z
          +texelFetch(poses,uv+ivec2(3,0),0).xyz;
  }
  vec3 posePoint(int frame) {
    vec3 p=bonePoint(int(skinIndex.x),frame)*skinWeight.x;
    if(skinWeight.y>0.) p+=bonePoint(int(skinIndex.y),frame)*skinWeight.y;
    if(skinWeight.z>0.) p+=bonePoint(int(skinIndex.z),frame)*skinWeight.z;
    if(skinWeight.w>0.) p+=bonePoint(int(skinIndex.w),frame)*skinWeight.w;
    return p;
  }
  vec3 animatedPosition(int id) {
    vec4 origin=texelFetch(people,ivec2(0,id),0);
    vec4 stepData=texelFetch(people,ivec2(1,id),0);
    vec3 p=posePoint(int(stepData.y));
    if(stepData.w>0.) p=mix(p,posePoint(int(stepData.z)),stepData.w);
    float c=origin.w, s=stepData.x;
    return vec3(c*p.x+s*p.z,p.y,c*p.z-s*p.x)+origin.xyz;
  }
`;

function texture(width: number, height: number) {
  const data = new Float32Array(width * height * 4);
  const value = new T.DataTexture(data, width, height, T.RGBAFormat, T.FloatType);
  return { data, value };
}

// Three independent instance lists share the vertex buffers. The reflection
// can see a different group, and an off-screen resident can still cast a shadow.
class PartBatch {
  public readonly mesh: T.Mesh<T.InstancedBufferGeometry>;
  public readonly rows: T.InstancedBufferAttribute;
  public main = 0;
  public reflection = 0;
  public shadow = 0;

  constructor(source: T.SkinnedMesh, count: number, material: T.Material, depth: T.Material) {
    const geometry = new T.InstancedBufferGeometry();
    const { attributes, index } = source.geometry;
    geometry.setIndex(index);
    for (const key of ['position', 'color', 'skinIndex', 'skinWeight']) geometry.setAttribute(key, attributes[key]);
    const hair = /_(Hair|UnderHat|Beard)_/.test(source.name);
    const mask = attributes._skin ?? new T.BufferAttribute(new Uint8Array(attributes.position.count).fill(hair ? 2 : 0), 1);
    geometry.setAttribute('mask', mask);
    this.rows = new T.InstancedBufferAttribute(new Uint16Array(count * 3), 3);
    this.rows.setUsage(T.DynamicDrawUsage);
    geometry.setAttribute('rows', this.rows);
    const mesh = this.mesh = new T.Mesh(geometry, material);
    mesh.name = source.name;
    mesh.userData.unitPart = true;
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.customDepthMaterial = depth;
    mesh.onBeforeShadow = () => { geometry.instanceCount = this.shadow; };
    mesh.onBeforeRender = (_renderer, _scene, camera) => {
      geometry.instanceCount = camera.position.y < 0 ? this.reflection : this.main;
    };
  }

  public upload(): void {
    const count = Math.max(this.main, this.reflection, this.shadow);
    this.mesh.visible = count > 0;
    this.mesh.castShadow = this.shadow > 0;
    if (!count) return;
    this.rows.clearUpdateRanges();
    this.rows.addUpdateRange(0, count * 3);
    this.rows.needsUpdate = true;
  }
}

export class DistantUnits {
  private readonly wardrobe: Wardrobe;
  private readonly material: T.ShaderMaterial;
  private readonly depth = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking });
  private readonly levels: Map<string, PartBatch>[];
  private readonly batches: PartBatch[] = [];
  private readonly people: ReturnType<typeof texture>;
  // 25 joints × 4 texels, up to 32 combinations of gait and occupied hands.
  private readonly poses = texture(100, 25 * 32);
  private readonly motions = new Map<Motion, number>();
  private readonly main = new T.Frustum();
  private readonly mirror = new T.Frustum();
  private readonly shadow = new T.Frustum();
  private readonly matrix = new T.Matrix4();
  private readonly bounds = new T.Sphere(new T.Vector3(), 1.65);
  public readonly batchBytes: number;
  public readonly geometryBytes: number;

  constructor(party: Party, wardrobe: Wardrobe, uniforms: SharedUniforms, libraries: T.Object3D[]) {
    this.wardrobe = wardrobe;
    this.people = texture(4, party.units.length);
    const data = { people: { value: this.people.value }, poses: { value: this.poses.value } };
    this.material = workerMaterial(uniforms, { shader: skinning, uniforms: data });
    this.depth.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, data);
      shader.vertexShader = skinning + shader.vertexShader.replace(
        '#include <begin_vertex>', 'vec3 transformed=animatedPosition(int(rows.z));'
      );
    };
    this.levels = libraries.map(library => {
      const parts = new Map<string, PartBatch>();
      library.traverse(obj => {
        if (!(obj instanceof T.SkinnedMesh)) return;
        const batch = new PartBatch(obj, party.units.length, this.material, this.depth);
        parts.set(obj.name, batch);
        this.batches.push(batch);
        party.root.add(batch.mesh);
      });
      return parts;
    });
    this.batchBytes = this.poses.data.byteLength + this.people.data.byteLength +
      this.batches.reduce((n, batch) => n + batch.rows.array.byteLength, 0);
    // Учитываем только данные отрисовки, без повторного подсчёта общих массивов.
    const buffers = new Set<ArrayBufferLike>();
    for (const { mesh } of this.batches) {
      buffers.add(mesh.geometry.index!.array.buffer);
      for (const [name, attr] of Object.entries(mesh.geometry.attributes)) {
        if (name !== 'rows') buffers.add(attr.array.buffer);
      }
    }
    this.geometryBytes = [...buffers].reduce((n, buffer) => n + buffer.byteLength, 0);
  }

  private pose(look: Look): number {
    const cached = this.motions.get(look.motion);
    if (cached !== undefined) return cached;
    const row = this.motions.size * 25;
    this.poses.data.set(this.wardrobe.bake(look), row * 400);
    this.poses.value.needsUpdate = true;
    this.motions.set(look.motion, row);
    return row;
  }

  public update(
    party: Party, camera: T.PerspectiveCamera, height: number, reflection: T.Camera | null,
    light: T.DirectionalLight | null, animate: boolean, forced?: 1 | 2
  ): void {
    const { main, mirror, shadow, matrix, bounds, people } = this;
    main.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    if (reflection) mirror.setFromProjectionMatrix(matrix.multiplyMatrices(reflection.projectionMatrix, reflection.matrixWorldInverse));
    if (light) {
      light.updateMatrixWorld();
      light.target.updateMatrixWorld();
      light.shadow.updateMatrices(light);
      shadow.copy(light.shadow.getFrustum());
    }
    const scale = 0.9 * height * camera.projectionMatrix.elements[5];
    const view = camera.matrixWorldInverse.elements;
    for (const batch of this.batches) batch.main = batch.shadow = batch.reflection = 0;
    for (let i = 0; i < party.units.length; i++) {
      const unit = party.units[i];
      const p = bounds.center.copy(unit.position);
      p.y += 0.95;
      const visible = main.intersectsSphere(bounds);
      const reflected = reflection && mirror.intersectsSphere(bounds);
      const casts = light && shadow.intersectsSphere(bounds);
      const depth = -(view[2] * p.x + view[6] * p.y + view[10] * p.z + view[14]);
      if (unit === party.selected || (unit.work && (visible || reflected || casts))) unit.lod = 0;
      else if (visible) unit.lod = forced ?? detailLevel(scale / Math.max(0.1, depth), unit.lod);
      else unit.lod = reflected || casts ? 2 : null;

      if (unit.lod === 0) {
        unit.detail();
        continue;
      }
      unit.release();
      if (unit.lod === null) continue;
      const { look, yaw, position } = unit;
      const row = i * 16;
      position.toArray(people.data, row);
      people.data[row + 3] = Math.cos(yaw);
      people.data[row + 4] = Math.sin(yaw);
      poseRows(this.pose(look), unit.phase, animate ? unit.weight : 0, people.data, row + 5);
      people.data.set(look.appearance.skinTone, row + 8);
      people.data.set(look.appearance.hairTone, row + 12);
      const parts = this.levels[unit.lod - 1];
      for (const name of look.parts) {
        const part = parts.get(name)!;
        if (visible) part.rows.setX(part.main++, i);
        if (reflected) part.rows.setY(part.reflection++, i);
        if (casts) part.rows.setZ(part.shadow++, i);
      }
    }
    people.value.needsUpdate = true;
    for (const batch of this.batches) batch.upload();
  }

  public dispose(): void {
    for (const batch of this.batches) batch.mesh.geometry.dispose();
    this.material.dispose();
    this.depth.dispose();
    this.people.value.dispose();
    this.poses.value.dispose();
  }
}
