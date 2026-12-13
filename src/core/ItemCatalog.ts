export type Body = 'M' | 'F';
export const bodyZones = ['Torso', 'Neck', 'ArmL', 'ArmR', 'Legs', 'Feet', 'PalmL', 'PalmR'] as const;
type Zone = (typeof bodyZones)[number];

export type Slot =
  | 'head' | 'neck' | 'top' | 'bottom' | 'shoes' | 'belt' | 'back'
  | 'outer' | 'cloak' | 'strap' | 'wrists' | 'gloveL' | 'gloveR' | 'handL' | 'handR';

export interface FittedPart {
  readonly slot: Slot;
  readonly mesh: string;
  readonly covers: readonly Zone[];
  readonly grip?: string;
}

export interface ItemDefinition {
  readonly name: string;
  readonly icon: string;
  // Один экземпляр занимает все слоты своего варианта. Например, пару перчаток снимают вместе.
  readonly variants: Readonly<Partial<Record<Body, readonly FittedPart[]>>>;
}

const shortSleeves = ['Torso', 'Neck'] as const;
const longSleeves = [...shortSleeves, 'ArmL', 'ArmR'] as const;

function garment(
  name: string, slot: Slot, model: string, fit: Body | 'both', covers: readonly Zone[] = [], icon: string = slot
): ItemDefinition {
  const variants: Partial<Record<Body, FittedPart[]>> = {};
  for (const body of ['M', 'F'] as const) {
    if (fit === 'both' || body === fit) variants[body] = [{ slot, mesh: body + '_' + model, covers }];
  }
  return { name, icon, variants };
}

function held(name: string, icon: string, side: 'L' | 'R', model: string): ItemDefinition {
  const part: FittedPart = {
    slot: `hand${side}`,
    mesh: `M_Prop${side}_${model}`,
    grip: `M_Grip${side}_${model}`,
    covers: [`Palm${side}`],
  };
  return { name, icon, variants: { M: [part] } };
}

// Ключ описания вещи не зависит от владельца, профессии и названия меша в Blender.
const definitions = {
  greenTunic: garment('Зелёная туника', 'top', 'Top_Boris', 'both', shortSleeves),
  linenBlouse: garment('Блуза с корсажем', 'top', 'Top_Daria', 'F', shortSleeves),
  greyShirt: garment('Серая рубаха', 'top', 'Top_Prokhor', 'M', shortSleeves),
  forestTunic: garment('Лесная туника', 'top', 'Top_Yaroslav', 'M', longSleeves),
  cuirass: garment('Стальные латы', 'top', 'Top_Ratmir', 'M', longSleeves, 'armor'),

  brownTrousers: garment('Коричневые штаны', 'bottom', 'Bottom_Boris', 'both', ['Legs']),
  blueSkirt: garment('Синяя юбка', 'bottom', 'Bottom_Daria', 'F', ['Legs'], 'skirt'),
  workTrousers: garment('Рабочие штаны', 'bottom', 'Bottom_Prokhor', 'M', ['Legs']),
  forestTrousers: garment('Зелёные штаны', 'bottom', 'Bottom_Yaroslav', 'M', ['Legs']),
  darkTrousers: garment('Тёмные штаны', 'bottom', 'Bottom_Ratmir', 'M', ['Legs']),

  leatherBoots: garment('Кожаные сапоги', 'shoes', 'Shoes_Boris', 'both', ['Feet']),
  ankleBoots: garment('Полусапожки', 'shoes', 'Shoes_Daria', 'F', ['Feet']),
  workBoots: garment('Рабочие сапоги', 'shoes', 'Shoes_Prokhor', 'M', ['Feet']),
  forestBoots: garment('Высокие сапоги', 'shoes', 'Shoes_Yaroslav', 'M', ['Feet']),
  steelBoots: garment('Латные сапоги', 'shoes', 'Shoes_Ratmir', 'M', ['Feet']),

  strawHat: garment('Соломенная шляпа', 'head', 'Hat_Daria', 'F'),
  workHelmet: garment('Рабочий шлем', 'head', 'Hat_Prokhor', 'M', [], 'helmet'),
  greenHood: garment('Зелёный капюшон', 'head', 'Hat_Yaroslav', 'M', [], 'hood'),
  steelHelmet: garment('Стальной шлем', 'head', 'Hat_Ratmir', 'M', [], 'helmet'),
  blueScarf: garment('Синий шарф', 'neck', 'Collar_Boris', 'both'),
  redScarf: garment('Красный шарф', 'neck', 'Collar_Prokhor', 'M'),
  steelCollar: garment('Стальной воротник', 'neck', 'Collar_Ratmir', 'M'),

  leatherBelt: garment('Кожаный пояс', 'belt', 'Belt_Boris', 'both'),
  narrowBelt: garment('Узкий пояс', 'belt', 'Belt_Daria', 'F'),
  workBelt: garment('Рабочий пояс', 'belt', 'Belt_Prokhor', 'M'),
  forestBelt: garment('Походный пояс', 'belt', 'Belt_Yaroslav', 'M'),
  guardBelt: garment('Пояс стражи', 'belt', 'Belt_Ratmir', 'M'),
  shoulderStrap: garment('Плечевой ремень', 'strap', 'Strap_Boris', 'M'),
  forestStrap: garment('Походный ремень', 'strap', 'Strap_Yaroslav', 'M'),
  leatherApron: garment('Кожаный фартук', 'outer', 'Apron_Prokhor', 'M', [], 'apron'),
  blueSurcoat: garment('Синее сюрко', 'outer', 'Surcoat_Ratmir', 'M'),
  greenCloak: garment('Зелёный плащ', 'cloak', 'Cloak_Yaroslav', 'M'),
  quiver: garment('Колчан', 'back', 'Back_Yaroslav', 'M', [], 'quiver'),

  leatherCuffs: garment('Кожаные напульсники', 'wrists', 'Cuffs_Boris', 'M'),
  bracelets: garment('Браслеты', 'wrists', 'Cuffs_Daria', 'F'),
  workCuffs: garment('Рабочие напульсники', 'wrists', 'Cuffs_Prokhor', 'M'),
  leatherGloves: {
    name: 'Кожаные перчатки',
    icon: 'gloves',
    variants: {
      M: [
        { slot: 'gloveL', mesh: 'M_GloveL_Leather', covers: ['PalmL'] },
        { slot: 'gloveR', mesh: 'M_GloveR_Leather', covers: ['PalmR'] },
      ],
    },
  },
  archerGlove: garment('Перчатка лучника', 'gloveL', 'GripL_Yaroslav', 'M', ['PalmL'], 'gloves'),
  axe: held('Топор', 'axe', 'L', 'Boris'),
  pickaxe: held('Кирка', 'pickaxe', 'L', 'Prokhor'),
  bow: held('Лук', 'bow', 'R', 'Yaroslav'),
  shield: held('Щит', 'shield', 'L', 'Ratmir'),
  sword: held('Меч', 'sword', 'R', 'Ratmir'),
} satisfies Record<string, ItemDefinition>;

export type DefinitionId = keyof typeof definitions;
export const itemCatalog: Readonly<Record<DefinitionId, ItemDefinition>> = definitions;
