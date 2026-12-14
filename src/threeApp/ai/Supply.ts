import type { ResourceKind } from '../../core/ResourceManager.ts';
import type { PropHit } from '../interaction/PropPicking.ts';
import { sourceResource } from '../terrain/Resources.ts';
import { PROP_KINDS, type PointXZ } from '../terrain/TerrainTypes.ts';
import { gatheringRate, specializes } from '../units/Gathering.ts';
import type { Unit } from '../units/Party.ts';
import type { Village } from '../units/Village.ts';
import type { Economy, Policy } from './Economy.ts';
import { distance } from './Sites.ts';

const materials = ['wood', 'stone', 'food', 'clay', 'ironOre'] as const;
const names = { wood: 'древесины', stone: 'камня', food: 'еды', clay: 'глины', ironOre: 'руды', gold: 'золота' };

// Сравниваем выход груза за круговой рейс, включая путь к месту добычи.
export function byYield(v: Village, unit: Unit, hits: PropHit[]) {
  const capacity = v.party.gathering.info(unit.id).capacity;
  const score = ({ patch, kind, index }: PropHit) => {
    const data = patch[kind], i = index * 6;
    const p = { x: data[i], z: data[i + 2] };
    const load = Math.min(capacity, patch.remaining[kind][index]);
    return load / (5 + distance(unit.position, p) + distance(p, v.env.hall!.entrance));
  };
  return hits.sort((a, b) => score(b) - score(a));
}

export class Supply {
  // Учитываем только поручения, выданные этим планировщиком. Любой принятый
  // приказ игрока сразу возвращает управление работником до конца поручения.
  public readonly assigned = new Set<Unit>();
  private readonly waiting = new Map<Unit, number>();
  private readonly fieldWorkers = new Set<Unit>();
  private readonly retry = new Map<ResourceKind, number>();
  private readonly radius = new Map<ResourceKind, number>();
  public readonly locations = new Map<ResourceKind, PointXZ>();
  private bridges = 0;
  public blocked?: ResourceKind;
  public toward?: PointXZ;

  public get obstacle() {
    return this.blocked ? 'Ищем источник ' + names[this.blocked] : '';
  }

  public idleTask(u: Unit) {
    if (this.fieldWorkers.has(u)) return 'Ждёт готовности поля';
    if ((this.waiting.get(u) ?? 0) < 2) return 'Ждёт назначения';
    return this.obstacle || 'В резерве · нет свободных задач';
  }

  private failed(v: Village, kind: ResourceKind, radius: number) {
    const limit = v.env.size * 1.42;
    this.retry.set(kind, radius >= limit ? 30 : 6);
    this.radius.set(kind, Math.min(limit, radius * 2));
    // Направление недоступного месторождения пригодится при выборе берега.
    if (this.toward) return;
    let nearest = Infinity;
    for (const patch of v.env.patches) for (const k of PROP_KINDS) {
      if (sourceResource[k] !== kind) continue;
      for (let i = 0; i < patch.remaining[k].length; i++) {
        if (!patch.remaining[k][i]) continue;
        const p = { x: patch[k][6 * i], z: patch[k][6 * i + 2] };
        const d = distance(p, v.env.hall!);
        if (d < nearest) { nearest = d; this.toward = p; }
      }
    }
  }

  public update(v: Village, e: Economy, policy: Policy) {
    const gathering = v.party.gathering;
    const bridges = v.buildings.filter(b => b.site.kind === 'bridge' && b.progress === 1).length;
    if (this.bridges !== bridges) {
      this.bridges = bridges;
      this.retry.clear();
      this.radius.clear();
      this.toward = undefined;
    }
    for (const [k, n] of this.retry) {
      if (n <= 1 || e.need(k) <= 0) this.retry.delete(k);
      else this.retry.set(k, n - 1);
    }
    const workers = new Map<ResourceKind, number>();
    for (const u of v.units) {
      const job = gathering.info(u.id);
      if (v.idle(u)) {
        this.assigned.delete(u);
        if (job.amount) { gathering.unload(u); continue; }
        this.waiting.set(u, (this.waiting.get(u) ?? 0) + 1);
        continue;
      }
      this.waiting.delete(u);
      if (!job.resource || !gathering.busy(u.id)) continue;
      const k = job.resource;
      // Не срываем начатую разгрузку. После покрытия потребности сдаём и неполный груз.
      if (this.assigned.has(u) && job.amount && job.stage !== 'delivery' && e.need(k) <= 0) {
        if (gathering.unload(u)) this.assigned.delete(u);
        continue;
      }
      workers.set(k, (workers.get(k) ?? 0) + 1);
    }

    // Не отправляем последнюю свободную фермерку в дальний рейс за несколько
    // секунд до окончания работ на поле. Строительница сама сможет его занять.
    this.fieldWorkers.clear();
    const available = v.units.filter(u => v.idle(u) && !gathering.loaded(u.id));
    if (!e.urgent) for (const b of v.buildings) {
      if (b.site.kind !== 'field' || b.progress === 1 || !v.hasFarm(b)) continue;
      const builder = v.worker(b);
      if (!builder || builder.path.length || v.party.residents.get(builder.id)!.profession === 'farmer') continue;
      const i = available.findIndex(u => v.party.residents.get(u.id)!.profession === 'farmer');
      if (i !== -1) this.fieldWorkers.add(available.splice(i, 1)[0]);
    }

    // Выбор пары житель + ресурс с учётом профессии и уже заданных поручений.
    const options = [];
    for (const k of materials) {
      if (e.unassigned(k) <= 0 || this.retry.has(k)) continue;
      if (k === 'food' && e.fed && !e.urgent && v.units.length >= e.target) continue;
      const weight = k === 'food' ? (e.urgent ? 8 : 2.2) : k === 'wood' ? 2.4 :
        k === 'stone' ? 2 : k === 'clay' ? 1.2 : .45;
      for (const u of available) {
        const resident = v.party.residents.get(u.id)!;
        // Свободные гражданские нужны для строек и производственных циклов.
        const specialist = specializes(resident.profession, k);
        const bonus = !specialist && v.builder(u) && e.completed.size >= 3 ? .78 : 1;
        const priority = k === 'food' && e.urgent ? 2 : specialist ? 1 : 0;
        options.push({ u, k, priority, score: weight * gatheringRate(resident, k) * bonus, wait: this.waiting.get(u)! });
      }
    }
    let searches = 0;
    const occupied = new Set<ResourceKind>();
    for (const { k, u } of options.sort((a, b) => b.priority - a.priority || b.score - a.score || b.wait - a.wait)) {
      if (!v.idle(u) || this.retry.has(k) || occupied.has(k)) continue;
      const count = workers.get(k) ?? 0;
      const base = k === 'wood' && e.need(k) > 24 ? policy.woodcutters :
        (k === 'food' && e.urgent || k === 'stone' && e.need(k) > 10) ? 2 : 1;
      // Оставляем руки для других материалов, даже если леса хватит на весь отряд.
      const limit = v.ai.growth && k !== 'food' ?
        Math.max(base, Math.min(v.ai.growth.slots[k], Math.ceil(v.units.length / 2))) : base;
      if (count >= limit || e.unassigned(k) <= 0) continue;
      if (++searches > 3) break;
      const radius = this.radius.get(k) ?? (v.ai.growth && k === 'stone' ? 160 : 80);
      const samples = k === 'stone' ? (v.ai.growth ? 48 : 18) : 6;
      const hits = byYield(v, u, v.nearby(u, v.env.hall!, [k], radius, samples));
      if (!hits.length) { this.failed(v, k, radius); continue; }
      const hit = hits.find(h => !gathering.claimed(h) && gathering.assign(u, h));
      if (!hit) { occupied.add(k); continue; }
      const data = hit.patch[hit.kind], i = hit.index * 6;
      this.locations.set(k, { x: data[i], z: data[i + 2] });
      v.stopped.delete(u);
      this.assigned.add(u);
      this.waiting.delete(u);
      workers.set(k, count + 1);
    }
    this.blocked = materials.find(k => this.retry.has(k) && !workers.has(k) && (k !== 'food' || !e.fed));
  }
}
