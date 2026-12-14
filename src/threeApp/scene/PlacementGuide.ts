import { Raycaster, Vector3, type PerspectiveCamera } from 'three';
import type { Landscape } from './Landscape';
import { getContext2D } from './Canvas2D';
import type { HeightSampler, PointXZ } from '../terrain/TerrainTypes';
import type { PlacementCheck } from '../terrain/Placement';
import { hallPoint } from '../terrain/TownHall';
import { plans } from '../../core/Buildings';
import type { SiteCheck } from '../terrain/Construction';
import type { PropHit } from '../interaction/PropPicking';
import { sourceResource } from '../terrain/Resources';
import type { Unit } from '../units/Unit';
import type { Viewport } from '../worker/WorkerTypes';

type Point = [number, number];

/** Привязывает контур, вход и места жителей к тому же кадру, что и модель. */
export function drawPlacement(
  canvas: OffscreenCanvas, viewport: Viewport, camera: PerspectiveCamera, at: HeightSampler, check: PlacementCheck | SiteCheck
): void {
  const { width, height, pixelRatio } = viewport;
  const scale = Math.min(2, Math.max(1.5, pixelRatio));
  const w = Math.round(width * scale), h = Math.round(height * scale);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = getContext2D(canvas);
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const { site, issue } = check;
  const v = new Vector3();
  const project = ({ x, z }: PointXZ): Point => {
    v.set(x, Math.max(0, at(x, z)) + .12, z).project(camera);
    return [(v.x + 1) * width / 2, (1 - v.y) * height / 2];
  };
  const local = (x: number, z: number) => project(hallPoint(site, x, z));
  local(0, 0);
  if (Math.abs(v.z) >= 1 || Math.abs(v.x) > 1.6 || Math.abs(v.y) > 1.6) return;
  const line = (points: Point[], thickness: number, color: string, closed = false) => {
    ctx.beginPath();
    for (const [x, y] of points) ctx.lineTo(x, y);
    if (closed) ctx.closePath();
    ctx.strokeStyle = color;
    ctx.lineWidth = thickness;
    ctx.stroke();
  };
  const fill = (color: string) => {
    ctx.fillStyle = color;
    ctx.fill();
  };
  const edge = issue ? '#ff8b76' : '#b0fc94';
  if (!('start' in check)) {
    const { kind, depth, entrance } = check.site;
    const w = plans[kind].width / 2 + .34, d = depth / 2 + .34;
    const points = [local(-w, -d), local(w, -d), local(w, d), local(-w, d)];
    line(points, 5, '#141d1999', true);
    line(points, 2.5, edge, true);
    fill(issue ? '#fa47252a' : '#9dff791a');
    const [x, y] = project(entrance);
    ctx.beginPath();
    ctx.arc(x, y, 7, 0, Math.PI * 2);
    fill('#ffda83');
    ctx.strokeStyle = '#533618';
    ctx.stroke();
    if (kind !== 'bridge' && kind !== 'road') {
      line([local(-.7, d + .9), local(0, d + .25), local(.7, d + .9)], 3, '#ffe08d');
    }
    return;
  }
  const { start, blocked } = check;
  const base = [
    local(-4.5, -3.6), local(4.5, -3.6), local(4.5, 3.55), local(1.68, 3.55),
    local(1.68, 4.52), local(-1.68, 4.52), local(-1.68, 3.55), local(-4.5, 3.55)
  ];
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.setLineDash([5, 6]);
  line(base, 1.4, edge + '80', true);
  ctx.setLineDash([]);
  fill(issue ? '#ff364023' : '#91ff680b');

  const yaw = Math.atan2(camera.position.x - site.x, camera.position.z - site.z) - site.yaw;
  const side = Math.sin(yaw) > 0 ? 1 : -1, front = Math.cos(yaw) > 0 ? 1 : -1;
  for (const segment of [
    side > 0 ? [base[1], base[2]] : [base[0], base[7]],
    front > 0 ? base.slice(2) : base.slice(0, 2),
  ]) {
    ctx.shadowBlur = 10;
    ctx.shadowColor = issue ? '#ff2b19' : '#77fd4c';
    line(segment, 6, edge + '55');
    ctx.shadowBlur = 0;
    line(segment, 3.8, '#0c231f85');
    line(segment, 2, edge);
  }
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    if (x !== side && z !== front) continue;
    const corner = [local(x * 3.48, z * 3.86), local(x * 4.86, z * 3.86), local(x * 4.86, z * 2.7)];
    line(corner, 6, '#16302380');
    line(corner, 3.6, edge);
  }
  if (issue && issue !== 'entry' && issue !== 'crowd') return;
  line([local(-.72, 5.89), local(0, 4.91), local(.72, 5.89), local(0, 5.52)], 3, '#493110', true);
  fill(issue === 'entry' ? '#ff8b76' : '#ffe696');

  for (const [i, p] of start.workers.entries()) {
    const [x, y] = project(p);
    const ring = Array.from({ length: 28 }, (_, j) => {
      const angle = j * Math.PI / 14;
      return project({ x: p.x + .49 * Math.cos(angle), z: p.z + .49 * Math.sin(angle) });
    });
    const xs = ring.map(point => point[0]);
    const r = Math.min(width < 500 ? 10 : 12, (Math.max(...xs) - Math.min(...xs)) * .38);
    if (r < 3) continue;
    line(ring, 3, '#201e10ae', true);
    fill(blocked[i] ? '#9e2418e8' : '#23281aa9');
    line(ring, 1.3, blocked[i] ? '#ff8b67' : '#ffde8e', true);
    ctx.save();
    ctx.translate(x, y - r * .85);
    ctx.scale(r / 10, r / 10);
    ctx.beginPath();
    if (blocked[i]) {
      ctx.arc(0, -4, 9, 0, Math.PI * 2);
      fill('#a42e1d');
      ctx.strokeStyle = '#ffae91';
      ctx.stroke();
      for (const d of [-3.4, 3.4]) line([[-3.4, -4 - d], [3.4, -4 + d]], 2.2, '#fff0d6');
    } else {
      ctx.strokeStyle = '#3e3018';
      ctx.lineWidth = 2;
      ctx.arc(0, -6, 3.5, 0, Math.PI * 2);
      ctx.stroke();
      fill('#ffde8a');
      ctx.beginPath();
      ctx.moveTo(-6, 5);
      ctx.quadraticCurveTo(-6, -1.7, 0, -1.7);
      ctx.quadraticCurveTo(6, -1.7, 6, 5);
      ctx.closePath();
      ctx.stroke();
      fill('#ffde8a');
    }
    ctx.restore();
  }
}

export class ActivityGuide {
  private unit?: Unit;
  private hits: PropHit[] = [];
  private until = 0;
  private count = 0;
  private readonly ray = new Raycaster();
  private readonly direction = new Vector3();

  public draw(canvas: OffscreenCanvas, viewport: Viewport, camera: PerspectiveCamera, world: Landscape) {
    const v = world.village!;
    const { width, height } = viewport;
    const selected = v.party.selected;
    const now = performance.now();
    if ((selected ?? undefined) !== this.unit || now >= this.until || this.count !== v.buildings.length) {
      this.unit = selected ?? undefined;
      this.count = v.buildings.length;
      this.hits = [];
      this.until = now + 2500;
      if (selected) {
        const role = v.party.residents.get(selected.id)!.profession;
        const resources = role === 'miner' ? ['stone', 'clay', 'ironOre', 'gold'] as const :
          role === 'woodcutter' ? ['wood'] as const : role === 'farmer' ? ['food'] as const : [];
        for (const kind of resources) {
          this.hits.push(...v.nearby(selected, selected.position, [kind], 55, role === 'miner' ? 3 : 7));
        }
      }
    }
    // Завершение стройки при работающем автопилоте не требует приказа игрока.
    const stopped = v.units.filter(u => v.idle(u) && (v.party.gathering.stoppedWork(u.id) ||
      (!v.ai.enabled && v.stopped.has(u))));
    if (!this.hits.length && !stopped.length) {
      if (canvas.width !== 1) canvas.width = canvas.height = 1;
      return;
    }
    const w = Math.round(width * 1.5), h = Math.round(height * 1.5);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const ctx = getContext2D(canvas);
    ctx.setTransform(1.5, 0, 0, 1.5, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const point = new Vector3();
    const marker = (x: number, y: number, z: number, idle: boolean) => {
      point.set(x, y, z).project(camera);
      if (Math.abs(point.z) >= 1 || Math.abs(point.x) > 1 || Math.abs(point.y) > 1) return;
      if (!idle) {
        this.direction.set(x, y, z).sub(camera.position);
        this.ray.far = this.direction.length();
        this.ray.set(camera.position, this.direction.normalize());
        if (world.behindBuilding(this.ray)) return;
      }
      const u = (point.x + 1) * width / 2, t = (1 - point.y) * height / 2;
      ctx.beginPath();
      ctx.ellipse(u, t, idle ? 9 : 11, idle ? 9 : 5, 0, 0, Math.PI * 2);
      ctx.strokeStyle = '#172c24';
      ctx.lineWidth = 4;
      ctx.stroke();
      if (idle) {
        ctx.fillStyle = '#ffdb88';
        ctx.fill();
        ctx.font = 'bold 14px sans-serif';
        ctx.fillStyle = '#342010';
        ctx.textAlign = 'center';
        ctx.fillText('!', u, t + 5);
      } else {
        ctx.strokeStyle = '#b7f4a1';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    };
    for (const { patch, kind, index } of this.hits) {
      if (!patch.remaining[kind][index]) continue;
      const data = patch[kind], i = index * 6;
      marker(data[i], data[i + 1] + (sourceResource[kind] === 'wood' ? .55 : .18), data[i + 2], false);
    }
    for (const u of stopped) marker(u.position.x, u.position.y + 2.3, u.position.z, true);
  }
}
