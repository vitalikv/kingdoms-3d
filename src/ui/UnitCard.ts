import { maxHealth, profiles, roster, type UnitName } from '@/threeApp/units/Roster';
import Woodcutter from '@/assets/portraits/Woodcutter.webp?inline';
import Farmer from '@/assets/portraits/Farmer.webp?inline';
import Miner from '@/assets/portraits/Miner.webp?inline';
import Archer from '@/assets/portraits/Archer.webp?inline';
import Swordsman from '@/assets/portraits/Swordsman.webp?inline';
import './unit.css';

const portraits = { Woodcutter, Farmer, Miner, Archer, Swordsman } satisfies Record<UnitName, string>;
const years = new Intl.NumberFormat('ru-RU', { style: 'unit', unit: 'year', unitDisplay: 'long' });

export function showUnit(card: HTMLElement, unit: UnitName | null, order: string): void {
  card.hidden = !unit;
  if (!unit) return;
  card.querySelector('#order')!.textContent = order;
  if (card.dataset.unit === unit) return;

  card.dataset.unit = unit;
  const profile = profiles[unit];
  card.querySelector('img')!.src = portraits[unit];
  card.querySelector('#unit-name')!.textContent = profile.givenName;
  card.querySelector('#unit-role')!.textContent = `${roster[unit].label} · ${years.format(profile.age)}`;
  const bar = card.querySelector('progress')!;
  bar.max = maxHealth;
  bar.value = profile.health;
  card.querySelector('#unit-hp')!.textContent = `${profile.health} / ${maxHealth}`;
  for (const stat of ['strength', 'agility', 'endurance', 'intelligence'] as const) {
    card.querySelector('#unit-' + stat)!.textContent = String(profile[stat]);
  }
}
