import { Raycaster, type InstancedMesh, type Intersection } from 'three';
import type { Patch, PropKind } from '../terrain/TerrainTypes.ts';

export interface PropBatch {
  mesh: InstancedMesh;
  patch: Patch;
  kind: PropKind;
  mask?: ImageData;
}

export interface PropHit {
  patch: Patch;
  kind: PropKind;
  index: number;
}

// Ветки и листья рисуются на прозрачных плоскостях. Отрицательная V обозначает
// сплошную геометрию ствола и дальних крон (см. plantMaterial).
function solid(hit: Intersection, mask?: ImageData): boolean {
  const uv = hit.uv;
  if (!mask || !uv || uv.y < 0) return true;
  const x = Math.min(mask.width - 1, Math.floor(uv.x * mask.width));
  const y = Math.min(mask.height - 1, Math.floor((1 - uv.y) * mask.height));
  return mask.data[(y * mask.width + x) * 4 + 3] >= 59;
}

export function pickProp({ ray, near, far }: Raycaster, batches: PropBatch[], limit: number): PropHit | null {
  let closest: PropHit | null = null;
  const hits: Intersection[] = [];
  const caster = new Raycaster(ray.origin, ray.direction, near, Math.min(far, limit));
  for (const { mesh, patch, kind, mask } of batches) {
    if (!mesh.visible) continue;
    const bounds = mesh.boundingSphere;
    if (bounds && ray.origin.distanceTo(bounds.center) > caster.far + bounds.radius) continue;
    hits.length = 0;
    caster.intersectObject(mesh, false, hits);
    const hit = hits.find((item) => solid(item, mask));
    if (!hit || hit.instanceId === undefined) continue;
    closest = { patch, kind, index: hit.instanceId };
    caster.far = hit.distance;
  }
  return closest;
}
