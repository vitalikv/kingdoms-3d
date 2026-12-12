import { ContextSingleton } from './ContextSingleton.ts';

export const resourceKinds = ['food', 'wood', 'stone', 'clay', 'ironOre', 'gold'] as const;
export type ResourceKind = (typeof resourceKinds)[number];

/** Запасы текущей карты. Население учитывается отдельно. */
export class ResourceManager extends ContextSingleton {
  private readonly amounts = new Map<ResourceKind, number>();
  public onChange?: (kind: ResourceKind, amount: number) => void;

  public get(kind: ResourceKind): number {
    return this.amounts.get(kind) ?? 0;
  }

  public set(kind: ResourceKind, amount: number): void {
    if (!Number.isSafeInteger(amount) || amount < 0) {
      throw new RangeError('Количество ресурса должно быть целым неотрицательным числом');
    }
    if (this.get(kind) === amount) return;
    this.amounts.set(kind, amount);
    this.onChange?.(kind, amount);
  }

  public reset(): void {
    for (const kind of resourceKinds) this.set(kind, 0);
  }
}
