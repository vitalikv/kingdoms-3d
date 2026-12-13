import { Vector3, type PerspectiveCamera } from 'three';
import { getContext2D } from './Canvas2D';
import type { HeightSampler, PointXZ } from '../terrain/TerrainTypes';
import type { PlacementCheck } from '../terrain/Placement';
import { hallPoint } from '../terrain/TownHall';
import type { Viewport } from '../worker/WorkerTypes';

type Point = [number, number];

/** Привязывает контур, вход и места жителей к тому же кадру, что и модель. */
export function drawPlacement(
  canvas: OffscreenCanvas, viewport: Viewport, camera: PerspectiveCamera, at: HeightSampler, check: PlacementCheck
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
  const { site, start, blocked, issue } = check;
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
