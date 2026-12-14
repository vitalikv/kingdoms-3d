import { builders, centerLevels, goods, inviteCost, kinds, plans, recipes, trades, type Cost, type Goods, type Profession } from '@/core/Buildings';
import { professions, type UnitId } from '@/core/Residents';
import { ResourceManager, type ResourceKind } from '@/core/ResourceManager';
import type { BuildIssue } from '@/threeApp/terrain/Construction';
import type { MainToWorkerMsg, VillageAction, VillageReport } from '@/threeApp/worker/WorkerTypes';
import { info } from './ResourceBar';
import './village.css';

const issueText: Record<BuildIssue | 'offscreen', string> = {
  water: 'Нужна сухая площадка', border: 'Слишком близко к краю карты',
  slope: 'Слишком крутой склон', occupied: 'Площадка занята', person: 'Здесь стоит житель',
  entry: 'К месту работы нет пути', blocked: 'Здание перекроет проход',
  river: 'Укажите точку на воде', bank: 'Не найдены два берега. Поверните мост или выберите другое место',
  offscreen: 'Место за краем экрана. Нажмите Home',
};
const el = (id: string) => document.getElementById(id)!;
const button = (id: string) => el(id) as HTMLButtonElement;
const stock = ResourceManager.inst();

function price(cost: Cost) {
  return Object.entries(cost).map(([k, n]) => (k in goods ?
    goods[k as keyof Goods] : info[k as ResourceKind][0]) + '\u00a0' + n).join(' · ');
}

export class VillagePanel {
  private readonly root = el('village');
  private readonly menu = el('projects');
  private readonly card = el('civic');
  private readonly list = el('project-items');
  private readonly builder = el('builder') as HTMLSelectElement;
  private readonly recruit = el('recruit') as HTMLSelectElement;
  private readonly submit = button('civic-submit');
  private readonly send: (action: VillageAction) => void;
  private readonly deselect: () => void;
  private mapId = 0;
  private state?: VillageReport;
  private registry = false;
  private hiring = false;
  private timer?: number;
  private builderKey = '';
  private listKey = '';

  constructor(post: (msg: MainToWorkerMsg) => void) {
    this.send = command => post({ type: 'village', mapId: this.mapId, ...command });
    this.deselect = () => post({ type: 'deselect' });
    for (const role of builders) this.recruit.add(new Option(professions[role], role));
    for (const [i, level] of centerLevels.entries()) {
      const item = document.createElement('li');
      item.textContent = level.title;
      el('center-steps').append(item);
      item.title = i ? price(level.cost) + ' · ' + level.time + ' с' : 'Основание поселения';
    }
    button('center-open').onclick = () => {
      this.open(false);
      if (this.state?.selected === 0) this.deselect();
      else this.send({ action: 'center' });
    };
    button('center-toggle').onclick = () => {
      this.hiring = !this.hiring;
      this.refresh();
    };
    button('build-list').onclick = () => this.open(this.menu.hidden);
    button('idle-unit').onclick = () => { this.open(false); this.send({ action: 'idle' }); };
    button('game-speed').onclick = () => this.send({ action: 'speed' });
    button('save-game').onclick = () => this.send({ action: 'save' });
    for (const id of ['autopilot', 'growth']) button(id).onclick = () => this.send({
      action: 'autopilot', enabled: button(id).getAttribute('aria-pressed') !== 'true', growth: id === 'growth',
    });
    button('blueprints').onclick = () => { this.registry = false; this.projects(); };
    button('registry').onclick = () => { this.registry = true; this.projects(); };
    button('close-projects').onclick = () => this.open(false);
    button('close-civic').onclick = () => this.state?.draft ? this.send({ action: 'cancel' }) : this.deselect();
    button('turn-site').onclick = () => this.send({ action: 'turn' });
    el('view').addEventListener('pointerdown', () => this.open(false));
    document.addEventListener('keydown', e => {
      if (this.root.hidden || !el('stage').classList.contains('playing')) return;
      if (e.code === 'Escape' && !this.menu.hidden) {
        this.open(false);
        e.stopPropagation();
      }
      if (e.code === 'KeyR' && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey && this.state?.draft)
        this.send({ action: 'turn' });
    });
  }

  public reset(mapId: number) {
    this.mapId = mapId;
    this.state = undefined;
    this.root.hidden = this.card.hidden = el('village-notice').hidden = true;
    this.open(false);
    this.registry = false;
    this.listKey = this.builderKey = '';
    el('stage').classList.remove('building');
  }

  public notice(message: string) {
    const box = el('village-notice');
    clearTimeout(this.timer);
    box.textContent = message;
    box.hidden = false;
    this.timer = window.setTimeout(() => box.hidden = true, 3100);
  }

  private open(open: boolean) {
    this.menu.hidden = !open;
    el('build-list').setAttribute('aria-expanded', String(open));
    if (open) {
      this.deselect();
      this.projects();
    }
  }

  private enough(cost: Cost) {
    return Object.entries(cost).every(([k, n]) => this.amount(k) >= n);
  }

  private amount(k: string) {
    return k in goods ? this.state!.products[k as keyof Goods] : stock.get(k as ResourceKind);
  }

  private materials(cost: Cost) {
    return Object.entries(cost).map(([k, n]) =>
      (k in goods ? goods[k as keyof Goods] : info[k as ResourceKind][0]) + '\u00a0' + this.amount(k) + '/' + n).join(' · ');
  }

  private projects() {
    const s = this.state;
    if (!s || this.menu.hidden) return;
    button('registry').classList.toggle('active', this.registry);
    button('blueprints').classList.toggle('active', !this.registry);
    el('goods').textContent = Object.entries(goods).map(([key, title]) => title + ' ' + this.amount(key)).join('  ·  ');
    const key = this.registry ? 'list-' + s.buildings.length : 'plans';
    if (key !== this.listKey) {
      this.listKey = key;
      this.list.replaceChildren();
      this.list.scrollTop = 0;
      const add = (title: string, hint: string, action: VillageAction) => {
        const node = document.createElement('button');
        node.innerHTML = '<strong></strong><small></small><span></span>';
        node.querySelector('strong')!.textContent = title;
        node.querySelector('span')!.textContent = hint;
        node.onclick = () => { this.open(false); this.send(action); };
        this.list.append(node);
      };
      if (this.registry) {
        for (const b of s.buildings) add(plans[b.kind].title + ' · ' + b.id, '', { action: 'locate', building: b.id });
        if (!s.buildings.length) this.list.textContent = 'Здесь появятся ваши стройки и готовые здания.';
      } else {
        for (const kind of kinds) add(plans[kind].title, plans[kind].hint, { action: 'begin', kind });
      }
    }
    for (const [i, node] of Array.from(this.list.children).entries()) {
      if (this.registry) {
        const b = s.buildings[i];
        node.querySelector('small')!.textContent = b.percent < 100 ? b.percent + '%' : 'Готово';
        node.querySelector('span')!.textContent = b.worker ?? (b.percent < 100 ? 'Стройка приостановлена' : plans[b.kind].hint);
      } else {
        const cost = plans[kinds[i]].cost;
        node.querySelector('small')!.textContent = price(cost);
        node.classList.toggle('poor', !this.enough(cost));
      }
    }
  }

  public update(data: VillageReport) {
    this.root.hidden = false;
    const drafting = !!data.draft;
    if (data.selected === 0 && this.state?.selected !== 0) {
      this.hiring = data.center.level === centerLevels.length - 1;
      this.builderKey = '';
    }
    this.state = data;
    el('stage').classList.toggle('building', drafting);
    el('stage').classList.toggle('placing', drafting);
    el('village-tools').hidden = drafting;
    el('idle-count').textContent = String(data.idle);
    button('idle-unit').setAttribute('aria-label', 'Выбрать свободного жителя. Свободны ' + data.idle);
    button('idle-unit').disabled = !data.idle;
    const speed = button('game-speed');
    el('speed-value').textContent = data.speed + '×';
    speed.classList.toggle('accelerated', data.speed > 1);
    speed.title = 'Скорость игры ' + data.speed + '×. Нажмите, чтобы изменить';
    speed.setAttribute('aria-label', speed.title);
    const ai = data.autopilot;
    const toggle = button('autopilot');
    const regular = ai.enabled && !ai.growth;
    toggle.setAttribute('aria-pressed', String(regular));
    toggle.title = regular ? 'Отключить автопилот и сохранить поручения' : 'Автопилот · развитие до восьми жителей';
    const growth = button('growth');
    growth.setAttribute('aria-pressed', String(!!ai.growth));
    growth.title = ai.growth ? 'Отключить рост и сохранить поручения' :
      'Автопилот по спросу на работников · строительство, приглашения и торговля';
    el('growth-status').hidden = !ai.growth;
    if (ai.growth) {
      el('growth-busy').textContent = String(data.population - data.idle);
      el('growth-jobs').textContent = String(ai.growth.jobs);
      el('growth-food').textContent = String(ai.growth.production);
      el('growth-reason').textContent = ai.growth.reason;
    }
    el('ai-status').hidden = !ai.enabled;
    el('ai-count').textContent = ai.completed + '/' + kinds.length;
    el('ai-goal').textContent = ai.goal;
    const progress = el('ai-progress') as HTMLProgressElement;
    progress.max = kinds.length;
    progress.value = ai.completed;
    this.refresh();
  }

  public refresh() {
    const s = this.state;
    if (!s) return;
    const { level, percent, worker } = s.center;
    const current = centerLevels[level], next = centerLevels.at(level + 1);
    const upgrading = percent !== undefined;
    const center = button('center-open');
    center.setAttribute('aria-expanded', String(s.selected === 0));
    el('center-name').textContent = current.title;
    el('center-level').textContent = (level + 1) + '/' + centerLevels.length;
    el('center-next').textContent = s.selected === 0 ? 'Свернуть' : !next ? 'Жители' : upgrading ?
      (worker ? next.title : 'Пауза') + ' · ' + percent + '%' : 'Улучшить';
    center.classList.toggle('ready', !!next && !upgrading && this.enough(next.cost));
    center.title = s.selected === 0 ? 'Закрыть карточку' : next ?
      current.title + ' → ' + next.title + ' · ' + (upgrading ? 'Материалы оплачены' : price(next.cost)) : 'Открыть ратушу';
    const house = s.buildings.find(b => b.kind === 'house');
    const food = stock.get('food');
    const goal = el('objective');
    goal.classList.toggle('shortage', s.hungry);
    goal.hidden = s.autopilot.enabled && s.population <= 5;
    if (s.population > 5) {
      goal.textContent = (s.hungry ? 'Голод · работа −25% · ' : '') + 'Питание через ' + s.mealIn + ' с · ' + s.population + ' еды';
    } else if (s.capacity > 5) {
      goal.textContent = 'Пригласите жителя в центре · еда ' + Math.min(food, inviteCost) + '/' + inviteCost;
    } else if (house) {
      goal.textContent = 'Первый дом · ' + house.percent + '% · ' + (house.worker ?? 'Нужен строитель');
    } else {
      const { wood, stone } = plans.house.cost;
      goal.textContent = this.enough(plans.house.cost) ? 'Пора строить первый дом' :
        'Первый дом · дерево ' + Math.min(wood!, stock.get('wood')) + '/' + wood +
        ' · камень ' + Math.min(stone!, stock.get('stone')) + '/' + stone;
    }
    this.projects();
    const draft = s.draft;
    const b = s.buildings.find(b => b.id === s.selected);
    this.card.hidden = !draft && !b && s.selected !== 0;
    if (this.card.hidden) return;
    const title = el('civic-title'), detail = el('civic-detail'), cost = el('civic-cost');
    const progress = el('construction-progress') as HTMLProgressElement;
    const trade = el('trade-list');
    trade.hidden = this.builder.hidden = this.submit.hidden = this.recruit.hidden = progress.hidden = true;
    this.submit.disabled = false;
    el('turn-site').hidden = !draft;
    const toggle = button('center-toggle');
    toggle.hidden = s.selected !== 0 || !!draft;
    el('center-steps').hidden = toggle.hidden || this.hiring;
    detail.classList.remove('shortage');
    cost.textContent = '';
    const action = (label: string, command: () => VillageAction, disabled = false) => {
      this.submit.hidden = false;
      this.submit.disabled = disabled;
      this.submit.textContent = label;
      this.submit.onclick = () => this.send(command());
    };
    const choose = (key: string) => {
      this.builder.hidden = false;
      const options = JSON.stringify(s.builders);
      if (this.builder.dataset.options === options && this.builderKey === key) return;
      const old = this.builder.value;
      this.builder.replaceChildren();
      for (const u of s.builders)
        this.builder.add(new Option(u.label + (u.free ? '' : ' (занят)'), u.id));
      this.builder.value = this.builderKey === key && s.builders.some(u => u.id === old) ? old :
        (s.builders.find(u => u.free) ?? s.builders[0]).id;
      this.builder.dataset.options = options;
      this.builderKey = key;
    };
    if (draft) {
      const plan = plans[draft.kind];
      title.textContent = plan.title + ' · ' + plan.time + ' с';
      detail.textContent = draft.issue ? issueText[draft.issue] : this.enough(plan.cost) ?
        'Место подходит · укажите строителя' : 'Место подходит · ждём материалы';
      detail.classList.toggle('shortage', !!draft.issue);
      cost.textContent = this.materials(plan.cost);
      choose('draft' + draft.id);
      action('Строить', () => ({ action: 'build', draft: draft.id, revision: draft.revision,
        builder: this.builder.value as UnitId }), !!draft.issue || !this.enough(plan.cost));
    } else if (!b && !this.hiring) {
      title.textContent = current.title + ' · ' + (level + 1) + '/' + centerLevels.length;
      toggle.textContent = 'Жители · ' + s.population + '/' + s.capacity;
      Array.from(el('center-steps').children).forEach((item, index) => {
        item.classList.toggle('done', index < level);
        item.setAttribute('aria-current', index === level ? 'step' : 'false');
      });
      if (!next) {
        detail.textContent = 'Центр полностью улучшен';
        cost.textContent = 'Ратуша принимает грузы и даёт ' + current.places + ' жилых мест';
      } else if (upgrading) {
        progress.hidden = false;
        progress.value = percent;
        detail.textContent = next.title + ' · ' + percent + '% · ' + (worker ?? 'Приостановлено');
        cost.textContent = 'Материалы оплачены · после улучшения +1 место';
        if (worker) action('Приостановить', () => ({ action: 'pauseUpgrade', level }));
        else {
          choose('upgrade' + level);
          action('Продолжить', () => ({ action: 'upgrade', level, resume: true, builder: this.builder.value as UnitId }));
        }
      } else {
        detail.textContent = next.title + ' · ' + next.time + ' с · +1 жилое место';
        cost.textContent = this.materials(next.cost);
        choose('upgrade' + level);
        action('Улучшить', () => ({ action: 'upgrade', level, resume: false, builder: this.builder.value as UnitId }),
          !this.enough(next.cost));
      }
    } else if (!b) {
      title.textContent = current.title + ' · ' + s.population + '/' + s.capacity;
      toggle.textContent = 'Уровни';
      const full = s.population >= s.capacity;
      detail.textContent = full ? (next ? 'Постройте дом или улучшите центр' : 'Все места заняты. Постройте жилой дом.') :
        food < inviteCost ? 'Для приглашения не хватает еды' : 'Выберите профессию нового жителя';
      cost.textContent = 'Мест в центре · ' + current.places + ' · приглашение за ' + inviteCost + ' еды';
      this.recruit.hidden = false;
      action('Пригласить', () => ({ action: 'invite', role: this.recruit.value as Profession, population: s.population }),
        full || food < inviteCost);
    } else {
      const building = b.id;
      title.textContent = plans[b.kind].title + ' · ' + building;
      detail.textContent = plans[b.kind].hint;
      if (b.percent < 100) {
        progress.hidden = false;
        progress.value = b.percent;
        detail.textContent = 'Строительство · ' + b.percent + '% · ' + (b.worker ?? 'Приостановлено');
        if (b.worker) action('Приостановить', () => ({ action: 'pause', building }));
        else {
          choose('building' + b.id);
          action('Продолжить', () => ({ action: 'resume', building, builder: this.builder.value as UnitId }));
        }
      } else if (b.kind === 'market') {
        trade.hidden = false;
        detail.textContent = 'Инструменты ' + s.products.tools + ' · кирпич ' + s.products.bricks +
          ' · золото ' + stock.get('gold');
        if (!trade.childElementCount) for (const t of trades) {
          const btn = document.createElement('button');
          btn.textContent = price(t.input) + ' → ' + price(t.output);
          trade.append(btn);
        }
        trades.forEach((t, deal) => {
          const btn = trade.children[deal] as HTMLButtonElement;
          btn.disabled = !this.enough(t.input);
          btn.onclick = () => this.send({ action: 'trade', building, deal });
        });
      } else if (b.kind === 'lodge' || b.kind === 'quarry' || Object.hasOwn(recipes, b.kind)) {
        const recipe = recipes[b.kind as keyof typeof recipes];
        if (recipe) {
          const key = Object.keys(recipe.output)[0];
          detail.textContent = (price(recipe.input) || 'Поле') + ' → ' + price(recipe.output) +
            ' за ' + recipe.time + ' с · в запасе ' + this.amount(key);
        }
        cost.textContent = !b.enabled ? 'Приостановлено' : !b.farm ? 'Нужна ферма в пределах 30 м' :
          b.worker ? b.worker + (recipe ? ' · ' + b.cycle + ' с' : '') :
          b.waiting ? 'Автопилот · запасов достаточно' :
          recipe && !b.cycle && !this.enough(recipe.input) ? 'Нет сырья' : 'Ожидание работника или источника';
        action(b.enabled ? 'Приостановить' : 'Запустить', () => ({ action: b.enabled ? 'pause' : 'enable', building }));
      }
    }
  }
}
