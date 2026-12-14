import { builders, inviteCost, kinds, plans, recipes, trades, type BuildingKind } from '../../core/Buildings.ts';
import { professions } from '../../core/Residents.ts';
import type { Building } from '../terrain/Construction.ts';
import type { Unit } from '../units/Party.ts';
import type { Village } from '../units/Village.ts';
import { add, economy, priority, standardPolicy, type Economy, type Policy } from './Economy.ts';
import { Growth } from './Growth.ts';
import { distance, Sites } from './Sites.ts';
import { Supply } from './Supply.ts';

export interface AIState {
  enabled: boolean;
  growth?: boolean;
  traded: boolean;
  gathering: number[];
}

const sale = trades.findIndex(t => t.input.tools && t.output.gold);
const purchase = trades.findIndex(t => t.input.gold && t.output.food);
const stone = trades.findIndex(t => t.input.gold && t.output.stone);

export class SettlementAI {
  public enabled = false;
  public growth?: Growth;
  public traded = false;
  public goal = '';
  public policy: Policy = standardPolicy;
  private readonly supply = new Supply();
  private readonly sites = new Sites();
  private readonly retry = new Map<BuildingKind, number>();
  private timer = 0;
  private needs?: Economy;
  private lastProgress = '';
  private waiting = 0;

  public setEnabled(enabled: boolean, growth = false) {
    this.enabled = enabled;
    this.growth = enabled && growth ? new Growth() : undefined;
    this.timer = 0;
    this.goal = enabled ? 'Оцениваем запасы и участки' : '';
    this.needs = undefined;
  }

  public release(u: Unit) { this.supply.assigned.delete(u); }

  public idleTask(u: Unit) { return this.supply.idleTask(u); }

  public endTrip(u: Unit, automatic: boolean) {
    // После разгрузки следующий рейс выбирается по новой смете. Ручную
    // добычу житель продолжает у своего источника, пока действует приказ.
    return this.enabled && (automatic || this.supply.assigned.has(u));
  }

  public save(units: Unit[]): AIState {
    return { enabled: this.enabled, growth: !!this.growth, traded: this.traded, gathering: units.flatMap((u, i) =>
      this.supply.assigned.has(u) ? [i] : []) };
  }

  public restore(units: Unit[], state?: AIState) {
    if (!state) return;
    this.setEnabled(state.enabled === true, state.growth === true);
    this.traded = state.traded === true;
    for (const i of state.gathering) if (units[i]) this.supply.assigned.add(units[i]);
  }

  // Действующую партию всегда доводим до конца. Автоматический запуск
  // следующей зависит от остатка потребности, в том числе у других зданий.
  public permits(b: Building) {
    const e = this.needs;
    if (!this.enabled || !e || b.cycle || b.progress < 1) return true;
    switch (b.site.kind) {
      case 'sawmill': return e.projected.boards < (e.cost.boards ?? 0);
      case 'kiln': return e.projected.bricks < (e.cost.bricks ?? 0);
      case 'smithy': return e.projected.tools < (e.cost.tools ?? 0) &&
        e.projected.boards >= e.reservedBoards + recipes.smithy.input.boards;
      case 'lodge': return e.unassigned('wood') > 0;
      case 'quarry': return e.unassigned('stone') > 0;
      default: return true;
    }
  }

  private invite(v: Village, e: Economy) {
    if (this.growth) {
      const role = this.growth.plan(v, e, this.policy, this.timer);
      if (!role) return;
      const error = v.invite(role);
      this.growth.report.reason = error ?? 'Новый житель · ' + professions[role];
      return this.growth.report.reason;
    }
    if (v.units.length >= e.target || v.hungry) return;
    const reserve = v.units.length + 1;
    if (v.stock.get('food') < inviteCost + reserve) return;
    const demand = { woodcutter: e.need('wood') > 40 ? 2 : 1, farmer: e.fed ? 1 : 2,
      miner: e.need('stone') + e.need('clay') > 0 ? 2 : 1 };
    const score = (role: typeof builders[number]) =>
      demand[role] - v.units.filter(u => v.party.residents.get(u.id)!.profession === role).length;
    const role = [...builders].sort((a, b) => score(b) - score(a))[0];
    const error = v.invite(role);
    return error ?? 'Новый житель · ' + professions[role];
  }

  private construct(v: Village, e: Economy) {
    for (const [k, n] of this.retry) {
      if (n <= 1) this.retry.delete(k);
      else this.retry.set(k, n - 1);
    }
    const workers = v.units.filter(u => v.builder(u) && v.idle(u) && !v.party.gathering.loaded(u.id));
    const score = (u: Unit) => distance(u.position, v.env.hall!.entrance);
    workers.sort((a, b) => score(a) - score(b));
    const sites = v.buildings.filter(b => b.progress < 1);
    const unfinished = sites.find(b => !b.paused && !v.worker(b));
    if (unfinished && workers.some(u => !v.resume(unfinished, u)))
      return 'Продолжаем · ' + plans[unfinished.site.kind].title;
    const upgrade = v.center.upgrade;
    const improving = upgrade && v.worker(upgrade);
    if (!workers.length || sites.filter(b => v.worker(b)).length + (improving ? 1 : 0) >= this.policy.construction) return;
    const blocked = !!this.supply.blocked;
    const next = v.nextLevel;
    const bridgeFirst = blocked && e.missing.includes('bridge') && this.sites.crossing;
    const canExpand = e.completed.has('house') && e.completed.has('field') && !e.urgent && !bridgeFirst;
    if (next && !improving && !upgrade?.paused && (upgrade || canExpand && v.available(next.cost)) &&
        workers.some(u => !v.improve(u.id))) {
      if (!upgrade) add(e.cost, next.cost, -1);
      return 'Улучшаем центр · ' + next.title;
    }
    const candidates = e.missing.filter(k => !this.retry.has(k) && (k !== 'bridge' || this.sites.crossing) &&
      priority(k, e, blocked) && v.available(plans[k].cost));
    candidates.sort((a, b) => priority(b, e, blocked) - priority(a, e, blocked));
    // После ручного улучшения центра мест уже больше пяти. Приоритет дома
    // тогда ниже, но зарезервированные материалы всё равно можно потратить на него.
    const houseFirst = e.missing.includes('house') && !this.retry.has('house') && !e.urgent && !blocked;
    const farmFirst = this.growth && e.missing.includes('farm') && !this.retry.has('farm') && !blocked;
    const kind = houseFirst ? candidates.find(k => k === 'house') :
      farmFirst ? candidates.find(k => k === 'farm') : candidates[0];
    if (!kind) return;
    if (bridgeFirst && kind !== 'bridge' && !e.urgent &&
        this.supply.blocked !== 'wood' && this.supply.blocked !== 'stone') return;
    const target = kind === 'lodge' ? this.supply.locations.get('wood') :
      kind === 'quarry' ? this.supply.locations.get('stone') : undefined;
    const site = this.sites.find(v, kind, target);
    if (!site) {
      this.retry.set(kind, 3);
      return 'Ищем участок · ' + plans[kind].title;
    }
    const builder = workers.sort((a, b) => score(a) + distance(a.position, site.entrance) -
      score(b) - distance(b.position, site.entrance))[0];
    const error = v.build(site, builder.id);
    if (error) { this.retry.set(kind, 2); return error; }
    add(e.cost, plans[kind].cost, -1);
    return 'Начинаем · ' + plans[kind].title;
  }

  private status(v: Village, e: Economy) {
    const active = v.buildings.find(b => b.progress < 1 && v.worker(b));
    if (active) return 'Строим · ' + plans[active.site.kind].title;
    const paused = v.buildings.find(b => b.paused && b.progress < 1);
    if (paused) return 'На паузе · ' + plans[paused.site.kind].title;
    const next = v.nextLevel;
    if (next && v.center.upgrade) return (v.center.upgrade.paused ? 'На паузе · ' : 'Строим · ') + next.title;
    if (e.completed.size === kinds.length && !next && !e.urgent && !e.missing.length) {
      if (!this.traded) return this.supply.obstacle || 'Все проекты готовы · готовим обмен';
      if (this.growth && (e.cost.tools || e.cost.bricks)) return 'Выпускаем товары для рынка';
      return 'Все проекты готовы · хозяйство работает';
    }
    if (e.urgent) return 'Пополняем запасы еды';
    if (this.supply.blocked) return this.supply.obstacle;
    if (e.missing.includes('house')) return e.completed.has('house') ? 'Собираем на дом' : 'Собираем на первый дом';
    if (e.missing.includes('bridge') && !this.sites.crossing)
      return this.sites.surveyed ? 'Подходящей переправы пока нет' : 'Ищем место для моста';
    if (e.need('wood') > 0 || e.need('stone') > 0) return 'Заготавливаем материалы';
    if (e.missing.includes('smithy') || e.missing.includes('market')) return 'Готовим доски и кирпичи';
    if (next) return 'Копим на улучшение · ' + next.title;
    return 'Подбираем площадку и строителя';
  }

  public update(v: Village, dt: number) {
    if (!this.enabled || !v.env.hall || !v.units.length) return false;
    this.timer -= dt;
    if (this.timer > 0) return false;
    this.timer = 2;
    const e = economy(v, this.policy, this.traded, this.growth);
    this.needs = e;
    this.sites.observe(v);
    if (e.missing.includes('bridge')) this.sites.survey(v, this.supply.toward);
    const market = v.buildings.find(b => b.site.kind === 'market' && b.progress === 1);
    let note: string | undefined;
    if (market && !this.traded && v.available(trades[sale].input) && !v.trade(market, sale)) {
      this.traded = true;
      note = 'Инструмент продан на рынке';
    }
    if (market && e.urgent && v.available(trades[purchase].input) && !v.trade(market, purchase))
      note = 'Покупаем еду на рынке';
    else if (market && this.traded && e.fed && !e.urgent && e.need('stone') > 0 &&
        v.available(trades[stone].input) && !v.trade(market, stone))
      note = 'Покупаем камень на рынке';
    v.dispatch(true);
    const arrival = this.invite(v, e);
    const construction = this.construct(v, e);
    this.supply.update(v, e, this.policy);
    this.goal = construction ?? note ?? arrival ?? this.status(v, e);
    const progress = [v.units.length, v.buildings.length, e.completed.size, v.center.level, v.stock.get('wood'),
      v.stock.get('stone'), v.stock.get('clay'), v.products.boards, v.products.bricks].join('/');
    this.waiting = progress === this.lastProgress ? this.waiting + this.timer : 0;
    this.lastProgress = progress;
    if (this.waiting >= 60 && e.missing.length && !construction) {
      this.waiting = 0;
      this.retry.clear();
      this.sites.reconsider();
      this.goal = this.supply.obstacle || this.status(v, e);
    }
    return true;
  }
}
