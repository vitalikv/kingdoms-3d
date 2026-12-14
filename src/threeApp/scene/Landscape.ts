import * as T from 'three';
import type { Wardrobe } from '../units/Wardrobe';
import { HallPlacement } from '../terrain/Placement';
import { SitePlacement } from '../terrain/Construction';
import { centerLevels, type BuildingKind } from '../../core/Buildings';
import { Village } from '../units/Village';
import { restoreGame, type SaveGame } from '../units/SaveGame';
import { VillageView } from './VillageView';
import { terrainHit } from '../terrain/Navigation';
import { sampler, smooth } from '../terrain/Terrain';
import type { Environment, HeightSampler, Patch, SourceInfo } from '../terrain/TerrainTypes';
import { isTree, obstacleRadius, sourceInfo, staysAfterHarvest } from '../terrain/Resources';
import type { ClickAction } from '../interaction/InputManager';
import { sameProp, type PropHit } from '../interaction/PropPicking';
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
  public onTreeCut?: (patch: Patch) => void;
  private draft?: { model: T.Object3D; placement: HallPlacement };
  private previewDepth?: T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
  private inspected: PropHit | 'hall' | number | null = null;
  public readonly village?: Village;
  public site?: SitePlacement;
  public readonly structures: VillageView;

  private readonly mirror = new T.PerspectiveCamera();
  private readonly target = new T.WebGLRenderTarget(640, 384);
  private readonly uniforms: SharedUniforms;
  private readonly tiles: TerrainTiles;
  private readonly vegetation: Foliage;
  private readonly hall: T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
  private readonly centers: T.BufferGeometry[];
  private readonly scaffold: T.Mesh;

  constructor(env: Environment, textures: Textures, wardrobe: Wardrobe, scenery: T.Object3D,
    model: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>, library: T.Object3D, extra?: Spawn[], lod?: T.Object3D[]) {
    this.env = env;
    this.at = sampler(env);
    this.uniforms = sharedUniforms(env, textures, this.target.texture);
    this.tiles = new TerrainTiles(this.root, env, this.uniforms);
    const geometry = (name: string) => {
      const mesh = name === model.name ? model : library.getObjectByName(name);
      if (!(mesh instanceof T.Mesh)) throw new Error('В библиотеке нет модели ' + name);
      return mesh.geometry as T.BufferGeometry;
    };
    this.centers = centerLevels.map(plan => geometry(plan.model));
    this.hall = new T.Mesh(extra ? model.geometry : this.centers[0], hallMaterial(this.uniforms, model.material.map!));
    this.scaffold = new T.Mesh(geometry('scaffold'), this.hall.material);
    this.scaffold.castShadow = this.scaffold.receiveShadow = true;
    if (env.hall) this.showHall();
    else {
      this.draft = { model: this.hall, placement: new HallPlacement(env) };
      // Сначала пишем глубину макета, чтобы дальние стены не просвечивали через фасад.
      const depth = hallMaterial(this.uniforms, model.material.map!);
      depth.colorWrite = false;
      depth.transparent = depth.forceSinglePass = true;
      const shell = this.previewDepth = new T.Mesh(this.hall.geometry, depth);
      shell.renderOrder = 10;
      this.hall.renderOrder = 11;
      this.hall.material.transparent = this.hall.material.forceSinglePass = true;
      this.hall.material.depthWrite = false;
      this.root.add(shell);
    }
    this.root.add(this.hall);
    this.vegetation = new Foliage(this.root, env, this.uniforms, this.at, scenery);
    this.party = new Party(env, this.at, wardrobe, workerMaterial(this.uniforms), this.uniforms, extra, !!lod);
    if (!extra) this.village = new Village(env, this.at, this.party);
    this.structures = new VillageView(library, this.uniforms, model.material.map!, this.at);
    this.root.add(this.structures.root);
    this.party.gathering.onDepleted = target => {
      this.vegetation.deplete(target);
      if (isTree(target.kind)) this.onTreeCut?.(target.patch);
      const active = this.inspected;
      if (active && typeof active === 'object' && !staysAfterHarvest(target.kind) && sameProp(active, target))
        this.sourceMarker.set(0, 0, 0);
    };
    if (lod) this.distant = new DistantUnits(this.party, wardrobe, this.uniforms, lod);
    this.root.add(this.party.root);
  }

  private showHall(): void {
    const { x, y, z, yaw } = this.env.hall!;
    const { hall } = this;
    hall.position.set(x, y, z);
    hall.rotation.y = yaw;
    hall.visible = hall.castShadow = hall.receiveShadow = true;
    hall.renderOrder = 0;
    hall.material.transparent = false;
    hall.material.depthWrite = true;
    hall.material.uniforms.preview.value = 0;
    this.uniforms.hall.value.set(x, z, Math.cos(yaw), Math.sin(yaw));
  }

  public updateCenter(): boolean {
    if (!this.village || !this.env.hall) return false;
    const { level, upgrade } = this.village.center;
    const changed = this.hall.geometry !== this.centers[level];
    if (changed) this.hall.geometry = this.centers[level];
    if (upgrade && !this.scaffold.parent) this.hall.add(this.scaffold);
    else if (!upgrade && this.scaffold.parent) this.scaffold.removeFromParent();
    return changed;
  }

  public get hallPlacement() { return this.draft?.placement; }

  public get placement() {
    return this.site ?? this.draft?.placement;
  }

  public readonly pickPreview = (caster: T.Raycaster) => {
    const draft = this.site ? { model: this.structures.ghost, placement: this.site } : this.draft;
    if (!draft?.model?.visible) return;
    const [hit] = caster.intersectObject(draft.model, true);
    if (!hit) return;
    const ground = terrainHit(caster.ray, this.env, this.at);
    if (hit.point.y < 0 || (ground && ground.distance < hit.distance)) return;
    if (this.site && ((caster.intersectObject(this.hall)[0]?.distance ?? Infinity) < hit.distance ||
        (this.structures.pick(caster)?.distance ?? Infinity) < hit.distance)) return;
    if (!this.vegetation.pick(caster, hit.distance)) return draft.placement;
  };

  public preview(playing: boolean): void {
    if (this.site) {
      this.structures.preview(playing ? this.site.current.site : undefined, !!this.site.current.issue);
      return;
    }
    if (!this.placement || !this.previewDepth) return;
    const { site, issue } = this.placement.current;
    for (const mesh of [this.hall, this.previewDepth]) {
      mesh.visible = playing;
      mesh.position.set(site.x, Math.max(0, site.y) + .045, site.z);
      mesh.rotation.y = site.yaw;
    }
    this.hall.material.uniforms.preview.value = issue ? -1 : 1;
  }

  public begin(kind: BuildingKind, center: T.Vector3) {
    if (!this.village || !this.env.hall || this.site) return;
    this.deselect();
    this.site = new SitePlacement(this.village, kind, center);
  }

  public cancel() {
    this.site = undefined;
    this.structures.preview();
  }

  public restore(data: SaveGame) {
    const placement = this.draft!.placement;
    placement.move(data.hall);
    placement.turn(data.hall.yaw - placement.current.site.yaw);
    if (!this.found(placement.revision, true)) throw new Error('Площадка центра изменилась');
    restoreGame(this.village!, data, hit => this.vegetation.deplete(hit));
    this.updateCenter();
  }

  public found(revision: number, restoring = false): boolean {
    if (!this.draft?.placement.found(revision)) return false;
    this.previewDepth?.removeFromParent();
    this.previewDepth?.material.dispose();
    this.previewDepth = undefined;
    this.draft = undefined;
    this.showHall();
    this.uniforms.heights.value.needsUpdate = this.uniforms.surface.value.needsUpdate = true;
    this.vegetation.refreshSite();
    if (!restoring) this.party.spawnInitialParty();
    return true;
  }

  public get source(): SourceInfo | null {
    const hit = this.inspected;
    return hit && typeof hit === 'object' ? sourceInfo(hit.patch, hit.kind, hit.index) : null;
  }

  public get sourceMarker() {
    return this.uniforms.source.value;
  }

  public selectBuilding(id: number) {
    this.deselect();
    this.inspected = id === 0 ? 'hall' : id;
    this.hall.material.uniforms.selected.value = this.hallSelected;
  }

  public get selectedBuilding() {
    return typeof this.inspected === 'number' ? this.inspected : undefined;
  }

  public behindBuilding(ray: T.Raycaster) {
    return !!ray.intersectObject(this.hall).length || !!this.structures.pick(ray);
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
    if (!this.env.hall) return false;
    const [hall] = caster.intersectObject(this.hall);
    const building = this.structures.pick(caster);
    return this.party.click(caster, action, (limit) => {
      let target: 'hall' | number | null = null;
      if (hall && hall.distance <= limit) { target = 'hall'; limit = hall.distance; }
      if (building && building.distance <= limit) {
        target = building.object.userData.id;
        limit = building.distance;
      }
      return this.vegetation.pick(caster, limit) ?? target;
    }, hit => {
      const prev = this.inspected;
      this.sourceMarker.set(0, 0, 0);
      if (hit && typeof hit === 'object') {
        const same = prev && typeof prev === 'object' && sameProp(prev, hit);
        this.inspected = same ? null : hit;
        if (!same) {
          const items = hit.patch[hit.kind], i = hit.index * 6;
          this.sourceMarker.set(items[i], items[i + 2], obstacleRadius(hit.kind, items[i + 3]));
        }
      } else {
        this.inspected = hit === prev ? null : hit;
      }
      this.hall.material.uniforms.selected.value = this.hallSelected;
    });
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
    const { selected } = this.party;
    const focus = this.vegetation.worker;
    if (selected?.work) {
      focus.copy(selected.position);
      focus.y += 1.1;
    } else focus.set(0, 0, 0);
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
    this.previewDepth?.material.dispose();
    this.hall.material.dispose();
    this.structures.dispose();
    this.party.dispose();
    this.distant?.dispose();
    this.uniforms.heights.value.dispose();
    this.uniforms.surface.value.dispose();
    this.target.dispose();
  }
}
