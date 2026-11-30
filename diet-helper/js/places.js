import { CATEGORY_BY_ID } from './combos.js';

const TIMEOUT_MS = 15000;
const ENDPOINT = 'https://overpass-api.de/api/interpreter';
const PAD_M = 80; // 補償座標模糊造成的誤差（台灣最多約 76 公尺）

// 只送出小數點後三位（約 100 公尺）的座標，精確位置留在裝置上
const coarse = n => Math.round(n * 1000) / 1000;

export function buildOverpassQuery(lat, lon, radius) {
  const a = `around:${radius},${lat},${lon}`;
  return `[out:json][timeout:10];(` +
    `nwr["shop"="convenience"](${a});` +
    `nwr["amenity"~"^(restaurant|fast_food|cafe|food_court)$"](${a});` +
    `);out center 80;`;
}

// 依序比對，先符合者勝出
const RULES = [
  ['buffet', /自助餐|buffet/i],
  ['bento', /便當|bento|池上|悟饕/i],
  ['breakfast', /早餐|早午餐|美而美|晨間|拉亞|麥味登|弘爺|breakfast|brunch/i],
  ['snack', /鍋貼|水餃|餃子|八方雲集|四海遊龍|dumpling/i],
  ['hotpot', /鍋|hot_?pot|shabu|涮/i],
  ['noodle', /麵|ramen|noodle|拉麵|米粉|粄條/i],
  ['japanese', /壽司|sushi|丼|japanese|日式|定食|燒肉|yakiniku|吉野家|すき家|sukiya|beef_bowl|爭鮮|藏壽司|大戶屋/i],
  ['fastfood', /麥當勞|肯德基|摩斯|漢堡王|頂呱呱|丹丹|subway|burger|mcdonald|kfc|mos/i],
  ['snack', /小吃|滷肉飯|魯肉飯|雞肉飯|肉圓|蚵仔|臭豆腐|滷味|鹽酥雞|taiwanese/i],
  ['cafe', /咖啡|coffee|cafe|café|星巴克|路易莎|starbucks|louisa/i],
];

export function classifyPlace(tags = {}) {
  if (tags.shop === 'convenience') return 'convenience';
  const text = [tags.name, tags['name:zh'], tags['name:en'], tags.cuisine, tags.brand].filter(Boolean).join(' ');
  for (const [cat, re] of RULES) if (re.test(text)) return cat;
  if (tags.amenity === 'fast_food') return 'fastfood';
  if (tags.amenity === 'cafe') return 'cafe';
  return 'restaurant';
}

export function brandOf(name) {
  if (!name) return null;
  if (/7-?eleven|7-11|統一超商/i.test(name)) return '7-ELEVEN';
  if (/全家|familymart/i.test(name)) return '全家';
  if (/萊爾富|hi-?life/i.test(name)) return '萊爾富';
  if (/OK ?mart|OK超商|^OK/i.test(name)) return 'OK';
  return null;
}

export function distanceM(lat1, lon1, lat2, lon2) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

export function parsePlaces(json, lat, lon) {
  const out = [];
  for (const el of json?.elements || []) {
    const plat = el.lat ?? el.center?.lat, plon = el.lon ?? el.center?.lon;
    if (!Number.isFinite(plat) || !Number.isFinite(plon)) continue;
    const tags = el.tags || {};
    const category = classifyPlace(tags);
    const rawName = [tags.name, tags['name:zh']].find(n => typeof n === 'string' && n);
    out.push({
      id: `${el.type}/${el.id}`,
      name: rawName || CATEGORY_BY_ID[category].label,
      category,
      brand: category === 'convenience' ? brandOf(rawName || tags.brand) : null,
      distance: distanceM(lat, lon, plat, plon),
      lat: plat, lon: plon,
    });
  }
  return out.sort((a, b) => a.distance - b.distance);
}

async function queryServer(lat, lon, radius, fetchFn) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => ctrl?.abort(), TIMEOUT_MS);
  try {
    const res = await fetchFn(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'data=' + encodeURIComponent(buildOverpassQuery(coarse(lat), coarse(lon), radius + PAD_M)),
      signal: ctrl?.signal,
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return parsePlaces(await res.json(), lat, lon);
  } finally { clearTimeout(timer); }
}

async function query(lat, lon, radius, fetchFn) {
  let places;
  try { places = await queryServer(lat, lon, radius, fetchFn); }
  catch { throw new Error('地圖資料伺服器忙碌或連不上'); }
  return places.filter(p => p.distance <= radius);
}

export async function fetchNearby(lat, lon, fetchFn = globalThis.fetch.bind(globalThis)) {
  const near = await query(lat, lon, 500, fetchFn);
  if (near.length) return near;
  return query(lat, lon, 1000, fetchFn);
}
