import * as T from 'three';
import { smooth } from '../terrain/Terrain';
import type { Environment } from '../terrain/TerrainTypes';
import type { Unit } from '../units/Party';
import type { Landscape } from './Landscape';
import { getContext2D } from './Canvas2D';

function mapPreview({ values, field, cells, size, patches }: Environment) {
  const side = 512;
  const canvas = new OffscreenCanvas(side, side);
  const ctx = getContext2D(canvas);
  const image = ctx.createImageData(side, side),
    data = image.data;
  for (let j = 0, k = 0; j < side; j++)
    for (let i = 0; i < side; i++, k += 4) {
      const l = Math.round((i * cells) / side) + Math.round((j * cells) / side) * (cells + 1);
      const y = values[l],
        u = l * 4;
      if (y < 0) {
        data[k] = 37;
        data[k + 1] = 111 + y * 6;
        data[k + 2] = 123 + y * 4;
      } else {
        const a = field[u] - 128,
          b = field[u + 1] - 128;
        const relief = (1 - (a + 0.55 * b) / 218) * (0.53 + (0.47 * field[u + 3]) / 255);
        const rock = smooth(39, 87, Math.hypot(a, b)),
          snow = smooth(32, 44, y) * (1 - rock);
        const dry = 1 - field[u + 2] / 255;
        data[k] = (89 + dry * 60 + 38 * rock + 112 * snow) * relief;
        data[k + 1] = (121 + dry * 21 + 12 * rock + 101 * snow) * relief;
        data[k + 2] = (67 + dry * 19 + 56 * rock + 151 * snow) * relief;
      }
      data[k + 3] = 255;
    }
  ctx.putImageData(image, 0, 0);
  ctx.translate(side / 2, side / 2);
  ctx.scale(side / size, side / size);
  ctx.fillStyle = '#153c2bb0';
  for (const p of patches)
    for (const trees of [p.pine, p.birch]) {
      for (let i = 0; i < trees.length; i += 6) ctx.fillRect(trees[i] - 1.5, trees[i + 2] - 1.5, 3, 3);
    }
  return canvas;
}

export class Minimap {
  private readonly ctx: OffscreenCanvasRenderingContext2D;
  private readonly floor = new T.Plane(new T.Vector3(0, 1, 0), 0);
  private readonly caster = new T.Raycaster();
  private readonly point = new T.Vector3();
  private readonly corners = [
    new T.Vector2(-1, -1),
    new T.Vector2(1, -1),
    new T.Vector2(1, 1),
    new T.Vector2(-1, 1),
  ];
  private preview!: OffscreenCanvas;

  constructor(canvas: OffscreenCanvas) {
    this.ctx = getContext2D(canvas);
  }

  public setMap(env: Environment): void {
    this.preview = mapPreview(env);
  }

  public draw(world: Landscape, camera: T.Camera, focus: T.Vector3): void {
    const { ctx, floor, caster, point } = this;
    const { size, hall } = world.env;
    const { units, selected } = world.party;
    floor.constant = -focus.y;
    const side = ctx.canvas.width;
    ctx.drawImage(this.preview, 0, 0, side, side);
    ctx.strokeStyle = '#fff5c3';
    ctx.lineWidth = 3.5;
    ctx.fillStyle = '#fffbca2b';
    ctx.beginPath();
    for (const corner of this.corners) {
      caster.setFromCamera(corner, camera);
      if (!caster.ray.intersectPlane(floor, point)) caster.ray.at(size * 3, point);
      ctx.lineTo((0.5 + point.x / size) * side, (0.5 + point.z / size) * side);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (!hall) {
      const current = world.placement?.current;
      if (current) {
        const { x, z } = current.site;
        ctx.beginPath();
        ctx.arc((.5 + x / size) * side, (.5 + z / size) * side, 9, 0, Math.PI * 2);
        ctx.fillStyle = current.issue ? '#ff8b76' : '#ffce54';
        ctx.strokeStyle = '#422c18';
        ctx.lineWidth = 3;
        ctx.fill();
        ctx.stroke();
      }
      return;
    }

    // У входа значок поднимается над отметками отряда.
    ctx.save();
    ctx.translate((0.5 + hall.x / size) * side, (0.5 + hall.z / size) * side);
    ctx.beginPath();
    ctx.moveTo(-12, -16);
    ctx.lineTo(0, -28);
    ctx.lineTo(12, -16);
    ctx.lineTo(9, -16);
    ctx.lineTo(9, -6);
    ctx.lineTo(-9, -6);
    ctx.lineTo(-9, -16);
    ctx.closePath();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#291d16';
    ctx.fillStyle = world.hallSelected ? '#ffe472' : '#f2b76e';
    ctx.stroke();
    ctx.fill();
    ctx.fillStyle = '#44271a';
    ctx.fillRect(-3, -15, 6, 9);
    ctx.restore();

    const drawUnit = (unit: Unit) => {
      const p = unit.position;
      ctx.beginPath();
      ctx.arc((0.5 + p.x / size) * side, (0.5 + p.z / size) * side, 6, 0, Math.PI * 2);
      ctx.fillStyle = unit === selected ? '#ffca50' : '#fff3cd';
      ctx.strokeStyle = '#48311a';
      ctx.lineWidth = 2;
      ctx.fill();
      ctx.stroke();
    };
    if (world.party.root.parent) {
      for (const unit of units) if (unit !== selected) drawUnit(unit);
      if (selected) drawUnit(selected);
    }
    const marker = world.sourceMarker;
    if (marker.z > 0) {
      ctx.beginPath();
      ctx.arc((0.5 + marker.x / size) * side, (0.5 + marker.y / size) * side, 11, 0, Math.PI * 2);
      ctx.strokeStyle = '#34220f';
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.strokeStyle = '#ffdb72';
      ctx.lineWidth = 4;
      ctx.stroke();
    }
  }
}
