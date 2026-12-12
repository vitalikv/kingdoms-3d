import {generateEnvironment} from './environment.js';

self.onmessage = ({data}) => {
  const environment=generateEnvironment(data);
  const buffers=[environment.field.buffer,environment.values.buffer,environment.free.buffer];
  for(const tile of environment.patches)
    buffers.push(tile.pine.buffer,tile.birch.buffer,tile.rock.buffer);
  self.postMessage(environment,buffers);
};
