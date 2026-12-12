import * as T from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { sampler, smooth } from '../terrain/Terrain';
import type { Environment, HeightSampler } from '../terrain/TerrainTypes';
import { workerMaterial, sharedUniforms, type SharedUniforms, type Textures } from './Materials';
import { Foliage } from './Foliage';
import { TerrainTiles } from './TerrainTiles';
import { Party } from '../units/Party';

export class Landscape {
  public readonly root = new T.Group();
  public readonly env: Environment;
  public readonly at: HeightSampler;
  public readonly party: Party;

  private readonly mirror = new T.PerspectiveCamera();
  private readonly target = new T.WebGLRenderTarget(640, 384);
  private readonly uniforms: SharedUniforms;
  private readonly tiles: TerrainTiles;
  private readonly vegetation: Foliage;

  constructor(env: Environment, textures: Textures, models: GLTF) {
    this.env = env;
    this.at = sampler(env);
    this.uniforms = sharedUniforms(env, textures, this.target.texture);
    this.tiles = new TerrainTiles(this.root, env, this.uniforms);
    this.vegetation = new Foliage(this.root, env, this.uniforms, this.at);
    this.party = new Party(env, this.at, models, workerMaterial(this.uniforms), this.uniforms);
    this.root.add(this.party.root);
  }

  public reflect(renderer: T.WebGLRenderer, scene: T.Scene): void {
    if (!this.uniforms.mirrorAmount.value) return;
    this.tiles.showWater(false);
    renderer.setRenderTarget(this.target);
    renderer.render(scene, this.mirror);
    renderer.setRenderTarget(null);
    this.tiles.showWater(true);
  }

  public animate(t: number): void {
    this.uniforms.clock.value = t;
  }

  public update(
    renderer: T.WebGLRenderer,
    scene: T.Scene,
    camera: T.PerspectiveCamera,
    focus: T.Vector3,
    distance: number
  ): void {
    const { uniforms, mirror } = this;
    const air = 1 - smooth(175, 825, distance);
    uniforms.range.value = distance;
    uniforms.air.value = air;
    const strength = 1 - smooth(95, 294, distance);
    const hasWater = this.tiles.update(camera, strength > 0);
    this.vegetation.update(camera, focus, distance, air);
    uniforms.mirrorAmount.value = hasWater ? strength : 0;
    if (!hasWater || !strength) return;

    // Обновляем отражение при движении камеры или персонажей.
    mirror.position.copy(camera.position);
    mirror.position.y *= -1;
    mirror.up.set(0, -1, 0);
    mirror.lookAt(focus.x, -focus.y, focus.z);
    mirror.projectionMatrix.copy(camera.projectionMatrix);
    mirror.projectionMatrix.elements[9] *= -1;
    mirror.updateMatrixWorld();
    uniforms.mirrorMatrix.value.multiplyMatrices(mirror.projectionMatrix, mirror.matrixWorldInverse);
    this.reflect(renderer, scene);
  }

  public dispose(): void {
    this.root.removeFromParent();
    this.tiles.dispose();
    this.vegetation.dispose();
    this.party.dispose();
    this.uniforms.heights.value.dispose();
    this.uniforms.surface.value.dispose();
    this.target.dispose();
  }
}
