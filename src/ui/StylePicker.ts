import { beardStyles, hairStyles, type Style } from '@/core/Appearance';
import type { UnitInfo } from '@/core/Residents';
import type { MainToWorkerMsg } from '@/threeApp/worker/WorkerTypes';

const labels = {
  Boris: ['Рыжие', 'Рыжая', '#975838'],
  Daria: ['Коса', '', '#b27145'],
  Prokhor: ['Седые', 'Седая', '#a69a8a'],
  Yaroslav: ['Каштановые', '', '#764533'],
  Ratmir: ['Тёмные', 'Тёмная', '#3e2e29'],
};

function options(unit: UnitInfo, field: keyof Style) {
  const box = document.getElementById(field + '-options')!;
  const variants = field === 'hair' ? hairStyles[unit.body] : beardStyles;
  box.closest('fieldset')!.hidden = field === 'beard' && unit.body === 'F';
  box.innerHTML = [...variants, null].map((value) => {
    const name = value ? labels[value][field === 'hair' ? 0 : 1] : field === 'hair' ? 'Без волос' : 'Без бороды';
    const color = value ? labels[value][2] : 'transparent';
    return `<label>
      <input type="radio" name="${field}" value="${value ?? ''}" ${value === unit.style[field] ? 'checked' : ''}>
      <span style="--swatch:${color}">${name}</span>
    </label>`;
  }).join('');
}

export class StylePicker {
  private readonly dialog = document.querySelector<HTMLDialogElement>('#style-picker')!;
  private unit: UnitInfo | null = null;
  private mapId = 0;

  constructor(send: (message: MainToWorkerMsg) => void) {
    const dialog = this.dialog;
    document.getElementById('edit-style')!.onclick = () => {
      if (!this.unit) return;
      send({ type: 'blur' });
      options(this.unit, 'hair');
      options(this.unit, 'beard');
      dialog.showModal();
    };
    dialog.querySelector('header button')!.addEventListener('click', () => dialog.close());
    dialog.onclick = (event) => {
      if (event.target === dialog) dialog.close();
    };
    const form = dialog.querySelector('form')!;
    form.onsubmit = (event) => {
      event.preventDefault();
      dialog.close();
      if (!this.unit) return;
      const inputs = new FormData(form);
      const hair = (inputs.get('hair') || null) as Style['hair'];
      const beard = (inputs.get('beard') || null) as Style['beard'];
      if (this.unit.style.hair === hair && this.unit.style.beard === beard) return;
      send({ type: 'style', mapId: this.mapId, unitId: this.unit.id, version: this.unit.version, style: { hair, beard } });
    };
  }

  public update(mapId: number, unit: UnitInfo | null): void {
    if (this.unit?.id !== unit?.id || this.mapId !== mapId) this.dialog.close();
    this.mapId = mapId;
    this.unit = unit;
  }
}
