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

export const ADULT_AGE = 18;
const OLDER_AGE = 65;
const MIN_BMI = 18.5; // 成人體重過輕的界線

// 判斷能不能給熱量目標。mode：lose 減重、maintain 維持、none 不給目標
function planMode(p, tdee, floor) {
  const bmi = kg => kg / (p.heightCm / 100) ** 2;
  const losing = p.goalWeightKg < p.weightKg;
  const none = reason => ({ mode: 'none', reason });
  if (p.age < ADULT_AGE) return none('minor');
  if (p.care === 'yes') return none('care');
  if (p.care !== 'no') return none('unanswered');
  if (bmi(p.weightKg) < MIN_BMI) return none('underweight');
  if (losing && bmi(p.goalWeightKg) < MIN_BMI) return none('goalTooLow');
  if (losing && p.age >= OLDER_AGE) return none('older');
  if (tdee <= floor) return none('lowNeeds');
  if (losing) return { mode: 'lose', reason: null };
  return { mode: 'maintain', reason: p.goalWeightKg - p.weightKg >= 2 ? 'gain' : 'reached' };
}

export function calcTargets(p) {
  const bmrRaw = 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age + (p.sex === 'male' ? 5 : -161);
  const tdeeRaw = bmrRaw * ACTIVITY[p.activity];
  const floor = p.sex === 'male' ? 1500 : 1200;
  const bmr = Math.round(bmrRaw), tdee = Math.round(tdeeRaw);
  const plan = planMode(p, tdee, floor);
  if (plan.mode === 'none') return { bmr, tdee, ...plan, dailyKcal: null, protein: null, meals: null };
  const dailyKcal = plan.mode === 'lose' ? Math.max(floor, Math.round(tdeeRaw - 500)) : tdee;
  const ratio = p.mealRatio || DEFAULT_RATIO;
  const meals = {};
  for (const m of MEALS) meals[m] = Math.round(dailyKcal * (ratio[m] ?? 0));
  return { bmr, tdee, ...plan, dailyKcal, protein: Math.round(p.weightKg * 1.2), meals };
}
