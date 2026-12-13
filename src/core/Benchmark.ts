// Режим испытаний не является свойством карты и не меняет её seed.
export const populations = [5, 100, 500, 1000] as const;
export const distances = [7.5, 36, 120, 240, 420] as const;

export interface SettlementSettings {
  population: typeof populations[number];
  placement: 'compact' | 'spread';
  variety: 'repeat' | 'mixed' | 'unique';
  detail: 'auto' | 'original' | 'lod1' | 'lod2';
}

export interface Trial {
  distance: number;
  walking: 'one' | 0 | 25 | 50 | 100;
  omit: 'none' | 'units' | 'poses' | 'cast' | 'shadows' | 'reflection' | 'minimap';
  continuous: boolean;
}

export interface Recording {
  warmup: number;
  duration: number;
}

export const standardTrial: Trial = { distance: 120, walking: 0, omit: 'none', continuous: true };

export function readSettlement(search: string): SettlementSettings | undefined {
  const params = new URLSearchParams(search);
  const population = populations.find(n => String(n) === params.get('bench'));
  if (!population) return;
  const variety = params.get('variety');
  const detail = params.get('detail');
  return {
    population,
    detail: detail === 'original' || detail === 'lod1' || detail === 'lod2' ? detail : 'auto',
    variety: variety === 'unique' || variety === 'repeat' ? variety : 'mixed',
    placement: params.get('placement') === 'spread' ? 'spread' : 'compact',
  };
}
