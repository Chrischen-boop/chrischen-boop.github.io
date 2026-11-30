import { FOODS } from './foods.js';
import { COMBOS, CATEGORY_BY_ID } from './combos.js';
import { isDateKey } from './sanitize.js';

// 管理員發布的共用內容：一律檢查後才使用，顯示時也會再轉成純文字
// notices：所有公告，最新的在最前面。notice：最新一則，由程式自動產生，給還沒更新的舊版 App 使用
export const EMPTY_CONTENT = { version: 1, notice: null, notices: [], foods: [], combos: {} };
export const LIMITS = { title: 40, body: 500, notices: 100, name: 40, unit: 20, item: 40, items: 10, foods: 500, combos: 30, kcal: 5000, protein: 500 };

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v, max) => (typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim() : null);
const int = (v, max) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? Math.round(v) : null);
const foodKey = f => `${f.name}|${f.unit}`;

export function checkContent(raw) {
  const errors = [];
  const content = { version: 1, notice: null, notices: [], foods: [], combos: {} };
  if (!isObj(raw) || raw.version !== 1) return { content, errors: ['內容檔格式不正確'] };

  // 舊格式只有一則公告，而且都是 2026-11-30 發布的，自動放進清單
  const notices = raw.notices ?? (raw.notice == null ? [] : [{ id: 'legacy', date: '2026-11-30', title: raw.notice?.title, body: raw.notice?.body }]);
  if (!Array.isArray(notices)) errors.push('公告清單格式不正確');
  else {
    const seen = new Set();
    for (const n of notices) {
      const x = isObj(n) && { id: n.id, date: n.date, title: str(n.title, LIMITS.title), body: str(n.body, LIMITS.body) };
      if (!x || !x.title || !x.body) errors.push(`公告要有標題（${LIMITS.title} 字內）和內容（${LIMITS.body} 字內）`);
      else if (typeof x.id !== 'string' || !/^[\w-]{1,40}$/.test(x.id) || !isDateKey(x.date)) errors.push('公告的編號或日期不正確');
      else if (seen.has(x.id)) errors.push('公告重複');
      else if (seen.size >= LIMITS.notices) errors.push(`公告最多 ${LIMITS.notices} 則，請先刪除舊的`);
      else { seen.add(x.id); content.notices.push(x); }
    }
    const latest = content.notices[0];
    if (latest) content.notice = { title: latest.title, body: latest.body };
  }

  if (!Array.isArray(raw.foods)) errors.push('食物清單格式不正確');
  else {
    const seen = new Set();
    raw.foods.forEach((f, i) => {
      const x = isObj(f) && { name: str(f.name, LIMITS.name), unit: str(f.unit, LIMITS.unit), kcal: int(f.kcal, LIMITS.kcal), protein: int(f.protein, LIMITS.protein) };
      if (!x || !x.name || !x.unit || x.kcal == null || x.protein == null) errors.push(`第 ${i + 1} 個食物的資料不完整或超出範圍`);
      else if (seen.has(foodKey(x))) errors.push(`食物重複：${x.name}（${x.unit}）`);
      else if (seen.size >= LIMITS.foods) errors.push(`食物最多 ${LIMITS.foods} 個`);
      else { seen.add(foodKey(x)); content.foods.push(x); }
    });
  }

  if (!isObj(raw.combos)) errors.push('吃法清單格式不正確');
  else for (const [cat, list] of Object.entries(raw.combos)) {
    if (!Object.hasOwn(CATEGORY_BY_ID, cat) || !Array.isArray(list)) { errors.push('有不認得的店家類型'); continue; }
    const seen = new Set(), ok = [];
    list.forEach((c, i) => {
      const where = `${CATEGORY_BY_ID[cat].label}第 ${i + 1} 組吃法`;
      const items = isObj(c) && Array.isArray(c.items) ? c.items.map(t => str(t, LIMITS.item)) : [];
      const x = isObj(c) && { name: str(c.name, LIMITS.name), items, kcal: int(c.kcal, LIMITS.kcal), protein: int(c.protein, LIMITS.protein) };
      if (!x || !x.name || !items.length || items.length > LIMITS.items || items.includes(null) || !x.kcal || x.protein == null) errors.push(`${where}的資料不完整或超出範圍`);
      else if (seen.has(x.name)) errors.push(`${where}名稱重複`);
      else if (ok.length >= LIMITS.combos) errors.push(`${CATEGORY_BY_ID[cat].label}最多 ${LIMITS.combos} 組吃法`);
      else { seen.add(x.name); ok.push(x); }
    });
    if (ok.length) content.combos[cat] = ok;
  }
  return { content, errors };
}

// 用來記住看過哪一則；舊公告沿用原本的記法，已關閉的人不會再看到一次
export const noticeKey = n => JSON.stringify(n.id === 'legacy' ? [n.title, n.body] : [n.id, n.title, n.body]);

// 同名（食物還要同份量）就取代內建資料，其他的新增在最前面
export function buildCatalog(content) {
  const byKey = new Map(content.foods.map(f => [foodKey(f), f]));
  const builtin = new Set(FOODS.map(foodKey));
  const foods = [
    ...content.foods.filter(f => !builtin.has(foodKey(f))).map((f, i) => ({ ...f, id: 'shared' + i })),
    ...FOODS.map(f => ({ ...f, ...byKey.get(foodKey(f)) })),
  ];
  const combos = {};
  for (const cat of Object.keys(COMBOS)) {
    const extra = content.combos[cat] || [];
    const names = new Set(extra.map(c => c.name));
    combos[cat] = [...extra, ...COMBOS[cat].filter(c => !names.has(c.name))];
  }
  return { foods, combos };
}

export async function fetchContent(url = 'content.json', fetchFn = globalThis.fetch.bind(globalThis)) {
  const res = await fetchFn(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const text = await res.text();
  if (text.length > 500000) throw new Error('內容檔太大');
  return checkContent(JSON.parse(text));
}
