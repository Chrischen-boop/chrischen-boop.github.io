import { COMBOS } from './combos.js';

// 預算內的排前面（蛋白質高優先）；超出預算的依熱量由低到高，最接近的先給
export function suggestForMeal(categoryId, remainingKcal, combos = COMBOS) {
  const list = combos[categoryId] || combos.restaurant;
  return list
    .map(c => ({ ...c, fits: remainingKcal == null || c.kcal <= remainingKcal }))
    .sort((a, b) => (b.fits - a.fits) || (a.fits ? b.protein - a.protein : a.kcal - b.kcal));
}
