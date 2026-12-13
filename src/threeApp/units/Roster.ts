// Offsets are relative to the starting camera. Facing is the angle in
// degrees baked into each model's standing pose in Blender.
export const roster = {
  Woodcutter: { resident: 'Boris', facing: 15, side: -1.43, forward: 0 },
  Farmer: { resident: 'Daria', facing: -9, side: 0, forward: 0.28 },
  Miner: { resident: 'Prokhor', facing: -10, side: 1.43, forward: 0 },
  Archer: { resident: 'Yaroslav', facing: 15, side: -3.08, forward: -0.23 },
  Swordsman: { resident: 'Ratmir', facing: -12, side: 3.08, forward: -0.23 },
} as const;

export type UnitName = keyof typeof roster;
export const unitNames = Object.keys(roster) as UnitName[];

export const partyRadius = Math.max(...Object.values(roster).map((u) => Math.hypot(u.side, u.forward)));
