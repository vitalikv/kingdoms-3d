import * as T from 'three';
import type { Wardrobe } from '../units/Wardrobe';
import { sampler, smooth } from '../terrain/Terrain';
import type { Environment, HeightSampler, SourceInfo } from '../terrain/TerrainTypes';
import { obstacleRadius, sourceInfo } from '../terrain/Resources';
import type { ClickAction } from '../interaction/InputManager';
import type { PropHit } from '../interaction/PropPicking';
import { hallMaterial, workerMaterial, sharedUniforms, type SharedUniforms, type Textures } from './Materials';
import { Foliage } from './Foliage';
import { TerrainTiles } from './TerrainTiles';
import { Party, type Spawn } from '../units/Party';
import { DistantUnits } from '../units/DistantUnits';

export class Landscape {
  public readonly root = new T.Group();
  public readonly env: Environment;
  public readonly at: HeightSampler;
  public readonly party: Party;
  public readonly distant?: DistantUnits;
  private inspected: PropHit | 'hall' | null = null;

  private readonly mirror = new T.PerspectiveCamera();
  private readonly target = new T.WebGLRenderTarget(640, 384);
  private readonly uniforms: SharedUniforms;
  private readonly tiles: TerrainTiles;
  private readonly vegetation: Foliage;
  private readonly hall: T.Mesh<T.BufferGeometry, T.ShaderMaterial>;

  constructor(env: Environment, textures: Textures, wardrobe: Wardrobe, scenery: T.Object3D,
    model: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>, extra?: Spawn[], lod?: T.Object3D[]) {
    this.env = env;
    this.at = sampler(env);
    this.uniforms = sharedUniforms(env, textures, this.target.texture);
    this.tiles = new TerrainTiles(this.root, env, this.uniforms);
    this.hall = new T.Mesh(model.geometry, hallMaterial(this.uniforms, model.material.map!));
    const { x, y, z, yaw } = env.hall;
    this.hall.position.set(x, y, z);
    this.hall.rotation.y = yaw;
    this.hall.castShadow = this.hall.receiveShadow = true;
    this.root.add(this.hall);
    this.vegetation = new Foliage(this.root, env, this.uniforms, this.at, scenery);
    this.party = new Party(env, this.at, wardrobe, workerMaterial(this.uniforms), this.uniforms, extra, !!lod);
    if (lod) this.distant = new DistantUnits(this.party, wardrobe, this.uniforms, lod);
    this.root.add(this.party.root);
  }

  public get source(): SourceInfo | null {
    const hit = this.inspected;
    return hit && hit !== 'hall' ? sourceInfo(hit.patch, hit.kind, hit.index) : null;
  }

  public get sourceMarker() {
    return this.uniforms.source.value;
  }

  public get hallSelected(): boolean {
    return this.inspected === 'hall';
  }

  public deselect(): void {
    this.party.deselect();
    this.hall.material.uniforms.selected.value = false;
    this.inspected = null;
    this.sourceMarker.set(0, 0, 0);
  }

  public click(caster: T.Raycaster, action: ClickAction): boolean {
    const [building] = caster.intersectObject(this.hall, false);
    return this.party.click(caster, action, (limit) => {
      const visibleHall = !!building && building.distance <= limit;
      const hit = this.vegetation.pick(caster, visibleHall ? building.distance : limit);
      const prev = this.inspected;
      this.sourceMarker.set(0, 0, 0);
      if (hit) {
        const same = prev && prev !== 'hall' && prev.patch === hit.patch && prev.kind === hit.kind && prev.index === hit.index;
        this.inspected = same ? null : hit;
        if (!same) {
          const items = hit.patch[hit.kind], i = hit.index * 6;
          this.sourceMarker.set(items[i], items[i + 2], obstacleRadius(hit.kind, items[i + 3]));
        }
      } else {
        this.inspected = visibleHall && prev !== 'hall' ? 'hall' : null;
      }
      this.hall.material.uniforms.selected.value = this.hallSelected;
      return !!hit || visibleHall;
    }, building && { distance: building.distance, point: this.env.hall.entrance });
  }

  public reflect(renderer: T.WebGLRenderer, scene: T.Scene): void {
    if (!this.uniforms.mirrorAmount.value) return;
    this.tiles.showWater(false);
    renderer.setRenderTarget(this.target);
    renderer.render(scene, this.mirror);
    renderer.setRenderTarget(null);
    this.tiles.showWater(true);
  }

  public get reflection(): T.Camera | null {
    return this.uniforms.mirrorAmount.value ? this.mirror : null;
  }

  public animate(t: number): void {
    this.uniforms.clock.value = t;
  }

  public update(
    camera: T.PerspectiveCamera,
    focus: T.Vector3,
    distance: number,
    reflection = true
  ): void {
    const { uniforms, mirror } = this;
    const air = 1 - smooth(175, 825, distance);
    uniforms.range.value = distance;
    uniforms.air.value = air;
    const strength = 1 - smooth(95, 294, distance);
    const hasWater = this.tiles.update(camera, strength > 0);
    this.vegetation.update(camera, focus, distance, air);
    uniforms.mirrorAmount.value = hasWater && reflection ? strength : 0;
    if (!uniforms.mirrorAmount.value) return;

    // Обновляем отражение при движении камеры или персонажей.
    mirror.position.copy(camera.position);
    mirror.position.y *= -1;
    mirror.up.set(0, -1, 0);
    mirror.lookAt(focus.x, -focus.y, focus.z);
    mirror.projectionMatrix.copy(camera.projectionMatrix);
    mirror.projectionMatrix.elements[9] *= -1;
    mirror.updateMatrixWorld();
    uniforms.mirrorMatrix.value.multiplyMatrices(mirror.projectionMatrix, mirror.matrixWorldInverse);
  }

  public dispose(): void {
    this.root.removeFromParent();
    this.tiles.dispose();
    this.vegetation.dispose();
    this.hall.material.dispose();
    this.party.dispose();
    this.distant?.dispose();
    this.uniforms.heights.value.dispose();
    this.uniforms.surface.value.dispose();
    this.target.dispose();
  }
}
