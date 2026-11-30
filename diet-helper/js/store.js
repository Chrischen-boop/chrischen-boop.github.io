import { MEALS } from './calc.js';
import { sanitizeState, isDateKey, MAX_IMPORT_CHARS } from './sanitize.js';

import { CHANNEL } from './channel.js';

export const STORAGE_KEY = CHANNEL.key('v1');
const KEY = STORAGE_KEY;
export const STORAGE_LIMIT = 5 * 1024 * 1024; // Safari 每個網站約 5 MB
const bytes = v => (JSON.stringify(v) ?? '').length * 2; // 以 UTF-16 保守估算

export function todayKey(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function emptyState() {
  return { profile: null, days: {}, weights: [], customFoods: [], recent: [], health: {}, meta: { rev: 0, savedRev: 0, savedAt: null } };
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

export function createStore(storage = globalThis.localStorage) {
  let state;
  try {
    state = sanitizeState(JSON.parse(storage.getItem(KEY))) || emptyState();
  } catch { state = emptyState(); }

  const listeners = new Set();
  let failed = false;
  const persist = () => {
    try { storage.setItem(KEY, JSON.stringify(state)); failed = false; }
    catch { failed = true; } // 空間已滿或被封鎖，由畫面提醒使用者
  };
  const foodBefore = cutoff => {
    const r = { days: 0, entries: 0, first: null, last: null };
    if (!isDateKey(cutoff)) return r;
    for (const d of Object.keys(state.days).sort()) {
      if (d >= cutoff) break;
      const n = MEALS.reduce((a, m) => a + (state.days[d][m] || []).length, 0);
      if (!n) continue;
      r.days += 1; r.entries += n; r.first ??= d; r.last = d;
    }
    return r;
  };
  // 資料有變動：版本號 +1、存檔、通知（電腦版用來自動寫回 iCloud）
  const save = () => {
    state.meta.rev += 1;
    state.meta.updatedAt = new Date().toISOString();
    persist();
    listeners.forEach(fn => { try { fn(); } catch { /* ignore */ } });
  };
  const day = date => {
    if (!state.days[date]) state.days[date] = Object.fromEntries(MEALS.map(m => [m, []]));
    return state.days[date];
  };

  return {
    getState: () => state,
    getDay: date => state.days[date] || Object.fromEntries(MEALS.map(m => [m, []])),
    setProfile(p) { state.profile = { ...state.profile, ...p }; save(); },
    addEntry(date, meal, entry) {
      const e = { id: uid(), name: entry.name, kcal: Math.round(Number(entry.kcal) || 0),
        protein: Math.round(Number(entry.protein) || 0), status: entry.status === 'planned' ? 'planned' : 'eaten' };
      day(date)[meal].push(e);
      state.recent = [e.name, ...state.recent.filter(n => n !== e.name)].slice(0, 12);
      save();
      return e;
    },
    updateEntry(date, meal, id, patch) {
      const e = day(date)[meal].find(x => x.id === id);
      if (!e) return;
      if (patch.name != null) e.name = String(patch.name).trim() || e.name;
      if (patch.kcal != null) e.kcal = Math.round(Number(patch.kcal) || 0);
      if (patch.protein != null) e.protein = Math.round(Number(patch.protein) || 0);
      if (patch.status) e.status = patch.status === 'planned' ? 'planned' : 'eaten';
      save();
    },
    markEaten(date, meal, id) {
      const e = day(date)[meal].find(x => x.id === id);
      if (e) { e.status = 'eaten'; save(); }
    },
    removeEntry(date, meal, id) {
      const d = day(date);
      d[meal] = d[meal].filter(x => x.id !== id);
      save();
    },
    dayTotals(date) {
      const d = state.days[date] || {};
      const t = { eatenKcal: 0, plannedKcal: 0, eatenProtein: 0, byMeal: {} };
      for (const m of MEALS) {
        const bm = { eatenKcal: 0, plannedKcal: 0 };
        for (const e of d[m] || []) {
          if (e.status === 'eaten') { bm.eatenKcal += e.kcal; t.eatenProtein += e.protein; }
          else bm.plannedKcal += e.kcal;
        }
        t.byMeal[m] = bm;
        t.eatenKcal += bm.eatenKcal;
        t.plannedKcal += bm.plannedKcal;
      }
      return t;
    },
    addWeight(date, kg) {
      kg = Math.round(Number(kg) * 10) / 10;
      state.weights = state.weights.filter(w => w.date !== date);
      state.weights.push({ date, kg });
      state.weights.sort((a, b) => a.date.localeCompare(b.date));
      const latest = state.weights[state.weights.length - 1];
      if (state.profile) state.profile.weightKg = latest.kg;
      save();
    },
    addCustomFood(food) {
      const f = { id: 'c_' + uid(), name: food.name, unit: food.unit || '1 份',
        kcal: Math.round(Number(food.kcal) || 0), protein: Math.round(Number(food.protein) || 0) };
      state.customFoods.push(f);
      save();
      return f;
    },
    setHealth(data) {
      if (!state.health) state.health = {};
      state.health[data.date] = { activeKcal: data.activeKcal, steps: data.steps, weightKg: data.weightKg };
      save();
      if (data.weightKg) this.addWeight(data.date, data.weightKg);
    },
    deleteHealth(dates) {
      for (const d of dates) delete state.health?.[d];
      save();
    },
    healthDates: () => Object.keys(state.health || {}).sort(),
    getHealth: date => (state.health || {})[date] || null,
    setPref(k, v) { state.prefs = { ...state.prefs, [k]: v }; save(); },
    getPref: (k, dflt) => (state.prefs && k in state.prefs ? state.prefs[k] : dflt),
    saveFailed: () => failed,
    usage() {
      const total = bytes(state) + KEY.length * 2;
      const food = bytes(state.days), health = bytes(state.health || {});
      return { total, food, health, other: total - food - health, limit: STORAGE_LIMIT };
    },
    foodBefore,
    // 刪除 cutoff 之前（不含當天）的飲食記錄，回傳刪掉的數量
    deleteFoodBefore(cutoff) {
      const r = foodBefore(cutoff);
      if (!r.days) return r;
      for (const d of Object.keys(state.days)) if (d < cutoff) delete state.days[d];
      save();
      return r;
    },
    exportJSON: () => JSON.stringify(state, null, 2),
    hasUnsyncedChanges: () => state.meta.rev > state.meta.savedRev,
    markSynced() { state.meta.savedRev = state.meta.rev; state.meta.savedAt = new Date().toISOString(); persist(); },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    importJSON(str) {
      if (typeof str !== 'string' || str.length > MAX_IMPORT_CHARS) return { ok: false, error: '檔案太大，不是飲控小幫手的備份' };
      let parsed;
      try { parsed = JSON.parse(str); } catch { return { ok: false, error: '檔案不是有效的備份格式' }; }
      const clean = sanitizeState(parsed);
      if (!clean) return { ok: false, error: '檔案內容不是飲控小幫手的備份' };
      state = clean;
      state.meta.savedRev = state.meta.rev;
      state.meta.savedAt = new Date().toISOString();
      persist();
      return { ok: true };
    },
    clearAll() { state = emptyState(); persist(); },
  };
}
