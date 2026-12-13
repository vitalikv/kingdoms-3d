import { itemCatalog, type DefinitionId, type Slot } from '@/core/ItemCatalog';
import type { Inventory, InventoryCommand, Item } from '@/core/Inventory';
import type { UnitInfo } from '@/core/Residents';
import type { MainToWorkerMsg, WorkerToMainMsg } from '@/threeApp/worker/WorkerTypes';
import atlas from '@/assets/items.json';
import './inventory.css';

type Order = Extract<WorkerToMainMsg, { type: 'order' }>;
type Failure = Extract<Order['result'], { ok: false }>['reason'];
const errors: Record<Failure, string> = {
  incompatibleBody: 'Не подходит этому жителю',
  invalidSlot: 'Нужно другое место',
  notInBackpack: 'Вещи уже нет в рюкзаке',
  notEquipped: 'Вещь уже снята',
  missingModel: 'Нет модели для этого комплекта',
  staleVersion: 'Содержимое обновилось. Повторите действие',
  unknownUnit: 'Житель не найден',
  unknownDefinition: 'Предмет не найден',
  invalidCommand: 'Неизвестное действие',
  invalidStyle: 'Недоступный вариант внешности',
};

const slots: Record<Slot, string> = {
  head: 'Голова', neck: 'Шея', top: 'Верх', bottom: 'Низ', shoes: 'Обувь', belt: 'Пояс',
  back: 'Спина', cloak: 'Плащ', outer: 'Поверх одежды', strap: 'Перевязь', wrists: 'Запястья',
  gloveL: 'Перчатки', gloveR: 'Перчатки', handL: 'Левая рука', handR: 'Правая рука',
};

function icon(id: DefinitionId): string {
  const i = atlas.keys.indexOf(itemCatalog[id].icon);
  const x = (i % atlas.columns) / (atlas.columns - 1);
  const y = Math.floor(i / atlas.columns) / (atlas.rows - 1);
  return `<span class="item-icon" aria-hidden="true" style="background-position:${x * 100}% ${y * 100}%"></span>`;
}

function node<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

function itemGrid(items: readonly Item[], min: number): string {
  const buttons = items.map(({ id, definitionId }) => {
    const { name } = itemCatalog[definitionId];
    return `<button type="button" data-item="${id}" title="${name}" aria-label="${name}">${icon(definitionId)}</button>`;
  });
  return buttons.join('') + '<span aria-hidden="true"></span>'.repeat(Math.max(0, min - items.length));
}

/** The worker owns the inventory. This view only keeps the last confirmed snapshot and local selection. */
export class InventoryPanel {
  private readonly send: (msg: MainToWorkerMsg) => void;
  private readonly panel = node('inventory');
  private readonly equipped = node('equipped');
  private readonly backpack = node('backpack');
  private readonly action = node<HTMLButtonElement>('item-action');
  private readonly remove = node<HTMLButtonElement>('item-remove');
  private readonly add = node<HTMLButtonElement>('item-add');
  private readonly dialog = node<HTMLDialogElement>('catalog');
  private readonly search = node<HTMLInputElement>('item-search');
  private readonly compatible = node<HTMLInputElement>('compatible');
  private readonly list = node('catalog-items');
  private mapId = 0;
  private unit?: UnitInfo;
  private inventory?: Inventory;
  private worn: Item[] = [];
  private selected?: Item;
  private pending = false;

  constructor(send: (message: MainToWorkerMsg) => void) {
    this.send = send;
    node('unit').style.setProperty('--atlas-size', `${atlas.columns * 100}% ${atlas.rows * 100}%`);
    const tabs = node('unit-tabs').querySelectorAll('button');
    tabs.forEach((tab, index) => {
      tab.onclick = () => {
        tabs.forEach((other) => other.setAttribute('aria-pressed', String(other === tab)));
        node('unit').classList.toggle('show-inventory', index === 1);
      };
    });

    this.panel.onclick = (event) => {
      const id = (event.target as Element).closest<HTMLElement>('[data-item]')?.dataset.item;
      if (id && !this.pending) this.select(id);
    };
    this.action.onclick = () => {
      const item = this.selected;
      if (item) this.command({ type: this.worn.includes(item) ? 'unequip' : 'equip', itemId: item.id });
    };
    this.remove.onclick = () => {
      if (this.selected) this.command({ type: 'remove', itemId: this.selected.id });
    };
    this.add.onclick = () => {
      this.send({ type: 'blur' });
      this.search.value = '';
      this.filter();
      this.dialog.showModal();
      this.list.scrollTop = 0;
      if (matchMedia('(pointer: fine)').matches) this.search.focus();
    };
    node('catalog-close').onclick = () => this.dialog.close();
    this.dialog.onclick = (event) => {
      if (event.target === this.dialog) this.dialog.close();
    };
    this.search.oninput = this.compatible.onchange = () => this.filter();
    this.list.onclick = (event) => {
      const id = (event.target as Element).closest<HTMLElement>('[data-definition]')?.dataset.definition;
      if (!id) return;
      this.dialog.close();
      this.command({ type: 'add', definitionId: id as DefinitionId });
    };

    // Do not turn keyboard navigation or search text into map movement.
    node('unit').addEventListener('keydown', (event) => {
      if ((event.target as Element).closest('dialog') || event.key.startsWith('Arrow')) event.stopPropagation();
      if (!(event.target instanceof HTMLButtonElement) || !event.target.dataset.item) return;
      const grid = event.target.parentElement!;
      const buttons = Array.from(grid.querySelectorAll('button'));
      const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
      const delta: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns };
      if (!delta[event.key]) return;
      event.preventDefault();
      const next = buttons[buttons.indexOf(event.target) + delta[event.key]];
      next?.focus();
      next?.click();
    });
  }

  public update({ unit, inventory, mapId, result }: Order): void {
    if (!unit) {
      this.dialog.close();
      this.unit = this.inventory = this.selected = undefined;
      this.pending = false;
      return;
    }
    if (!inventory) return;
    const changed = unit.id !== this.unit?.id || mapId !== this.mapId;
    if (result && (changed || unit.version < this.unit!.version)) return;
    const restoreFocus = this.pending && this.panel.contains(document.activeElement);
    if (changed) {
      this.dialog.close();
      this.equipped.scrollTop = this.backpack.scrollTop = 0;
    }
    this.unit = unit;
    this.mapId = mapId;
    this.inventory = inventory;
    this.pending = false;
    this.worn = [...new Set(Object.values(inventory.equipment))];
    this.equipped.innerHTML = itemGrid(this.worn, 14);
    this.backpack.innerHTML = itemGrid(inventory.backpack, 8);
    node('item-count').textContent = String(inventory.backpack.length);
    const id = result?.ok && 'itemId' in result ? result.itemId : changed ? undefined : this.selected?.id;
    this.select(id, result && !result.ok ? errors[result.reason] : undefined);
    const button = this.panel.querySelector<HTMLButtonElement>('[data-item][aria-pressed="true"]');
    if (result) button?.scrollIntoView({ block: 'nearest' });
    if (restoreFocus) (button ?? this.add).focus({ preventScroll: true });
  }

  private command(command: InventoryCommand): void {
    if (!this.unit || this.pending) return;
    this.pending = true;
    const { id, version } = this.unit;
    this.send({ type: 'inventory', unitId: id, mapId: this.mapId, version, command });
  }

  private select(id?: string, failure?: string): void {
    const { backpack, equipment } = this.inventory!;
    const item = this.worn.find((i) => i.id === id) ?? backpack.find((i) => i.id === id)
      ?? backpack[0] ?? this.worn[0];
    this.selected = item;
    this.panel.querySelectorAll<HTMLElement>('[data-item]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.item === item?.id));
    });
    this.action.hidden = !item;
    this.remove.hidden = !item || this.worn.includes(item);
    const detail = node('item-detail');
    detail.classList.remove('warning');
    if (!item) {
      node('item-name').textContent = 'Нет вещей';
      detail.textContent = failure ?? 'Добавьте предмет в рюкзак';
      return;
    }
    const definition = itemCatalog[item.definitionId];
    const variant = definition.variants[this.unit!.body];
    const slot = variant?.[0].slot;
    const worn = this.worn.includes(item);
    const previous = !worn && slot ? equipment[slot] : undefined;
    node('item-name').textContent = definition.name;
    this.action.disabled = !variant;
    this.action.textContent = worn ? 'Снять' : previous ? 'Заменить' : 'Надеть';
    detail.classList.toggle('warning', !!failure || !slot);
    detail.textContent = failure ?? (!slot ? errors.incompatibleBody :
      previous ? 'Вместо «' + itemCatalog[previous.definitionId].name + '»' : slots[slot]);
  }

  private filter(): void {
    const query = this.search.value.trim().toLocaleLowerCase('ru').replaceAll('ё', 'е');
    const buttons: string[] = [];
    for (const id of Object.keys(itemCatalog) as DefinitionId[]) {
      const { name, variants } = itemCatalog[id];
      const part = variants[this.unit!.body]?.[0];
      if (!part && this.compatible.checked) continue;
      const label = part ? slots[part.slot] : 'Не подходит';
      if (!(name + ' ' + label).toLowerCase().replaceAll('ё', 'е').includes(query)) continue;
      buttons.push(`<button type="button" data-definition="${id}" aria-label="Добавить ${name}">
        ${icon(id)}<span>${name}<small class="${part ? '' : 'warning'}">${label}</small></span>
        <b aria-hidden="true">+</b></button>`);
    }
    this.list.innerHTML = buttons.join('');
    node('catalog-empty').hidden = !!buttons.length;
  }
}
