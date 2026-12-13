import * as T from 'three';
import type { Body } from '../../core/ItemCatalog.ts';

export type WorkAction = 'pick' | 'chop' | 'mine';

// Направления рукояток в системе координат левой кисти игровой библиотеки.
const handle = {
  chop: new T.Vector3(.36, .86, .36).normalize(),
  mine: new T.Vector3(.59, -.12, -.80).normalize(),
};

/** У обеих баз одна иерархия. Переносим хват вместе с инструментом в локальную
 * систему кисти, для удара киркой берёмся дальше от её головки. */
export function fitTool(part: T.SkinnedMesh, body: Body, skin: T.Skeleton, action: 'mine' | 'chop') {
  const index = part.skeleton.bones.findIndex(b => b.name.endsWith('_Hand_L'));
  const matrix = skin.boneInverses[index].clone().invert();
  if (body === 'F') matrix.scale(new T.Vector3(.9, .9, .9));
  if (action === 'mine' && part.userData.slot === 'PropL')
    matrix.multiply(new T.Matrix4().makeTranslation(handle.mine.clone().multiplyScalar(.43)));
  return matrix.multiply(part.skeleton.boneInverses[index]);
}

const toChest = new T.Quaternion(0, 1, 0, 0);
const down = new T.Vector3(0, -1, 0);
const flip = new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), Math.PI);
const limb = (angle: number, x: number) => new T.Quaternion().setFromUnitVectors(
  down, new T.Vector3(x, -Math.cos(angle), Math.sin(angle)).normalize()
).multiply(flip);

/** Один цикл на единицу груза. Плечи, локти и кисти поворачиваются относительно
 * родительских костей. Ноги остаются в опорной позе в течение всего цикла. */
export function workClip(body: Body, skeleton: T.Skeleton, action: WorkAction): T.AnimationClip {
  const prefix = body === 'M' ? 'Male_' : 'Female_';
  const tracks = new Map<string, number[]>();
  const times: number[] = [];
  const save = (name: string, q: T.Quaternion) => {
    if (!tracks.has(name)) tracks.set(name, []);
    tracks.get(name)!.push(q.x, q.y, q.z, q.w);
  };
  const pick = action === 'pick', chop = action === 'chop';
  for (let frame = 0; frame <= 32; frame++) {
    const t = frame / 32;
    times.push(t);
    // Медленный замах, быстрый удар и короткая остановка у поверхности.
    const lift = t < .58 ? T.MathUtils.smoothstep(t, .05, .58) : 1 - T.MathUtils.smoothstep(t, .58, .92);
    const reach = Math.cos(2 * Math.PI * t);
    const lean = pick ? .47 + .09 * reach : (chop ? .28 : .68) * (1 - lift) + .05;
    const turn = pick ? -.14 * reach : chop ? .5 * lift - .06 : .33 * lift - .31;
    const spine = new T.Quaternion().setFromEuler(new T.Euler(-lean, turn, 0, 'YXZ'));
    save('Spine', spine);
    save('Head', new T.Quaternion().setFromEuler(new T.Euler(lean * .45 - .12, -turn * .7, 0)));
    for (const side of ['L', 'R']) {
      const left = side === 'L', sign = left ? 1 : -1;
      const stretch = .5 + .5 * reach * sign;
      const shoulder = pick ? .6 + .77 * stretch : left ? 1.04 + .54 * lift : .38 - .3 * lift;
      const elbow = pick ? 2.15 - .61 * stretch : left ? 1.39 + 1.25 * lift : 1.17 + .32 * lift;
      const upper = limb(shoulder, sign * (left && chop ? .08 + .56 * lift : .18));
      const fore = limb(elbow, -sign * (pick ? .34 : .25));
      const parent = skeleton.getBoneByName(prefix + 'Clavicle_' + side)!;
      save('UpperArm_' + side, parent.quaternion.clone().invert().multiply(toChest).multiply(upper));
      save('Forearm_' + side, upper.clone().invert().multiply(fore));
      const hand = new T.Quaternion();
      if (left && !pick) {
        const direction = new T.Vector3(chop ? .95 * lift - .05 : -.05, .16 + .91 * lift, 1 - .86 * lift);
        direction.normalize().applyQuaternion(fore.clone().invert());
        hand.setFromUnitVectors(handle[action], direction);
      }
      save('Hand_' + side, hand);
    }
  }
  const channels = [...tracks].map(([name, values]) =>
    new T.QuaternionKeyframeTrack(prefix + name + '.quaternion', times, values));
  return new T.AnimationClip(action, 1, channels);
}
