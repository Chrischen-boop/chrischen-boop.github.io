import { ACTIVITY, MEALS } from './calc.js';

// 外部檔案與已儲存資料都不可信：只留下認得的欄位，並強制成正確型別
export const MAX_IMPORT_CHARS = 5 * 1024 * 1024;
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v, max, dflt = '') => (typeof v === 'string' ? v.slice(0, max) : dflt);
const num = (v, min, max) => {
  if (typeof v !== 'number' && typeof v !== 'string') return null;
  if (typeof v === 'string' && !v.trim()) return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
};
const whole = (v, max) => Math.round(num(v, 0, max) ?? 0);
const safeId = v => (typeof v === 'string' && /^[\w-]{1,40}$/.test(v) ? v : 'i' + Math.random().toString(36).slice(2, 12));
const iso = v => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : null);

// 綽號：最多 12 個字，移除換行和看不見的控制字元
export const NICKNAME_MAX = 12;
export function cleanNickname(v) {
  if (typeof v !== 'string') return '';
  const t = v.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, '').trim();
  return [...t].slice(0, NICKNAME_MAX).join('').trim();
}

export function isDateKey(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

function cleanProfile(p) {
  if (!isObj(p)) return null;
  const out = {};
  const nickname = cleanNickname(p.nickname);
  if (nickname) out.nickname = nickname;
  if (p.care === 'yes' || p.care === 'no') out.care = p.care;
  if (p.sex === 'male' || p.sex === 'female') out.sex = p.sex;
  for (const [k, min, max] of [['age', 12, 100], ['heightCm', 120, 230], ['weightKg', 20, 300], ['goalWeightKg', 20, 300]]) {
    const n = num(p[k], min, max);
    if (n != null) out[k] = n;
  }
  if (typeof p.activity === 'string' && Object.hasOwn(ACTIVITY, p.activity)) out.activity = p.activity;
  if (isObj(p.mealRatio)) {
    const r = Object.fromEntries(MEALS.map(m => [m, num(p.mealRatio[m], 0, 1)]));
    const sum = MEALS.reduce((a, m) => a + (r[m] ?? NaN), 0);
    if (Math.abs(sum - 1) < 0.02) out.mealRatio = r;
  }
  return out;
}

const cleanEntry = e => ({
  id: safeId(e.id), name: text(e.name, 200, '未命名'), kcal: whole(e.kcal, 20000),
  protein: whole(e.protein, 5000), status: e.status === 'planned' ? 'planned' : 'eaten',
});

export function sanitizeState(s) {
  if (!isObj(s) || !isObj(s.days) || !Array.isArray(s.weights) || !Array.isArray(s.customFoods)) return null;
  const out = { profile: cleanProfile(s.profile), days: {}, weights: [], customFoods: [], recent: [], health: {}, meta: {} };
  for (const [d, day] of Object.entries(s.days)) {
    if (!isDateKey(d) || !isObj(day)) continue;
    out.days[d] = Object.fromEntries(MEALS.map(m => [m, Array.isArray(day[m]) ? day[m].filter(isObj).map(cleanEntry) : []]));
  }
  for (const w of s.weights) {
    const kg = isObj(w) && isDateKey(w.date) ? num(w.kg, 20, 300) : null;
    if (kg != null) out.weights.push({ date: w.date, kg });
  }
  out.weights.sort((a, b) => a.date.localeCompare(b.date));
  out.customFoods = s.customFoods.filter(isObj).map(f => ({
    id: safeId(f.id), name: text(f.name, 200, '未命名'), unit: text(f.unit, 40, '1 份'),
    kcal: whole(f.kcal, 20000), protein: whole(f.protein, 5000),
  }));
  if (Array.isArray(s.recent)) out.recent = s.recent.filter(v => typeof v === 'string').map(v => v.slice(0, 200)).slice(0, 12);
  if (isObj(s.health)) {
    for (const [d, h] of Object.entries(s.health)) {
      if (isDateKey(d) && isObj(h)) {
        out.health[d] = { activeKcal: num(h.activeKcal, 0, 10000), steps: num(h.steps, 0, 200000), weightKg: num(h.weightKg, 20, 300) };
      }
    }
  }
  const m = isObj(s.meta) ? s.meta : {};
  out.meta = { rev: whole(m.rev, Number.MAX_SAFE_INTEGER), savedRev: whole(m.savedRev, Number.MAX_SAFE_INTEGER), savedAt: iso(m.savedAt) };
  if (iso(m.updatedAt)) out.meta.updatedAt = m.updatedAt;
  if (isObj(s.prefs)) {
    const prefs = {};
    if (Array.isArray(s.prefs.healthTimes)) {
      const t = s.prefs.healthTimes.filter(v => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v)).slice(0, 6);
      if (t.length) prefs.healthTimes = t;
    }
    if (iso(s.prefs.healthReadAt)) prefs.healthReadAt = s.prefs.healthReadAt;
    if (Object.keys(prefs).length) out.prefs = prefs;
  }
  return out;
}
