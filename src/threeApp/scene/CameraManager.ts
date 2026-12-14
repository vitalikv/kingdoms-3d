import * as T from 'three';
import { ContextSingleton } from '../../core/ContextSingleton.ts';
import { clearPitch, smooth } from '../terrain/Terrain.ts';
import type { Environment, HeightSampler } from '../terrain/TerrainTypes.ts';
import type { HallPlacement } from '../terrain/Placement.ts';
import type { SitePlacement } from '../terrain/Construction.ts';
import { hallPoint } from '../terrain/TownHall.ts';
import { terrainHit } from '../terrain/Navigation.ts';
import { partyRadius } from '../units/Roster.ts';
import type { Viewport } from '../worker/WorkerTypes';

interface CameraTerrain {
  env: Pick<Environment, 'size' | 'start' | 'startX' | 'hall'> & Partial<Pick<Environment, 'step'>>;
  at: HeightSampler;
  placement?: HallPlacement | SitePlacement;
  readonly hallSelected?: boolean;
  readonly village?: { center: { level: number } };
}

const { clamp, lerp, degToRad } = T.MathUtils;

export class CameraManager extends ContextSingleton {
  public readonly camera = new T.PerspectiveCamera(44, 1, 0.3, 3200);
  public readonly focus = new T.Vector3();
  public distance = 36;
  private inGame = false;
  private overview = false;

  private readonly caster = new T.Raycaster();
  private readonly pointer = new T.Vector2();
  private readonly projected = new T.Vector3();
  private viewport!: Viewport;
  private world!: CameraTerrain;
  private pitch = 0.71;
  private yaw = -0.48;
  private mountain = false;
  private benchmark = false;

  private get hall() {
    return this.benchmark ? undefined : this.world.env.hall;
  }

  public get playing(): boolean {
    return this.inGame;
  }

  private get mobile(): boolean {
    return this.viewport.width <= 760 && this.viewport.height > 540;
  }

  public setMap(world: CameraTerrain, type: number, benchmark = false): void {
    this.world = world;
    this.mountain = type === 2;
    this.benchmark = benchmark;
    this.reset(this.overview);
  }

  public setViewport(viewport: Viewport, playing?: boolean): void {
    this.viewport = viewport;
    this.camera.aspect = viewport.width / viewport.height;
    if (playing !== undefined) {
      this.inGame = playing;
      this.reset();
      // Первый клик по отряду может прийти до первого игрового кадра.
      if (playing && this.world) this.update();
    } else if (!this.playing || this.overview || this.world?.placement) {
      this.reset(this.overview);
    }
  }

  public reset(overview = false): void {
    this.overview = overview;
    if (!this.world) return;
    const { focus, camera, world, playing, mountain, mobile } = this;
    const { size, start, startX } = world.env;

    if (overview) {
      focus.set(0, 0, 0);
      this.yaw = 0;
      this.pitch = 1.54;
      const frame = playing ? 1 : mobile ? 0.94 : 0.6;
      this.distance = (size * 1.34) / Math.min(1, camera.aspect * frame);
      if (!playing && mobile) this.distance = Math.max(this.distance, size * 2.88);
      return;
    }

    if (playing && world.placement) {
      const { site } = world.placement.current;
      const { width, height } = this.viewport;
      const portrait = width <= 610 && height > 500;
      const p = hallPoint(site, 0, 1.75);
      focus.set(p.x, 0, p.z);
      this.yaw = site.yaw + (portrait ? .28 : .49);
      this.pitch = 'kind' in site ? 1 : .618;
      // Оставляем место над флагом и под пятью метками на небольших экранах.
      const distance = portrait ? clamp(24.5 / (1 - 348 / height), 36, 56)
        : height < 760 ? clamp(24 / (1 - 223 / Math.max(height, 300)), 38, 53) : 35.75;
      this.distance = Math.max(distance, 16.9 / camera.aspect);
      if ('kind' in site && site.kind === 'bridge') {
        this.distance = Math.max(this.distance, 65 / Math.min(1, camera.aspect * 1.65));
        this.pitch = 1.19;
      }
      return;
    }

    const { x, z } = playing ? start : { x: startX, z: 0 };
    focus.set(x, Math.max(0, world.at(x, z)) + (playing ? 0.92 : mountain ? 29 : 9), z);
    this.yaw = start.yaw;
    this.pitch = playing ? 0.43 : mobile ? 0.5 : 0.267;
    // Оставляем запас по краям кадра для всего отряда на узких экранах.
    const partyDistance = (partyRadius + 1) / (camera.aspect * Math.tan(degToRad(camera.fov / 2)));
    this.distance = playing ? Math.max(7.5, partyDistance) : mountain ? 188 : mobile ? 157 : 129;
    if (playing && this.hall) {
      focus.set(lerp(x, this.hall.x, .43), 0, lerp(z, this.hall.z, .43));
      this.pitch = .36;
      this.yaw = this.hall.yaw + .49;
      // На телефоне оставляем над флагом место для трёх рядов счётчиков.
      const { width, height } = this.viewport;
      const tall = world.hallSelected && (world.village?.center.level ?? 0) >= 4;
      const portraitDistance = width < 540 && height > 540 ?
        (tall ? 24 / (1 - 366 / height) : 19.8 / (1 - 328 / height)) : 0;
      if (portraitDistance) this.yaw = Math.atan2(x - this.hall.x, z - this.hall.z);
      this.distance = Math.max(world.hallSelected ? 31 : 26.5, 15 / camera.aspect, portraitDistance);
    }
    if (playing) return;

    // Ищем вид на долину, если склон закрывает начальный ракурс.
    let best = Infinity;
    for (const delta of [0, 0.45, -0.45, 0.9, -0.9, 1.35, -1.35, 1.8, -1.8, 2.4, -2.4, Math.PI]) {
      const yaw = start.yaw + delta;
      const score = clearPitch(world.at, focus, yaw, this.pitch, this.distance) + Math.abs(delta) * 0.065;
      if (score < best) {
        best = score;
        this.yaw = yaw;
      }
      if (best <= this.pitch + 0.015) break;
    }
  }

  public get siteVisible(): boolean {
    const site = this.world.placement?.current.site;
    if (!site) return false;
    const { width, height } = this.viewport;
    const portrait = width <= 610 && height > 500;
    const p = this.projected.set(site.x, Math.max(0, site.y), site.z).project(this.camera);
    return Math.abs(p.x) < .95 && p.y < (portrait ? .68 : .86) &&
      p.y > (portrait ? -.60 : -.79) && Math.abs(p.z) < 1;
  }

  public chooseSite(x: number, y: number): void {
    const { world, viewport } = this;
    if (!world.placement) return;
    const ray = this.rayAt(x, y).ray;
    // Над водой выбираем поверхность озера, иначе сухой берег за ним мог бы пройти проверку.
    const hit = terrainHit(ray, { size: world.env.size, step: world.env.step ?? 1 }, world.at)
      ?? ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0)), new T.Vector3());
    if (!hit) return;
    const half = world.env.size / 2;
    world.placement.move({ x: clamp(hit.x, -half, half), z: clamp(hit.z, -half, half) });
    const { site } = world.placement.current;
    const top = new T.Vector3(site.x, Math.max(0, site.y) + 12.5, site.z).project(this.camera);
    const door = hallPoint(site, 0, 7.8);
    const front = new T.Vector3(door.x, Math.max(0, world.at(door.x, door.z)), door.z).project(this.camera);
    if (viewport.width <= 610 || top.y > .71 || Math.abs(top.x) > .68 || front.y < -.63) {
      const p = hallPoint(site, 0, 1.75);
      this.focus.set(p.x, 0, p.z);
    }
  }

  public update(unitSelected = false): void {
    const { camera, focus, distance, world, pitch, yaw } = this;
    const { width: w, height: h, menuRight } = this.viewport;
    if (this.playing && world.placement) {
      const shift = w <= 610 && h > 500 ? (h < 680 ? 1.8 : 1.36) : 0;
      focus.y = Math.max(.2, world.at(focus.x, focus.z)) + .95 + (3.15 - shift) * smooth(6, 24, distance);
    } else if (this.playing && this.hall) {
      // С открытой карточкой оставляем отряд выше инвентаря. На близком
      // плане и вне поляны сохраняем обычную высоту фокуса у земли.
      const framing = unitSelected ? 0
        : (1 - smooth(5, 18, Math.hypot(focus.x - this.hall.x, focus.z - this.hall.z))) * smooth(8, 24, distance);
      // Карточка улучшения занимает низ экрана. Оставляем видимым строителя у входа.
      const low = w < 540 && h > 540 ? 3.2 : 1.25;
      const lift = world.hallSelected ? lerp(low, 4.5, smooth(3, 5, world.village?.center.level ?? 0)) : 4.5;
      focus.y = Math.max(0.2, world.at(focus.x, focus.z)) + 0.95 + lift * framing;
    }
    camera.clearViewOffset();
    if (!this.playing) {
      if (this.mobile) camera.setViewOffset(w, h, 0, h * (this.overview ? 0.239 : 0.197), w, h);
      else {
        const offset = clamp((menuRight * 0.475) / w, 0.16, 0.245);
        camera.setViewOffset(w, h, -w * offset, h * 0.012, w, h);
      }
    }
    const angle = clearPitch(
      world.at,
      focus,
      yaw,
      lerp(pitch, 1.53, smooth(260, world.env.size * 1.32, distance)),
      distance
    );
    const flat = distance * Math.cos(angle);
    const x = focus.x + Math.sin(yaw) * flat;
    const z = focus.z + Math.cos(yaw) * flat;
    const y = Math.max(focus.y + Math.sin(angle) * distance, world.at(x, z) + Math.min(4, distance * 0.36));
    camera.position.set(x, y, z);
    camera.lookAt(focus);
    camera.near = Math.max(0.22, distance * 0.004);
    camera.far = distance + world.env.size * 4;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }

  public rayAt(x: number, y: number): T.Raycaster {
    this.pointer.set((x / this.viewport.width) * 2 - 1, 1 - (y / this.viewport.height) * 2);
    this.caster.setFromCamera(this.pointer, this.camera);
    return this.caster;
  }

  public zoom(factor: number): void {
    this.overview = false;
    this.distance = clamp(
      this.distance * factor,
      4.5,
      (this.world.env.size * 1.38) / Math.min(1, this.camera.aspect)
    );
  }

  public locate(x: number, y: number): void {
    this.focus.x = (x - 0.5) * this.world.env.size;
    this.focus.z = (y - 0.5) * this.world.env.size;
    this.move(0, 0);
  }

  public pan(dx: number, dy: number): void {
    const unit = (this.distance * 2 * Math.tan(degToRad(this.camera.fov / 2))) / this.viewport.height;
    this.move(-dx * unit, (dy * unit) / Math.sin(this.pitch));
  }

  public move(sideways: number, forward: number): void {
    const { yaw, focus, world } = this;
    const c = Math.cos(yaw),
      s = Math.sin(yaw),
      limit = world.env.size * 0.49;
    focus.x = clamp(focus.x + sideways * c - forward * s, -limit, limit);
    focus.z = clamp(focus.z - sideways * s - forward * c, -limit, limit);
    focus.y = Math.max(0.2, world.at(focus.x, focus.z)) + 0.95;
  }

  public north(): void {
    this.yaw = 0;
    this.pitch = 0.92;
  }

  public turn(yaw: number, pitch = 0): void {
    this.yaw += yaw;
    this.pitch = clamp(this.pitch + pitch, 0.23, 1.52);
  }
}
