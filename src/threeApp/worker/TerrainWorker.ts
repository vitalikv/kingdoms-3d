import type { MapSettings } from '@/core/MapSettings';
import { generateEnvironment } from '../terrain/Environment';

self.onmessage = ({ data }: MessageEvent<MapSettings>) => {
  const environment = generateEnvironment(data);
  const buffers: Transferable[] = [environment.field.buffer, environment.values.buffer, environment.free.buffer];
  for (const tile of environment.patches) {
    buffers.push(tile.pine.buffer, tile.birch.buffer, tile.rock.buffer);
  }
  self.postMessage(environment, buffers);
};
