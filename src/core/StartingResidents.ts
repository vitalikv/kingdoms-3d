import type { ResidentSeed } from './Residents.ts';

const neutral = [1, 1, 1] as const;
const health = { health: 100, maxHealth: 100 };

export const startingResidents = {
  Boris: {
    givenName: 'Борис', age: 34, profession: 'woodcutter',
    stats: { ...health, strength: 9, agility: 6, endurance: 8, intelligence: 5 },
    appearance: {
      body: 'M', face: 'Boris', hair: 'Boris', beard: 'Boris', skinTone: neutral, hairTone: neutral,
    },
    outfit: [
      'greenTunic', 'brownTrousers', 'leatherBoots', 'shoulderStrap', 'leatherBelt',
      'blueScarf', 'leatherCuffs', 'leatherGloves', 'axe',
    ],
  },
  Daria: {
    givenName: 'Дарья', age: 26, profession: 'farmer',
    stats: { ...health, strength: 5, agility: 8, endurance: 7, intelligence: 8 },
    appearance: {
      body: 'F', face: 'Daria', hair: 'Daria', beard: null, skinTone: neutral, hairTone: neutral,
    },
    outfit: ['strawHat', 'linenBlouse', 'blueSkirt', 'ankleBoots', 'narrowBelt', 'bracelets'],
  },
  Prokhor: {
    givenName: 'Прохор', age: 52, profession: 'miner',
    stats: { ...health, strength: 8, agility: 5, endurance: 9, intelligence: 7 },
    appearance: {
      body: 'M', face: 'Prokhor', hair: 'Prokhor', beard: 'Prokhor',
      skinTone: [0.806, 0.77, 0.75], hairTone: neutral,
    },
    outfit: [
      'workHelmet', 'greyShirt', 'workTrousers', 'workBoots', 'leatherApron',
      'workBelt', 'redScarf', 'workCuffs', 'leatherGloves', 'pickaxe',
    ],
  },
  Yaroslav: {
    givenName: 'Ярослав', age: 23, profession: 'archer',
    stats: { ...health, strength: 6, agility: 10, endurance: 7, intelligence: 7 },
    appearance: {
      body: 'M', face: 'Yaroslav', hair: 'Yaroslav', beard: null,
      skinTone: [1.17, 1.21, 1.24], hairTone: neutral,
    },
    outfit: [
      'greenHood', 'forestTunic', 'forestTrousers', 'forestBoots', 'forestStrap',
      'forestBelt', 'greenCloak', 'quiver', 'archerGlove', 'bow',
    ],
  },
  Ratmir: {
    givenName: 'Ратмир', age: 38, profession: 'swordsman',
    stats: { ...health, strength: 9, agility: 7, endurance: 9, intelligence: 6 },
    appearance: {
      body: 'M', face: 'Ratmir', hair: 'Ratmir', beard: 'Ratmir',
      skinTone: [0.921, 0.89, 0.86], hairTone: neutral,
    },
    outfit: [
      'steelHelmet', 'cuirass', 'darkTrousers', 'steelBoots', 'blueSurcoat',
      'guardBelt', 'steelCollar', 'shield', 'sword',
    ],
  },
} as const satisfies Record<string, ResidentSeed>;
