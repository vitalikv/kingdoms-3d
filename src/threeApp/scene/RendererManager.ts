import * as T from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { ContextSingleton } from '@/core/ContextSingleton';
import type { Environment } from '../terrain/TerrainTypes';
import type { AssetUrls, Viewport } from '../worker/WorkerTypes';
import { CameraManager } from './CameraManager';
import { Landscape } from './Landscape';
import { loadTextures, makeSky, SUN, type Textures } from './Materials';
import { ActivityGuide, drawPlacement } from './PlacementGuide';
import type { SaveGame } from '../units/SaveGame';
import { Minimap } from './Minimap';
import { Wardrobe } from '../units/Wardrobe';
import type { Spawn, Unit } from '../units/Party';
import { Portraits } from './Portraits';
import type { SettlementSettings, Trial } from '../../core/Benchmark';
import { PerformanceMonitor } from '../benchmark/PerformanceMonitor';

export class RendererManager extends ContextSingleton {
  private readonly scene = new T.Scene();
  private readonly sun = new T.DirectionalLight();
  private renderer!: T.WebGLRenderer;
  private minimap!: Minimap;
  private guide!: OffscreenCanvas;
  private viewport!: Viewport;
  private textures!: Textures;
  private wardrobe!: Wardrobe;
  private readonly portraits = new Portraits();
  private scenery!: GLTF;
  private buildings!: GLTF;
  private activity = new ActivityGuide();
  private hall!: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>;
  private shadowKey = '';
  private landscape?: Landscape;
  private omit?: Trial['omit'];
  private lodUrls!: string[];
  private libraries?: Promise<T.Object3D[]>;
  private forced?: 1 | 2;
  private readonly bufferSize = new T.Vector2();

  public init(canvas: OffscreenCanvas, mini: OffscreenCanvas, guide: OffscreenCanvas, viewport: Viewport): void {
    this.guide = guide;
    this.renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    // У кадра один общий счётчик для теней, отражения и основной камеры.
    this.renderer.info.autoReset = false;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.normalBias = 0.036;
    this.sun.shadow.radius = 2;
    this.scene.background = new T.Color('#c1d9dd');
    this.scene.add(this.sun, this.sun.target);
    this.minimap = new Minimap(mini);
    this.resize(viewport);
  }

  public async loadAssets(assets: AssetUrls): Promise<void> {
    const loader = new GLTFLoader();
    this.lodUrls = assets.lod;
    [this.textures, this.wardrobe, this.scenery, this.buildings, this.hall] = await Promise.all([
      loadTextures(assets),
      loader.loadAsync(assets.models).then((gltf) => new Wardrobe(gltf)),
      loader.loadAsync(assets.scenery),
      loader.loadAsync(assets.village),
      loader.loadAsync(assets.hall).then(({ scene }) => {
        const hall = scene.getObjectByName('TownHall');
        if (!(hall instanceof T.Mesh) || !hall.material.map) throw new Error('В модели ратуши нет меша с текстурой');
        hall.material.map.anisotropy = 4;
        return hall;
      }),
    ]);
    this.scene.add(makeSky(this.textures.noise));
  }

  public loadLevels(): Promise<T.Object3D[]> {
    const loader = new GLTFLoader();
    return this.libraries ??= Promise.all(this.lodUrls.map(url => loader.loadAsync(url).then(model => model.scene)));
  }

  public setMap(env: Environment, type: number, extra?: Spawn[], levels?: T.Object3D[], detail?: SettlementSettings['detail'], saved?: SaveGame): Landscape {
    this.forced = detail === 'lod1' ? 1 : detail === 'lod2' ? 2 : undefined;
    const world = new Landscape(env, this.textures, this.wardrobe, this.scenery.scene, this.hall, this.buildings.scene, extra, levels);
    if (saved) {
      try { world.restore(saved); }
      catch (error) { world.dispose(); throw error; }
    }
    this.activity = new ActivityGuide();
    this.guide.width = this.guide.height = 1;
    this.landscape?.dispose();
    this.landscape = world;
    this.scene.add(world.root);
    this.shadowKey = '';
    this.minimap.setMap(world);
    CameraManager.inst().setMap(world, type, !!extra);
    return world;
  }

  public founded(): void {
    this.shadowKey = '';
    this.minimap.setMap(this.landscape!);
    this.guide.width = this.guide.height = 1;
    CameraManager.inst().reset();
  }

  public createMonitor(): PerformanceMonitor {
    return new PerformanceMonitor(this.renderer, CameraManager.inst(), this.sun.shadow.camera, this.wardrobe);
  }

  public setDiagnostic(omit: Trial['omit']): void {
    const world = this.landscape!;
    this.omit = omit;
    this.renderer.shadowMap.enabled = omit !== 'shadows';
    this.renderer.shadowMap.needsUpdate = true;
    world.party.setShadows(omit !== 'cast');
    if (omit === 'units') world.party.root.removeFromParent();
    else if (!world.party.root.parent) world.root.add(world.party.root);
  }

  public resize(viewport: Viewport): void {
    this.viewport = viewport;
    const { width, height, pixelRatio } = viewport;
    this.renderer.setDrawingBufferSize(width, height, Math.min(1.6, pixelRatio));
    this.renderer.getDrawingBufferSize(this.bufferSize);
    CameraManager.inst().setViewport(viewport);
  }

  public portrait(unit: Unit) {
    return this.portraits.get(this.renderer, unit);
  }

  /** Перед скрытием индикатора загрузки ждём первый кадр без блокировки воркера. */
  public whenFrameReady(ready: () => void): void {
    const gl = this.renderer.getContext();
    if (!('fenceSync' in gl)) return ready();
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!sync) return ready();
    gl.flush();
    const check = () => {
      if (gl.clientWaitSync(sync, 0, 0) === gl.TIMEOUT_EXPIRED) {
        requestAnimationFrame(check);
        return;
      }
      gl.deleteSync(sync);
      ready();
    };
    requestAnimationFrame(check);
  }

  private updateLight(focus: T.Vector3, distance: number): void {
    const scale = T.MathUtils.clamp(Math.round((distance * 0.85) / 8) * 8, 36, 258);
    const x = Math.round(focus.x / 16) * 16,
      z = Math.round(focus.z / 16) * 16;
    const key = [x, z, scale].join('/');
    if (this.shadowKey === key) return;
    this.shadowKey = key;
    const { sun } = this;
    sun.target.position.set(x, focus.y, z);
    sun.position.copy(sun.target.position).addScaledVector(SUN, 400);
    Object.assign(sun.shadow.camera, {
      left: -scale,
      right: scale,
      bottom: -scale,
      top: scale,
      near: 0.5,
      far: 800,
    });
    sun.shadow.bias = -0.00032 * Math.min(1, (scale / 100) ** 2);
    sun.shadow.camera.updateProjectionMatrix();
    this.renderer.shadowMap.needsUpdate = true;
  }

  public get frameCounts() {
    return this.renderer.info.render;
  }

  public render(time: number, dirty: boolean, unitsChanged: boolean): void {
    const { renderer, scene, landscape } = this;
    if (!landscape) return;
    renderer.info.reset();
    const view = CameraManager.inst();
    const { camera, focus, distance } = view;

    if ((dirty || unitsChanged) && landscape.village && landscape.updateCenter()) dirty = true;
    if (unitsChanged) renderer.shadowMap.needsUpdate = true;
    if (dirty) {
      view.update(!!landscape.party.selected);
      if (landscape.placement) {
        landscape.preview(view.playing);
        if (view.playing)
          drawPlacement(this.guide, this.viewport, camera, landscape.at, landscape.placement.current);
      }
      this.updateLight(focus, distance);
      landscape.update(camera, focus, distance, this.omit !== 'reflection');
    }
    if (dirty || unitsChanged) {
      if (landscape.village) {
        landscape.structures.update(landscape.village, landscape.selectedBuilding);
        if (view.playing && !landscape.placement)
          this.activity.draw(this.guide, this.viewport, camera, landscape);
      }
      if (landscape.distant && this.omit !== 'units') {
        // Materials.sunlight() fades to zero shadow influence at 405.
        if (distance >= 405) {
          renderer.shadowMap.needsUpdate = false;
          this.shadowKey = '';
        } else if (dirty) renderer.shadowMap.needsUpdate = true;
        const light = distance < 405 && this.omit !== 'shadows' && this.omit !== 'cast' ? this.sun : null;
        landscape.distant.update(landscape.party, camera, this.bufferSize.y,
          landscape.reflection, light, this.omit !== 'poses', this.forced);
      }
      landscape.reflect(renderer, scene);
      if (view.playing && this.omit !== 'minimap') this.minimap.draw(landscape, camera, focus);
    }
    landscape.animate(time);
    renderer.render(scene, camera);
  }
}
