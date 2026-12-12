import * as T from 'three';
import { TILE, tileIndices } from '../terrain/Terrain';
import type { Environment } from '../terrain/TerrainTypes';
import { groundMaterial, waterMaterial, type SharedUniforms } from './Materials';

interface Tile {
  bounds: T.Box3;
  matrix: T.Matrix4;
  wet: boolean;
  rim: boolean;
}

interface Level {
  geometry: T.BufferGeometry;
  batch: T.InstancedMesh;
  lake: T.InstancedMesh;
}

/** Участки одного уровня детализации используют общую геометрию земли и воды.
 * Вершинный шейдер берёт высоту из карты в мировых координатах.
 */
export class TerrainTiles {
  private readonly matrix = new T.Matrix4();
  private readonly frustum = new T.Frustum();
  private readonly land: T.ShaderMaterial;
  private readonly water: T.ShaderMaterial;
  private readonly levels: Level[];
  private readonly tiles: Tile[];

  constructor(root: T.Group, env: Environment, uniforms: SharedUniforms) {
    this.land = groundMaterial(uniforms);
    this.water = waterMaterial(uniforms);
    const span = env.step * TILE;
    const vertices = [];
    for (let z = 0; z <= TILE; z++) for (let x = 0; x <= TILE; x++) vertices.push(x, 0, z);
    const attribute = new T.Float32BufferAttribute(vertices, 3);
    this.levels = [1, 2, 4, 8].map((stride) => {
      const geometry = new T.BufferGeometry();
      geometry.setAttribute('position', attribute);
      geometry.setIndex(tileIndices(stride));
      const batch = new T.InstancedMesh(geometry, this.land, env.patches.length);
      const lake = new T.InstancedMesh(geometry, this.water, env.patches.length);
      batch.name = 'terrain';
      lake.name = 'water';
      for (const obj of [batch, lake]) {
        obj.frustumCulled = false;
        obj.receiveShadow = true;
        root.add(obj);
      }
      return { geometry, batch, lake };
    });

    this.tiles = env.patches.map(({ x, z }) => {
      const i0 = (x + env.size / 2) / env.step,
        j0 = (z + env.size / 2) / env.step;
      let low = Infinity,
        high = -Infinity;
      for (let j = 0; j <= TILE; j++) {
        const row = (j0 + j) * (env.cells + 1) + i0;
        for (let i = 0; i <= TILE; i++) {
          const h = env.values[row + i];
          low = Math.min(low, h);
          high = Math.max(high, h);
        }
      }
      const bounds = new T.Box3(new T.Vector3(x, low, z), new T.Vector3(x + span, Math.max(0, high), z + span));
      return {
        bounds,
        matrix: new T.Matrix4().makeTranslation(x, 0, z),
        wet: low < 0,
        rim: i0 === 0 || j0 === 0 || i0 + TILE === env.cells || j0 + TILE === env.cells,
      };
    });
  }

  public update(camera: T.Camera, reflecting: boolean): boolean {
    const { frustum, matrix, levels, tiles } = this;
    frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const { batch, lake } of levels) batch.count = lake.count = 0;
    let waterInView = false;
    for (const tile of tiles) {
      const d = tile.bounds.distanceToPoint(camera.position);
      const visible = frustum.intersectsBox(tile.bounds);
      if (visible && tile.wet) waterInView = true;
      // Даже на обзорной карте шаг у берега ограничен, чтобы сохранить узкие притоки.
      const lod = d < 161 ? 0 : tile.wet || d < 343 ? 1 : d < 849 ? 2 : 3;
      const { batch, lake } = levels[lod];
      if (visible || (reflecting && d < 557)) batch.setMatrixAt(batch.count++, tile.matrix);
      if (tile.rim || (tile.wet && visible)) lake.setMatrixAt(lake.count++, tile.matrix);
    }
    for (const { batch, lake } of levels) {
      batch.instanceMatrix.needsUpdate = lake.instanceMatrix.needsUpdate = true;
    }

    return waterInView;
  }

  public showWater(visible: boolean): void {
    for (const { lake } of this.levels) lake.visible = visible;
  }

  public dispose(): void {
    for (const { geometry, batch, lake } of this.levels) {
      geometry.dispose();
      batch.dispose();
      lake.dispose();
    }
    this.land.dispose();
    this.water.dispose();
  }
}
