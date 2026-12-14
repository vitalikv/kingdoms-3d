import type { BuildingKind } from '../../core/Buildings.ts';
import { SitePlacement, type Site } from '../terrain/Construction.ts';
import { hallPoint } from '../terrain/TownHall.ts';
import type { PointXZ } from '../terrain/TerrainTypes.ts';
import type { Village } from '../units/Village.ts';

export const distance = (a: PointXZ, b: PointXZ) => Math.hypot(a.x - b.x, a.z - b.z);
const bearing = (a: PointXZ, b: PointXZ) => Math.atan2(b.x - a.x, b.z - a.z);
const goldenAngle = Math.PI * (3 - Math.sqrt(5));
type Candidate = PointXZ & { yaw: number };

// В первую очередь ищем переправу у ближнего берега. Перед дорогой проверкой
// обоих берегов отбрасываем сушу, край карты и открытую воду вдали от суши.
function* crossings(v: Village, toward?: PointXZ): Generator<Candidate | undefined> {
  const { at, env } = v, hall = env.hall!;
  const start = toward ? bearing(hall, toward) : hall.yaw;
  const half = env.size / 2 - 2;
  for (let r = 4; r <= 1.42 * env.size; r += 4) {
    const n = Math.ceil(2 * Math.PI * r / 4);
    for (let i = 0; i < n; i++) {
      const yaw = start + (i % 2 ? i + 1 : -i) * Math.PI / n;
      const p = hallPoint({ ...hall, yaw }, 0, r);
      if (Math.max(Math.abs(p.x), Math.abs(p.z)) >= half || at(p.x, p.z) > .02) {
        yield undefined;
        continue;
      }
      const dx = at(p.x - 4, p.z) - at(p.x + 4, p.z);
      const dz = at(p.x, p.z - 4) - at(p.x, p.z + 4);
      const angle = Math.atan2(dx, dz);
      const bank = hallPoint({ ...p, yaw: angle }, 0, -6);
      if (at(bank.x, bank.z) < .02) { yield undefined; continue; }
      for (const turn of [0, 1, -1, 2, -2, 3, -3, 4])
        yield { ...p, yaw: angle + turn * Math.PI / 8 };
    }
  }
}

export class Sites {
  private readonly attempts = new Map<BuildingKind, number>();
  private shore?: ReturnType<typeof crossings>;
  private bridge?: Candidate;
  private route?: Candidate;
  private supplier?: PointXZ;
  private checked?: PointXZ;
  private readonly phases = new Map<BuildingKind, number>();
  public surveyed = false;

  // Самый длинный прямой отрезок доставки задаёт ось дороги.
  public observe(v: Village) {
    const hall = v.env.hall!;
    if (this.route && this.supplier) return;
    for (const u of v.units) {
      const load = v.party.gathering.info(u.id);
      if (load.stage !== 'delivery') continue;
      let from: PointXZ = u.position;
      if (distance(hall, from) > 10) this.supplier = { x: from.x, z: from.z };
      let longest = 0;
      for (const to of u.path) {
        const d = distance(from, to);
        if (d > longest) {
          this.route = { x: (from.x + to.x) / 2, z: (from.z + to.z) / 2, yaw: bearing(from, to) };
          longest = d;
        }
        from = to;
      }
    }
  }

  public survey(v: Village, toward?: PointXZ) {
    // Если залежь отделена водой, сначала ищем переход по направлению к ней.
    // Ближняя переправа в стороне может выводить совсем на другой остров.
    if (toward && toward !== this.checked) {
      this.checked = toward;
      const hall = v.env.hall!, yaw = bearing(hall, toward);
      const step = Math.max(2, distance(hall, toward) / 160);
      let checks = 0;
      for (let r = step; r < distance(hall, toward) && checks < 5; r += step) {
        const p = hallPoint({ ...hall, yaw }, 0, r);
        if (v.at(p.x, p.z) > .02) continue;
        checks++;
        const draft = new SitePlacement(v, 'bridge', p, yaw);
        if (draft.current.issue || draft.current.site.depth < 4) continue;
        this.bridge = { ...p, yaw };
        return;
      }
    }
    if (this.bridge || this.surveyed) return;
    this.shore ??= crossings(v, toward);
    let checks = 0;
    for (let samples = 0; samples < 3000 && checks < 12; samples++) {
      const next = this.shore.next();
      if (next.done) { this.surveyed = true; break; }
      const p = next.value;
      if (!p) continue;
      checks++;
      const draft = new SitePlacement(v, 'bridge', p, p.yaw);
      if (!draft.current.issue && draft.current.site.depth >= 4) {
        this.bridge = p;
        break;
      }
    }
  }

  public get crossing() { return this.bridge; }

  public reconsider() {
    // Повторный обзор после изменения проходимости, например после добычи валуна.
    if (this.surveyed && !this.bridge) {
      this.surveyed = false;
      this.shore = undefined;
    }
  }

  public find(v: Village, kind: BuildingKind, target?: PointXZ): Site | undefined {
    if (kind === 'bridge') {
      const p = this.bridge;
      if (!p) return;
      const site = new SitePlacement(v, kind, p, p.yaw).confirm(0);
      if (!site) this.bridge = undefined;
      return site;
    }
    const hall = v.env.hall!;
    const farm = v.buildings.find(b => b.site.kind === 'farm')?.site;
    const field = v.buildings.find(b => b.site.kind === 'field')?.site;
    const pair = kind === 'field' ? farm : kind === 'farm' ? field : undefined;
    const road = kind === 'road' ? this.route : undefined;
    const supply = kind === 'warehouse' ? this.supplier : target;
    const origin = road ?? pair ?? supply ?? hall;
    const base = road?.yaw ?? (supply ? bearing(supply, hall) : hall.yaw);
    let cursor = this.attempts.get(kind) ?? 0;
    // Расширяем поиск между решениями. Никаких координат из тестовых карт.
    for (let i = 0; i < 48; i++) {
      const n = cursor++;
      const offset = n * goldenAngle + (this.phases.get(kind) ?? 0);
      const radius = Math.sqrt((road || supply ? 0 : 64) + n * (pair ? 4 : 6));
      const p = hallPoint({ x: origin.x, z: origin.z, yaw: base + offset }, 0, radius);
      if (pair && distance(p, pair) > 30) { cursor = 0; break; }
      if (!road && distance(p, hall.entrance) < 5) continue;
      const yaw = road ? base : bearing(p, hall.entrance) + (n % 4) * Math.PI / 2;
      const draft = new SitePlacement(v, kind, p, yaw);
      if (draft.current.issue) continue;
      const site = draft.confirm(0);
      if (site) {
        this.attempts.set(kind, cursor);
        return site;
      }
    }
    if (!cursor || cursor > 3200) {
      this.phases.set(kind, (this.phases.get(kind) ?? 0) + goldenAngle / 2);
      cursor = 0;
    }
    this.attempts.set(kind, cursor);
  }
}
