import { professions, type UnitInfo } from '@/core/Residents';
import Boris from '@/assets/portraits/Woodcutter.webp?inline';
import Daria from '@/assets/portraits/Farmer.webp?inline';
import Prokhor from '@/assets/portraits/Miner.webp?inline';
import Yaroslav from '@/assets/portraits/Archer.webp?inline';
import Ratmir from '@/assets/portraits/Swordsman.webp?inline';
import './unit.css';

const portraits = { Boris, Daria, Prokhor, Yaroslav, Ratmir } satisfies Record<UnitInfo['portrait'], string>;
const years = new Intl.NumberFormat('ru-RU', { style: 'unit', unit: 'year', unitDisplay: 'long' });

export function showUnit(card: HTMLElement, unit: UnitInfo | null, order: string): void {
  card.hidden = !unit;
  if (!unit) return;
  card.querySelector('#order')!.textContent = order;
  if (card.dataset.unit === unit.id && card.dataset.version === String(unit.version)) return;

  card.dataset.unit = unit.id;
  card.dataset.version = String(unit.version);
  const { stats } = unit;
  card.querySelector('img')!.src = portraits[unit.portrait];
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
