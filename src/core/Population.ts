import { hallPlan, inviteCost, mealInterval, recipes } from './Buildings.ts';

const yieldPerMeal = recipes.field.output.food * mealInterval / recipes.field.time;

export interface PopulationState {
  population: number;
  capacity: number;
  food: number;
  workingFields: number;
  hungry: boolean;
}

/** Доля урожая для планирования задаётся в процентах. Реальный урожай в игре не меняется. */
export function populationPlan(state: PopulationState, percent = 80) {
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) throw new RangeError('Доля урожая от 0 до 100%');
  const { population, capacity, food, workingFields, hungry } = state;
  const production = Math.floor(yieldPerMeal * workingFields * percent / 100);
  const supported = Math.min(capacity, Math.max(hallPlan.places, production));
  // После оплаты приглашений оставляем еду для всех, включая прибывших.
  const affordable = Math.floor((food - population) / (inviteCost + 1));
  const invitations = hungry ? 0 : Math.max(0, Math.min(supported - population, affordable));
  return { production, supported, invitations };
}
