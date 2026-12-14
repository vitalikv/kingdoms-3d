import * as T from 'three';
import type { HeightSampler, PointXZ } from '../terrain/TerrainTypes.ts';
import type { Resident, UnitId } from '../../core/Residents.ts';
import type { ResourceKind } from '../../core/ResourceManager.ts';
import type { UnitName } from './Roster.ts';
import type { DressedModel, Look, Wardrobe } from './Wardrobe.ts';

export interface UnitScene {
  root: T.Group;
  wardrobe: Wardrobe;
  paint: T.Material;
  castShadow: boolean;
}

export const walkSpeed = 1.65;
const stride = 1.26;

/** Положение и фаза шага живут весь срок маршрута, в том числе без скелета Three.js. */
export class Unit {
  public readonly id: UnitId;
  public readonly name: UnitName;
  public readonly initialPortrait: string;
  public readonly position = new T.Vector3();
  public yaw = 0;
  public phase = 0;
  public weight = 0;
  public work?: ResourceKind;
  private progress = 0;
  public path: PointXZ[] = [];
  public look: Look;
  public model?: DressedModel;
  public lod: 0 | 1 | 2 | null = null;
  private readonly scene: UnitScene;

  constructor(scene: UnitScene, id: UnitId, name: UnitName, look: Look, initialPortrait: string) {
    this.scene = scene;
    this.id = id;
    this.name = name;
    this.look = look;
    this.initialPortrait = initialPortrait;
  }

  public get body() { return this.look.appearance.body; }
  public get rig() { return this.detail().rig; }
  public get mesh() { return this.detail().mesh; }
  public get mixer() { return this.detail().mixer; }
  public get walk() { return this.detail().walk; }
  public get outfit() { return this.detail().outfit; }

  public change(look: Look): void {
    this.look = look;
    if (this.model) this.scene.wardrobe.dress(this.model, look);
  }

  public setWork(resident: Resident, resource?: ResourceKind): void {
    this.work = resource;
    this.progress = this.weight = 0;
    this.change(this.scene.wardrobe.describe(resident, resource));
    this.sync();
  }

  public set workPhase(value: number) {
    this.progress = value;
    if (this.model) {
      this.model.walk.time = value;
      this.model.mixer.update(0);
    }
  }

  public detail(): DressedModel {
    if (!this.model) {
      this.model = this.scene.wardrobe.assemble(this.look, this.scene.paint);
      this.model.mesh.castShadow = this.scene.castShadow;
      this.scene.root.add(this.model.rig);
      this.sync();
    }
    return this.model;
  }

  public release(): void {
    if (!this.model) return;
    this.model.rig.removeFromParent();
    this.scene.wardrobe.dispose(this.model);
    this.model = undefined;
  }

  public sync(): void {
    if (!this.model) return;
    const { rig, walk, mixer } = this.model;
    rig.position.copy(this.position);
    rig.rotation.y = this.yaw;
    walk.time = this.work ? this.progress : this.phase * walk.getClip().duration;
    walk.setEffectiveWeight(this.work ? 1 : this.weight);
    mixer.update(0);
    rig.updateMatrixWorld(true);
  }

  public advance(dt: number, at: HeightSampler, animate: boolean, speedFactor = 1): boolean {
    const { path, position: p } = this;
    if (!path.length && !this.weight) return false;
    let step = 0;
    if (path.length) {
      const dx = path[0].x - p.x, dz = path[0].z - p.z;
      const length = Math.hypot(dx, dz);
      const angle = Math.atan2(dx, dz) - this.yaw;
      const turn = Math.atan2(Math.sin(angle), Math.cos(angle));
      this.yaw += T.MathUtils.clamp(turn, -dt * 10, dt * 10);
      step = Math.min(length, walkSpeed * speedFactor * dt * Math.max(0, Math.cos(turn)));
      if (step >= length) {
        p.x = path[0].x;
        p.z = path[0].z;
        path.shift();
      } else {
        p.x += (dx * step) / length;
        p.z += (dz * step) / length;
      }
      p.y = at(p.x, p.z) - 0.018;
    }
    this.weight = T.MathUtils.clamp(this.weight + (step > 0 ? 1 : -1) * dt * 7, 0, 1);
    if (animate) this.phase = (this.phase + step / stride) % 1;
    if (this.model) {
      const { rig, walk, mixer } = this.model;
      rig.position.copy(p);
      rig.rotation.y = this.yaw;
      if (animate) {
        walk.setEffectiveWeight(this.weight);
        mixer.update(step / stride);
      }
    }
    return true;
  }
}
