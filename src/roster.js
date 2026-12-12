// Offsets are relative to the starting camera. Facing is the angle in
// degrees baked into each model's standing pose in Blender.
export const roster={
  Woodcutter:{label:'Лесоруб', facing:15, side:-1.43, forward:0},
  Farmer:{label:'Фермерка', facing:-9, side:0, forward:.28},
  Miner:{label:'Рудокоп', facing:-10, side:1.43, forward:0},
  Archer:{label:'Лучник', facing:15, side:-3.08, forward:-.23},
  Swordsman:{label:'Мечник', facing:-12, side:3.08, forward:-.23}
};

export const partyRadius=Math.max(...Object.values(roster).map(u=>Math.hypot(u.side,u.forward)));
