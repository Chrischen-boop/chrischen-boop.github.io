export const ACTIVITY = { sedentary: 1.2, light: 1.375, moderate: 1.55, active: 1.725 };
export const DEFAULT_RATIO = { breakfast: 0.25, lunch: 0.35, dinner: 0.30, snack: 0.10 };
export const MEALS = ['breakfast', 'lunch', 'dinner', 'snack'];
export const MEAL_LABEL = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐', snack: '點心' };

export function isProfileComplete(p) {
  if (!p) return false;
  const nums = ['age', 'heightCm', 'weightKg', 'goalWeightKg'];
  return (p.sex === 'male' || p.sex === 'female') && p.activity in ACTIVITY &&
    nums.every(k => Number.isFinite(Number(p[k])) && Number(p[k]) > 0);
}

export function calcTargets(p) {
  const bmrRaw = 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age + (p.sex === 'male' ? 5 : -161);
  const tdeeRaw = bmrRaw * ACTIVITY[p.activity];
  const floor = p.sex === 'male' ? 1500 : 1200;
  const dailyKcal = Math.max(floor, Math.round(tdeeRaw - 500));
  const ratio = p.mealRatio || DEFAULT_RATIO;
  const meals = {};
  for (const m of MEALS) meals[m] = Math.round(dailyKcal * (ratio[m] ?? 0));
  return {
    bmr: Math.round(bmrRaw), tdee: Math.round(tdeeRaw), dailyKcal,
    protein: Math.round(p.weightKg * 1.2), meals,
  };
}
