import type { MapSettings } from '@/core/MapSettings';
import { generateEnvironment } from '../terrain/Environment';
import { PROP_KINDS } from '../terrain/TerrainTypes';

self.onmessage = ({ data }: MessageEvent<{ settings: MapSettings; benchmark: boolean }>) => {
  const environment = generateEnvironment(data.settings, data.benchmark ? 'benchmark' : 'player');
  const buffers: Transferable[] = [environment.field.buffer, environment.values.buffer, environment.free.buffer];
  for (const tile of environment.patches) {
    for (const kind of PROP_KINDS) buffers.push(tile[kind].buffer, tile.remaining[kind].buffer);
  }
  self.postMessage(environment, buffers);
};
