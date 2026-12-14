import { professions, type UnitInfo } from '@/core/Residents';
import type { WorkerToMainMsg } from '@/threeApp/worker/WorkerTypes';
import type { ResourceKind } from '@/core/ResourceManager';
import { info } from './ResourceBar';
import Boris from '@/assets/portraits/Woodcutter.webp?inline';
import Daria from '@/assets/portraits/Farmer.webp?inline';
import Prokhor from '@/assets/portraits/Miner.webp?inline';
import Yaroslav from '@/assets/portraits/Archer.webp?inline';
import Ratmir from '@/assets/portraits/Swordsman.webp?inline';
import './unit.css';

const portraits = { Boris, Daria, Prokhor, Yaroslav, Ratmir } satisfies Record<UnitInfo['portrait'], string>;
const years = new Intl.NumberFormat('ru-RU', { style: 'unit', unit: 'year', unitDisplay: 'long' });

const verbs: Record<ResourceKind, string> = {
  food: 'Собирает ягоды', wood: 'Рубит дерево', stone: 'Добывает камень',
  clay: 'Добывает глину', ironOre: 'Добывает руду', gold: 'Добывает золото',
};
const destinations: Record<ResourceKind, string> = {
  food: 'за ягодами', wood: 'за древесиной', stone: 'за камнем',
  clay: 'за глиной', ironOre: 'за рудой', gold: 'за золотом',
};

type Order = Extract<WorkerToMainMsg, { type: 'order' }>;

function activity({ work, state }: Order, hint: string): string {
  if (!work || state === 'blocked' || state === 'empty') return hint;
  switch (work.stage) {
    case 'approach': return 'Идёт ' + destinations[work.resource!];
    case 'working': return verbs[work.resource!] + (work.specialist ? ' · +50%' : '');
    case 'delivery': return 'Несёт груз на разгрузку';
    case 'unreachable': return work.amount ? 'Нет пути к центру поселения' : 'Нет пути к источнику';
    case 'finished': return 'Поблизости больше нет ресурсов этого вида';
    default: return work.amount && state === 'idle' ? 'Укажите центр поселения для разгрузки' : hint;
  }
}

export function showUnit(card: HTMLElement, message: Order, hint: string): void {
  const { unit, portrait, work } = message;
  card.hidden = !unit;
  if (!unit) return;
  card.querySelector('#activity')!.textContent = message.task ?? activity(message, hint);
  const cargo = card.querySelector<HTMLElement>('#cargo')!;
  cargo.hidden = !work?.resource;
  if (work?.resource) {
    cargo.querySelector('use')!.setAttribute('href', '#res-' + work.resource);
    cargo.querySelector('b')!.textContent = `${work.amount} / ${work.capacity}`;
    cargo.title = `Груз · ${info[work.resource][0]} · ${work.amount} из ${work.capacity}`;
    cargo.setAttribute('aria-label', cargo.title);
  }
  if (portrait !== undefined) {
    const image = card.querySelector('img')!;
    const preview = card.querySelector('canvas')!;
    image.hidden = !!portrait;
    preview.hidden = !portrait;
    if (portrait) preview.getContext('2d')!.putImageData(new ImageData(portrait, preview.width), 0, 0);
    else image.src = portraits[unit.portrait];
  }
  if (card.dataset.unit === unit.id && card.dataset.version === String(unit.version)) return;

  card.dataset.unit = unit.id;
  card.dataset.version = String(unit.version);
  const { stats } = unit;
  card.querySelector('#unit-name')!.textContent = unit.givenName;
  card.querySelector('#unit-role')!.textContent = `${professions[unit.profession]} · ${years.format(unit.age)}`;
  const bar = card.querySelector('progress')!;
  bar.max = stats.maxHealth;
  bar.value = stats.health;
  card.querySelector('#unit-hp')!.textContent = `${stats.health} / ${stats.maxHealth}`;
  for (const stat of ['strength', 'agility', 'endurance', 'intelligence'] as const) {
    card.querySelector('#unit-' + stat)!.textContent = String(stats[stat]);
  }
}
