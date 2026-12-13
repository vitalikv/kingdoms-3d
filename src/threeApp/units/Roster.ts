// Offsets are relative to the starting camera. Facing is the angle in
// degrees baked into each model's standing pose in Blender.
export const roster = {
  Woodcutter: { label: 'Лесоруб', facing: 15, side: -1.43, forward: 0 },
  Farmer: { label: 'Фермерка', facing: -9, side: 0, forward: 0.28 },
  Miner: { label: 'Рудокоп', facing: -10, side: 1.43, forward: 0 },
  Archer: { label: 'Лучник', facing: 15, side: -3.08, forward: -0.23 },
  Swordsman: { label: 'Мечник', facing: -12, side: 3.08, forward: -0.23 },
};

export type UnitName = keyof typeof roster;
export const unitNames = Object.keys(roster) as UnitName[];

export const partyRadius = Math.max(...Object.values(roster).map((u) => Math.hypot(u.side, u.forward)));

interface UnitProfile {
  givenName: string;
  age: number;
  health: number;
  strength: number;
  agility: number;
  endurance: number;
  intelligence: number;
}

// В стартовом отряде у каждого персонажа своя модель и постоянные характеристики.
export const maxHealth = 100;
export const profiles: Record<UnitName, UnitProfile> = {
  Woodcutter: { givenName: 'Борис', age: 34, health: maxHealth, strength: 9, agility: 6, endurance: 8, intelligence: 5 },
  Farmer: { givenName: 'Дарья', age: 26, health: maxHealth, strength: 5, agility: 8, endurance: 7, intelligence: 8 },
  Miner: { givenName: 'Прохор', age: 52, health: maxHealth, strength: 8, agility: 5, endurance: 9, intelligence: 7 },
  Archer: { givenName: 'Ярослав', age: 23, health: maxHealth, strength: 6, agility: 10, endurance: 7, intelligence: 7 },
  Swordsman: { givenName: 'Ратмир', age: 38, health: maxHealth, strength: 9, agility: 7, endurance: 9, intelligence: 6 },
};
