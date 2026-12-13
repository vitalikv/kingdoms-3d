import { ResourceManager, resourceKinds, type ResourceKind } from '@/core/ResourceManager';
import { sourceResource } from '@/threeApp/terrain/Resources';
import type { PropKind, SourceInfo } from '@/threeApp/terrain/TerrainTypes';
import icons from './resources.svg?raw';
import './resources.css';

export const info = {
  food: ['Еда', 'Общий запас продовольствия для жителей поселения.'],
  wood: ['Древесина', 'Материал для домов, мостов и других построек.'],
  stone: ['Камень', 'Материал для фундаментов, дорог и стен.'],
  clay: ['Глина', 'Сырьё для изготовления кирпича.'],
  ironOre: ['Железная руда', 'Из неё выплавляют железо для инструментов.'],
  gold: ['Золото', 'Запас для торговли и развития поселения.'],
  population: ['Население', 'Число жителей и общее количество жилых мест.'],
} satisfies Record<ResourceKind | 'population', [string, string]>;

const numbers = new Intl.NumberFormat('ru-RU');
const compact = new Intl.NumberFormat('ru-RU', { notation: 'compact', maximumFractionDigits: 0 });

const sourceNames: Record<PropKind, string> = {
  pine: 'Сосна',
  birch: 'Берёза',
  rock: 'Валун',
  berry: 'Ягодный куст',
  clay: 'Залежи глины',
  ironOre: 'Железная жила',
  gold: 'Золотая жила',
};

export function showSource(card: HTMLElement, source: SourceInfo | null, hallPlaces?: number): void {
  card.hidden = !source && hallPlaces === undefined;
  const bar = card.querySelector('progress')!;
  bar.hidden = !source;
  if (hallPlaces !== undefined) {
    card.querySelector('use')!.setAttribute('href', '#res-hall');
    card.querySelector('#source-name')!.textContent = 'Ратуша';
    card.querySelector('#source-type')!.textContent = 'Принимает груз';
    card.querySelector('#source-left')!.textContent = `Жилых мест · ${hallPlaces}`;
    return;
  }
  if (!source) return;
  const { kind, remaining, capacity } = source;
  const resource = sourceResource[kind];
  card.querySelector('use')!.setAttribute('href', '#res-' + resource);
  card.querySelector('#source-name')!.textContent =
    !remaining && resource === 'wood' ? 'Пень' : sourceNames[kind];
  card.querySelector('#source-type')!.textContent = info[resource][0];
  card.querySelector('#source-left')!.textContent = remaining
    ? `Осталось ${numbers.format(remaining)} из ${numbers.format(capacity)}` : 'Запас исчерпан';
  bar.max = capacity;
  bar.value = remaining;
}

export function bindResourceBar(bar: HTMLElement): (population: number, capacity: number) => void {
  const manager = ResourceManager.inst();
  const resources = bar.querySelector<HTMLElement>('#resources')!;
  const counters = new Map<ResourceKind, (amount: number) => void>();
  bar.insertAdjacentHTML('afterbegin', icons);

  let active: HTMLElement | null = null;
  function show(item: HTMLElement | null) {
    active?.classList.remove('show-tip');
    active = item;
    active?.classList.add('show-tip');
  }

  function counter(item: HTMLElement, kind: keyof typeof info) {
    const [label, description] = info[kind];
    item.className = 'counter';
    item.innerHTML = `
      <button type="button" aria-describedby="tip-${kind}">
        <svg aria-hidden="true"><use href="#res-${kind}"/></svg>
        <span></span>
      </button>
      <div class="resource-tip" role="tooltip" id="tip-${kind}">
        <strong aria-hidden="true">${label}<span></span></strong>
        ${description}
      </div>`;
    const button = item.querySelector('button')!;
    const value = button.querySelector('span')!;
    const total = item.querySelector('strong span')!;
    item.addEventListener('pointerenter', (event) => {
      if (event.pointerType === 'mouse') show(item);
    });
    item.addEventListener('pointerleave', (event) => {
      if (event.pointerType === 'mouse' && active === item) show(null);
    });
    button.onfocus = () => {
      if (button.matches(':focus-visible')) show(item);
    };
    button.onblur = () => {
      if (active === item) show(null);
    };
    button.onclick = (event) => {
      const mouse = event instanceof PointerEvent && event.pointerType === 'mouse';
      show(!mouse && active === item ? null : item);
    };
    return (amount: number, capacity?: number) => {
      const exact = capacity === undefined ? numbers.format(amount) : `${amount} / ${capacity}`;
      const shorten = amount >= 10000 && capacity === undefined;
      value.classList.toggle('compact', shorten);
      value.textContent = shorten ? compact.format(amount).replace(/\s/g, ' ') : exact;
      total.textContent = exact;
      button.setAttribute('aria-label', label + ' ' + exact);
    };
  }

  for (const kind of resourceKinds) {
    const item = document.createElement('div');
    resources.append(item);
    const update = counter(item, kind);
    counters.set(kind, update);
    update(manager.get(kind));
  }
  manager.onChange = (kind, amount) => counters.get(kind)!(amount);

  document.addEventListener('pointerdown', (event) => {
    if (active && !active.contains(event.target as Node)) show(null);
  });
  document.addEventListener('keydown', (event) => {
    if (active && event.key === 'Escape') {
      event.stopPropagation();
      show(null);
    }
  });
  return counter(bar.querySelector<HTMLElement>('#population')!, 'population');
}
