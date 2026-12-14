import * as T from 'three';
import { plans } from '../../core/Buildings';
import { deckHeight, transport, type Site } from '../terrain/Construction';
import { hallPoint } from '../terrain/TownHall';
import type { HeightSampler } from '../terrain/TerrainTypes';
import type { Village } from '../units/Village';
import { hallMaterial, type SharedUniforms } from './Materials';

type Mesh = T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
type Model = Site['kind'] | 'foundation' | 'frame';

export class VillageView {
  private readonly models = new Map<number, Mesh>();
  public readonly root = new T.Group();
  private readonly library: T.Object3D;
  private readonly uniforms: SharedUniforms;
  private readonly atlas: T.Texture;
  private readonly at: HeightSampler;
  public ghost?: Mesh;
  private draft?: Site;

  constructor(library: T.Object3D, uniforms: SharedUniforms, atlas: T.Texture, at: HeightSampler) {
    this.library = library;
    this.uniforms = uniforms;
    this.at = at;
    this.atlas = atlas;
  }

  private create(site: Site, model: Model, preview = false) {
    const source = this.library.getObjectByName(model) as T.Mesh;
    const mesh = new T.Mesh(source.geometry as T.BufferGeometry, hallMaterial(this.uniforms, this.atlas));
    mesh.name = model;
    mesh.position.set(site.x, site.y, site.z);
    mesh.rotation.y = site.yaw;
    if (transport(site)) {
      // Каждая полоса следует своему рельефу. Исходная геометрия библиотеки общая.
      mesh.geometry = mesh.geometry.clone();
      mesh.userData.ownGeometry = true;
      const pos = mesh.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), z = pos.getZ(i) * site.depth / plans[site.kind].depth;
        const p = hallPoint(site, x, z);
        const y = site.kind === 'road' ? this.at(p.x, p.z) : deckHeight(site, p, this.at);
        pos.setXYZ(i, x, pos.getY(i) + y - site.y, z);
      }
      mesh.geometry.computeBoundingBox();
      mesh.geometry.computeBoundingSphere();
    }
    mesh.castShadow = mesh.receiveShadow = !preview;
    if (preview) {
      mesh.renderOrder = 11;
      mesh.material.transparent = mesh.material.forceSinglePass = true;
      mesh.material.side = T.FrontSide;
    }
    this.root.add(mesh);
    return mesh;
  }

  public preview(site?: Site, invalid = false) {
    if (site !== this.draft) {
      if (site && this.ghost && this.draft?.kind === site.kind && !transport(site)) {
        this.ghost.position.set(site.x, site.y, site.z);
        this.ghost.rotation.y = site.yaw;
      } else {
        if (this.ghost) this.remove(this.ghost);
        this.ghost = site ? this.create(site, site.kind, true) : undefined;
      }
      this.draft = site;
    }
    if (this.ghost) this.ghost.material.uniforms.preview.value = invalid ? -1 : 1;
  }

  public update(village: Village, selected?: number) {
    for (const { id, site, progress } of village.buildings) {
      const model = transport(site) || progress === 1 ? site.kind : progress < .35 ? 'foundation' : 'frame';
      let mesh = this.models.get(id);
      if (mesh?.name !== model) {
        if (mesh) this.remove(mesh);
        mesh = this.create(site, model);
        mesh.userData.id = id;
        this.models.set(id, mesh);
      }
      mesh.material.uniforms.selected.value = selected === id;
      mesh.material.uniforms.preview.value = progress < 1 && transport(site) ? 1 : 0;
      mesh.material.transparent = progress < 1 && transport(site);
    }
  }

  public pick(caster: T.Raycaster) {
    return caster.intersectObjects(this.root.children, false).find(hit => hit.object !== this.ghost);
  }

  private remove(mesh: Mesh) {
    mesh.removeFromParent();
    mesh.material.dispose();
    if (mesh.userData.ownGeometry) mesh.geometry.dispose();
  }

  public dispose() {
    this.preview();
    for (const mesh of this.models.values()) this.remove(mesh);
    this.models.clear();
  }
}
