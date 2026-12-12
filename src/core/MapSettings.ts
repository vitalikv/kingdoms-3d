export const TYPES = ['Речная долина', 'Озёрный край', 'Нагорье'];
export const SIZES = [512, 1024, 2048];

export interface MapSettings {
  type: number;
  size: number;
  seed: number;
}
