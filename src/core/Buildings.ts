import type { ResourceKind } from './ResourceManager.ts';

export const goods = { boards: 'Доски', bricks: 'Кирпич', tools: 'Инструменты' };
export type Goods = Record<keyof typeof goods, number>;
export type Cost = Partial<Record<ResourceKind | keyof Goods, number>>;
export const builders = ['woodcutter', 'miner', 'farmer'] as const;
export type Profession = (typeof builders)[number];

export const recipes = {
  sawmill: { input: { wood: 3 }, output: { boards: 2 }, time: 12 },
  kiln: { input: { clay: 3, wood: 1 }, output: { bricks: 3 }, time: 14 },
  smithy: { input: { ironOre: 2, boards: 1 }, output: { tools: 1 }, time: 16 },
  field: { input: {}, output: { food: 6 }, time: 24 },
} satisfies Record<string, { input: Cost; output: Cost; time: number }>;

export const trades = [
  { input: { tools: 1 }, output: { gold: 4 } },
  { input: { bricks: 3 }, output: { gold: 2 } },
  { input: { gold: 2 }, output: { food: 10 } },
  { input: { gold: 3 }, output: { wood: 12 } },
  { input: { gold: 3 }, output: { stone: 8 } },
] satisfies { input: Cost; output: Cost }[];

interface Plan {
  title: string;
  hint: string;
  width: number;
  depth: number;
  cost: Cost;
  time: number;
  places: number;
}

// Размеры основания в метрах. Для моста длина уточняется по берегам.
function plan(title: string, hint: string, cost: Cost, time: number, places = 0, width = 5, depth = 4): Plan {
  return { title, hint, cost, time, places, width, depth };
}

export const plans = {
  house: plan('Жилой дом', 'Три новых жилых места', { wood: 20, stone: 5 }, 18, 3),
  warehouse: plan('Склад', 'Принимает добычу, если путь сюда короче', { wood: 30, stone: 10 }, 20),
  lodge: plan('Дом лесоруба', 'Назначает лесоруба к деревьям в радиусе 40 м', { wood: 15, stone: 5 }, 15),
  quarry: plan('Каменоломня', 'Назначает рудокопа к валунам в радиусе 40 м', { wood: 18, stone: 8 }, 16),
  farm: plan('Ферма', 'Распределяет фермерок по полям в радиусе 30 м', { wood: 20, stone: 6 }, 18),
  field: plan('Поле', 'Даёт 6 еды каждые 24 с при работе фермерки с ближайшей фермы', { wood: 10 }, 7),
  road: plan('Дорога', 'На дороге жители идут на 60% быстрее', { stone: 2 }, 4, 0, 2, 8),
  bridge: plan('Деревянный мост', 'Выберите воду и поверните мост поперёк реки', { wood: 50, stone: 10 }, 24, 0, 3, 10),
  sawmill: plan('Лесопилка', 'Распускает древесину на доски', { wood: 22, stone: 8 }, 16),
  kiln: plan('Кирпичная печь', 'Обжигает глину на дровах', { wood: 15, stone: 12 }, 18),
  smithy: plan('Кузница', 'Изготовляет инструменты из руды и досок', { boards: 6, bricks: 6 }, 22),
  market: plan('Рынок', 'Продаёт изделия за золото и закупает припасы', { boards: 8, bricks: 6 }, 20),
};
export type BuildingKind = keyof typeof plans;
export const kinds = Object.keys(plans) as BuildingKind[];

// Один участок и вход на всех стадиях. Цена относится к переходу на этот уровень.
function center(model: string, title: string, places: number, cost: Cost, time: number) {
  return { model, title, places, cost, time };
}

export const centerLevels = [
  center('camp', 'Лагерь', 5, {}, 0),
  center('winterLodge', 'Зимовье', 6, { wood: 12 }, 8),
  center('elderHouse', 'Дом старосты', 7, { wood: 16, stone: 2 }, 12),
  center('manor', 'Усадьба', 8, { boards: 6, stone: 4 }, 16),
  center('council', 'Дом совета', 9, { boards: 8, bricks: 6 }, 22),
  center('TownHall', 'Ратуша', 10, { boards: 10, bricks: 6, tools: 1 }, 28),
];
export const hallPlan = { width: 8, depth: 6, places: centerLevels[0].places };
export const inviteCost = 10;
export const mealInterval = 120;
