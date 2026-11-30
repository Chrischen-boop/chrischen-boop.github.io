import { MEALS } from './calc.js';

// 「今天」頁的文字與進度計算
const fmt = n => Math.round(n).toLocaleString('zh-TW');

export function headline({ when, eaten, left }) {
  if (when === 'future') return '先排好這天的餐點';
  if (when === 'past') return '這天的飲食';
  if (left < 0) return '今天超過目標了';
  if (left === 0) return '今天剛好達標';
  return eaten > 0 ? '今天繼續保持' : '今天想吃什麼？';
}

export function mealSummary(items) {
  if (!items.length) return '還沒有安排';
  return items.length <= 2 ? items.map(e => e.name).join('、') : `${items[0].name} 等 ${items.length} 項`;
}

export function tileAmount({ eatenKcal, plannedKcal }, target) {
  if (!eatenKcal && plannedKcal) return `計畫 ${fmt(plannedKcal)}`;
  return target == null ? fmt(eatenKcal + plannedKcal) : `${fmt(eatenKcal + plannedKcal)} / ${fmt(target)}`;
}

export function nextMeal(day, isToday, nowMeal) {
  if (isToday) return nowMeal;
  return MEALS.find(m => !(day[m] || []).length) || 'dinner';
}

// 進度條：已吃在前，計畫接在後面，合計不超過 100%
export function barParts(eaten, planned, goal) {
  const pct = n => (goal > 0 ? n / goal * 100 : n > 0 ? 100 : 0);
  const e = Math.min(100, pct(eaten));
  return { eaten: e, planned: Math.min(100 - e, pct(planned)) };
}
