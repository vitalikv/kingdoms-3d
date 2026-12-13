import * as T from 'three';
import type { Unit } from '../units/Party';
import { roster } from '../units/Roster';

const size = 192;

// Render a changed head and shoulders in the bind pose, independent of the current stride.
// The starting outfits use the WebP portraits from Blender.
export class Portraits {
  private readonly cache = new Map<string, Uint8ClampedArray<ArrayBuffer>>();
  private readonly target = new T.WebGLRenderTarget(size, size, { samples: 4 });
  private readonly camera = new T.OrthographicCamera(-0.26, 0.26, 0.26, -0.26, 0.1, 8);
  private readonly material = new T.ShaderMaterial({
    side: T.DoubleSide,
    vertexColors: true,
    vertexShader: `
      varying vec3 p;
      varying vec3 paint;
      void main() {
        p = (modelViewMatrix * vec4(position, 1.)).xyz;
        paint = color.rgb;
        gl_Position = projectionMatrix * vec4(p, 1.);
      }`,
    fragmentShader: `
      varying vec3 p;
      varying vec3 paint;
      void main() {
        vec3 n = normalize(cross(dFdx(p), dFdy(p)));
        float key = max(0., dot(n, normalize(vec3(-.6,.8,1.))));
        float rim = max(0., dot(n, normalize(vec3(.4,.6,-.6))));
        vec3 light = vec3(.53,.57,.64) + vec3(.84,.77,.68) * key + vec3(.79,.74,.62) * rim;
        gl_FragColor = sRGBTransferOETF(vec4(paint * light, 1.));
      }`,
  });

  public get(renderer: T.WebGLRenderer, unit: Unit): Uint8ClampedArray<ArrayBuffer> | null {
    const { portraitKey, geometry } = unit.outfit;
    if (portraitKey === unit.initialPortrait) return null;
    const cached = this.cache.get(portraitKey);
    if (cached) return cached;

    const bust = new T.Mesh(geometry, this.material);
    bust.rotation.y = T.MathUtils.degToRad(roster[unit.name].facing);
    const y = unit.body === 'F' ? 1.535 : 1.645;
    this.camera.position.set(0, y + 0.065, 6);
    this.camera.lookAt(0, y, 0);
    const target = renderer.getRenderTarget();
    const clear = renderer.getClearColor(new T.Color());
    const alpha = renderer.getClearAlpha();
    const pixels = new Uint8Array(size * size * 4);
    try {
      renderer.setRenderTarget(this.target);
      renderer.setClearColor(0, 0);
      renderer.render(bust, this.camera);
      renderer.setRenderTarget(target);
      renderer.readRenderTargetPixels(this.target, 0, 0, size, size, pixels);
    } finally {
      renderer.setRenderTarget(target);
      renderer.setClearColor(clear, alpha);
    }
    const image = new Uint8ClampedArray(pixels.length);
    const row = size * 4;
    for (let i = 0; i < size; i++) {
      image.set(pixels.subarray(i * row, (i + 1) * row), (size - i - 1) * row);
    }
    if (this.cache.size === 16) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(portraitKey, image);
    return image;
  }
}
