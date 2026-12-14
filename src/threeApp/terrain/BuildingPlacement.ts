import type { PointXZ } from './TerrainTypes.ts';

type Pose = PointXZ & { yaw: number };
const fullTurn = 2 * Math.PI;

/** Общие действия с макетом. Проверка основания и входа зависит от типа здания. */
export abstract class BuildingPlacement<T extends { site: Pose; issue?: string }> {
  private readonly origin: Pose;
  private anchor: PointXZ;
  public current: T;
  public revision = 0;

  protected constructor(initial: T, pivot: PointXZ = initial.site) {
    this.origin = { x: pivot.x, z: pivot.z, yaw: initial.site.yaw };
    this.anchor = this.origin;
    this.current = initial;
  }

  protected abstract evaluate(point: PointXZ, yaw: number): T | undefined;

  public get suggested(): boolean {
    const { site } = this.current;
    return site.x === this.origin.x && site.z === this.origin.z && site.yaw === this.origin.yaw;
  }

  private update(point: PointXZ, yaw: number): void {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.z) || !Number.isFinite(yaw)) return;
    const next = this.evaluate(point, yaw);
    if (!next) return;
    this.anchor = { x: point.x, z: point.z };
    this.current = next;
    this.revision++;
  }

  public move(point: PointXZ): void {
    this.update(point, this.current.site.yaw);
  }

  public turn(radians = -Math.PI / 2): void {
    const { site } = this.current;
    const relative = (site.yaw - this.origin.yaw + radians) % fullTurn;
    // Убираем погрешность при возврате к исходному углу после полного оборота.
    const delta = Math.abs(relative) < 1e-10 || fullTurn - Math.abs(relative) < 1e-10 ? 0 : relative;
    this.update(this.anchor, this.origin.yaw + delta);
  }

  public reset(): void {
    this.update(this.origin, this.origin.yaw);
  }

  protected recheck(revision: number): T | undefined {
    if (revision !== this.revision) return;
    const { site } = this.current;
    const next = this.evaluate(this.anchor, site.yaw);
    if (!next) return;
    this.current = next;
    if (!next.issue) return next;
  }
}
