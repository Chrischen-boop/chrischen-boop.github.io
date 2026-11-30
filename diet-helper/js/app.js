import { calcTargets, isProfileComplete, ADULT_AGE, MEALS, MEAL_LABEL, DEFAULT_RATIO } from './calc.js';
import { createStore, todayKey } from './store.js';
import { searchFoods } from './foods.js';
import { CATEGORIES, CATEGORY_BY_ID } from './combos.js';
import { suggestForMeal } from './suggest.js';
import { fetchNearby, distanceM } from './places.js';
import * as fs from './filesync.js';
import { cleanNickname, NICKNAME_MAX } from './sanitize.js';
import { CHANNEL } from './channel.js';
import { PLAN_TEXT, CARE_ITEMS } from './plan.js';
import { headline, mealSummary, nextMeal, tileAmount, barParts } from './today.js';
import { detectDevice, appUrl, isStandalone, INSTALL_STEPS } from './install.js';
import { EMPTY_CONTENT, buildCatalog, fetchContent, noticeKey } from './content.js';
import { parseHealth, activityBonus, HEALTH_FILE, DEFAULT_TIMES, normTimes, dueSyncTime } from './health.js';

const store = createStore();
const $view = document.getElementById('view');
const $tabs = document.getElementById('tabs');
const $sheetRoot = document.getElementById('sheet-root');

const ui = { tab: 'today', date: todayKey(), editingProfile: false };

let shared = EMPTY_CONTENT;
let catalog = buildCatalog(shared);

// ---------- 小工具 ----------
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => Math.round(n).toLocaleString('zh-TW');
const ICON = {
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
};

function shiftDate(key, days) {
  const [y, m, d] = key.split('-').map(Number);
  return todayKey(new Date(y, m - 1, d + days));
}
function dateLabel(key) {
  const t = todayKey();
  if (key === t) return '今天';
  if (key === shiftDate(t, 1)) return '明天';
  if (key === shiftDate(t, -1)) return '昨天';
  const [, m, d] = key.split('-').map(Number);
  const wd = '日一二三四五六'[new Date(key + 'T00:00').getDay()];
  return `${m}/${d}（${wd}）`;
}
function targets() {
  const p = store.getState().profile;
  return isProfileComplete(p) ? calcTargets(p) : null;
}
function defaultMealNow() {
  const h = new Date().getHours();
  if (h < 10) return 'breakfast';
  if (h < 14) return 'lunch';
  if (h < 17) return 'snack';
  return 'dinner';
}
// 當天目標＝每日目標＋Apple Watch 運動加回
function dayGoal(date) {
  const t = targets();
  const h = store.getHealth(date);
  const bonus = activityBonus(t, h?.activeKcal);
  return { goal: t.dailyKcal == null ? null : t.dailyKcal + bonus, bonus, health: h };
}
// 這一餐還能吃多少：取「餐的剩餘」與「整天剩餘」較小者；沒有目標時回傳 null
function mealBudget(date, meal) {
  const t = targets();
  if (t.dailyKcal == null) return null;
  const tot = store.dayTotals(date);
  const bm = tot.byMeal[meal];
  const mealLeft = t.meals[meal] - bm.eatenKcal - bm.plannedKcal;
  const dayLeft = dayGoal(date).goal - tot.eatenKcal - tot.plannedKcal;
  return Math.min(mealLeft, dayLeft);
}

let toastTimer;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

// ---------- 底部面板 ----------
let sheetOnClose = null;
let sheetKeepPage = false; // 關閉後不重畫頁面，避免清掉正在填的表單
function openSheet(title, bodyHTML, { onBack, onClose, keepPage = false } = {}) {
  sheetKeepPage = keepPage;
  sheetOnClose = onClose || null;
  const head = `
        ${onBack ? `<button class="icon-btn" data-back aria-label="返回">${ICON.back}</button>` : ''}
        <h3>${esc(title)}</h3>
        <button class="icon-btn" data-close aria-label="關閉">${ICON.x}</button>`;
  const existing = $sheetRoot.querySelector('.sheet');
  if (existing) { // 面板已開著：只換內容，不重播動畫
    const body = existing.querySelector('.sheet-body');
    const keepScroll = existing.getAttribute('aria-label') === title ? body.scrollTop : 0;
    existing.setAttribute('aria-label', title);
    existing.querySelector('.sheet-head').innerHTML = head;
    body.innerHTML = bodyHTML;
    body.scrollTop = keepScroll;
  } else {
    $sheetRoot.innerHTML = `
      <div class="backdrop" data-close></div>
      <section class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="sheet-grip"></div>
        <div class="sheet-head">${head}</div>
        <div class="sheet-body">${bodyHTML}</div>
      </section>`;
  }
  document.body.style.overflow = 'hidden';
  $sheetRoot.querySelectorAll('[data-close]').forEach(b => b.onclick = closeSheet);
  if (onBack) $sheetRoot.querySelector('[data-back]').onclick = onBack;
  return $sheetRoot.querySelector('.sheet-body');
}
function closeSheet() {
  $sheetRoot.innerHTML = '';
  document.body.style.overflow = '';
  const cb = sheetOnClose; sheetOnClose = null;
  cb?.();
  if (!sheetKeepPage) render();
  sheetKeepPage = false;
}

// ---------- 主繪製 ----------
function render() {
  const needSetup = !isProfileComplete(store.getState().profile);
  $tabs.hidden = needSetup;
  $view.classList.toggle('no-tabs', needSetup);
  if (needSetup) return renderSetup(true);
  $tabs.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.tab === ui.tab));
  ({ today: renderToday, log: renderLog, weight: renderWeight, settings: () => renderSetup(false) })[ui.tab]();
  syncBanner();
  if (ui.tab === 'today') noticeCard();
}

// 管理員公告：最新一則沒看過時顯示卡片，之後可以從公告欄查看全部
const SEEN_KEY = CHANNEL.key('seenNotice');
const noticeSeen = n => { try { return localStorage.getItem(SEEN_KEY) === noticeKey(n); } catch { return false; } };
const markNoticeSeen = n => { try { localStorage.setItem(SEEN_KEY, noticeKey(n)); } catch { /* 下次會再顯示 */ } };
function noticeCard() {
  const n = shared.notices[0];
  if (!n || noticeSeen(n)) return; // 看過後，從右上角的 📢 查看
  const el = document.createElement('section');
  el.className = 'card notice-card';
  el.innerHTML = `<div class="notice-head"><b>📢 ${esc(n.title)}</b>
    <button class="icon-btn" data-hide aria-label="關閉公告">${ICON.x}</button></div><p>${esc(n.body)}</p>
    <button class="linkbtn" data-board>查看所有公告（${shared.notices.length}）›</button>`;
  el.querySelector('[data-hide]').onclick = () => { markNoticeSeen(n); render(); };
  el.querySelector('[data-board]').onclick = openBoard;
  $view.querySelector('.topbar').after(el);
}

function openBoard() {
  const list = shared.notices;
  if (list[0]) markNoticeSeen(list[0]);
  openSheet('公告欄', list.length ? list.map((n, i) => `
    <article class="card notice-card">
      <div class="small muted num">${esc(n.date.replaceAll('-', '/'))}${i === 0 ? ' <span class="tag-new">最新</span>' : ''}</div>
      <b>${esc(n.title)}</b><p>${esc(n.body)}</p>
    </article>`).join('') : '<div class="status">目前沒有公告</div>', { keepPage: ui.tab !== 'today' });
}

// ---------- 加入主畫面教學 ----------
function openInstallGuide() {
  const device = detectDevice(navigator.userAgent);
  const url = appUrl(location.href);
  const body = openSheet('加入主畫面', `
    ${device.inApp ? `<div class="notice"><b>你現在用的是其他 App 裡的瀏覽器，可能沒辦法加入主畫面。</b><br>請先複製下面的網址，再貼到 ${INSTALL_STEPS[device.os].browser} 打開。</div>` : ''}
    <div class="seg" data-os style="margin-bottom:12px">${Object.entries(INSTALL_STEPS).map(([k, g]) => `<button type="button" data-v="${k}">${g.label}</button>`).join('')}</div>
    <ol class="card steps" data-steps></ol>
    <div class="notice"><b>最後一步：從主畫面打開 App，再填資料。</b><br>瀏覽器和主畫面的資料可能是分開的。如果先在這裡填，從主畫面打開後可能要重填。</div>
    <button class="btn soft block" data-copyurl>複製網址</button>
    <p class="note" style="user-select:all;-webkit-user-select:all;overflow-wrap:anywhere">${esc(url)}</p>`, { keepPage: true });
  const show = os => {
    body.querySelectorAll('[data-os] button').forEach(b => b.classList.toggle('on', b.dataset.v === os));
    body.querySelector('[data-steps]').innerHTML = INSTALL_STEPS[os].steps.map(t => `<li><div>${t}</div></li>`).join('');
  };
  body.querySelectorAll('[data-os] button').forEach(b => b.onclick = () => show(b.dataset.v));
  body.querySelector('[data-copyurl]').onclick = async () => {
    try { await navigator.clipboard.writeText(url); toast('已複製網址'); }
    catch { toast('沒有複製成功，請長按下面的網址複製'); }
  };
  show(device.os);
}

// 頁面上方的同步提醒（設定頁本身已有完整狀態，不重複顯示）
function syncBanner() {
  let msg = null;
  if (store.saveFailed()) msg = '儲存失敗，剛剛的變更沒有存起來，請先備份再清理空間';
  else if (ui.tab === 'settings') return;
  else if (fs.canLinkFile()) {
    if (sync.status === 'needs-permission') msg = '需要你同意才能讀寫 iCloud 資料檔';
    else if (sync.status === 'error') msg = 'iCloud 資料檔讀寫失敗，請重新連結';
  } else {
    const meta = store.getState().meta;
    const stale = !meta.savedAt || Date.now() - new Date(meta.savedAt).getTime() > 12 * 3600 * 1000;
    if (store.hasUnsyncedChanges() && stale) msg = '有新的記錄還沒存到 iCloud';
  }
  if (!msg && store.getPref('healthReadAt', null)) {
    const due = dueSyncTime(healthTimes(), new Date(), store.getPref('healthReadAt', null));
    if (due) msg = `${due} 的健康資料還沒讀取`;
  }
  if (!msg) return;
  const el = document.createElement('button');
  el.className = 'sync-banner';
  el.textContent = msg + ' ›';
  el.onclick = () => { ui.tab = 'settings'; window.scrollTo(0, 0); render(); };
  $view.prepend(el);
}
$tabs.addEventListener('click', e => {
  const b = e.target.closest('[data-tab]');
  if (!b) return;
  ui.tab = b.dataset.tab;
  window.scrollTo(0, 0);
  render();
});

// ---------- 今天 ----------
const MEAL_ICON = { breakfast: '🍳', lunch: '🍱', dinner: '🍜', snack: '🍎' };
const dateNav = date => `<div class="datenav">
  <button data-d="-1" aria-label="前一天">‹</button>
  <button class="date-label" data-d="0" aria-label="${esc(dateLabel(date))}，回到今天">${esc(dateLabel(date))}</button>
  <button data-d="1" aria-label="後一天">›</button>
</div>`;
const bindDateNav = () => $view.querySelectorAll('[data-d]').forEach(b => b.onclick = () => {
  const d = Number(b.dataset.d);
  ui.date = d === 0 ? todayKey() : shiftDate(ui.date, d);
  render();
});
const entryRow = (e, extra = '') => `<li class="entry ${esc(e.status)}">
  <button class="name name-btn" data-edit="${esc(e.id)}" ${extra}>${esc(e.name)}</button>
  <span class="kcal num">${fmt(e.kcal)} · ${esc(e.protein)}g</span>
  ${e.status === 'planned' ? `<button class="icon-btn ok" data-eat="${esc(e.id)}" ${extra} aria-label="標記為已吃">${ICON.check}</button>` : ''}
  <button class="icon-btn" data-del="${esc(e.id)}" ${extra} aria-label="刪除">${ICON.x}</button>
</li>`;

function renderToday() {
  const t = targets();
  const date = ui.date;
  const today = todayKey();
  const tot = store.dayTotals(date);
  const { goal, bonus, health } = dayGoal(date);
  const hasGoal = goal != null;
  const left = hasGoal ? goal - tot.eatenKcal : null;
  const over = hasGoal && left < 0;
  const day = store.getDay(date);
  const pPct = hasGoal ? Math.min(100, Math.round(tot.eatenProtein / t.protein * 100)) : 0;
  const when = date === today ? 'today' : date > today ? 'future' : 'past';
  const main = barParts(tot.eatenKcal, tot.plannedKcal, goal);
  const next = nextMeal(day, when === 'today', defaultMealNow());
  const nick = store.getState().profile.nickname;
  const unread = shared.notices[0] && !noticeSeen(shared.notices[0]);

  $view.innerHTML = `
    <div class="topbar today-top">
      <div class="today-title">${dateNav(date)}<h1>${nick && when === 'today' ? `${esc(nick)}，` : ''}${headline({ when, eaten: tot.eatenKcal, left })}</h1></div>
      <button class="bell" data-board aria-label="公告欄${unread ? '，有新公告' : ''}">📢${unread ? '<i></i>' : ''}</button>
    </div>

    <section class="hero ${over ? 'over' : ''}">
      <div class="hero-lbl">${!hasGoal ? '已記錄' : over ? '已超過' : '還可以吃'}</div>
      <div class="hero-row">
        <div><span class="hero-num num">${fmt(hasGoal ? Math.abs(left) : tot.eatenKcal)}</span> 大卡</div>
        <div class="hero-side num">${[hasGoal && `已吃 ${fmt(tot.eatenKcal)}`, tot.plannedKcal && `計畫 ${fmt(tot.plannedKcal)}`, hasGoal && `${t.mode === 'maintain' ? '維持' : '目標'}約 ${fmt(goal)}`].filter(Boolean).join('<br>')}</div>
      </div>
      ${hasGoal ? `<div class="hero-bar"><i style="width:${main.eaten}%"></i><i class="plan" style="width:${main.planned}%"></i></div>` : ''}
    </section>
    ${planCard(t)}

    <div class="tiles2">
      <section class="mini"><span>💪 蛋白質</span><b class="num">${fmt(tot.eatenProtein)}${hasGoal ? ` / ${t.protein}` : ''} g</b>
        ${hasGoal ? `<div class="bar"><i style="width:${pPct}%"></i></div>` : '<small>今天的記錄</small>'}</section>
      ${health ? `<section class="mini"><span>${hasGoal ? '⌚ 運動加回' : '⌚ 活動'}</span><b class="num">${hasGoal ? (bonus > 0 ? `+${fmt(bonus)} 大卡` : '未加回') : '已記錄'}</b>
        <small class="num">${[health.activeKcal != null ? `活動 ${fmt(health.activeKcal)}` : '', health.steps != null ? `${fmt(health.steps)} 步` : ''].filter(Boolean).join(' · ')}</small></section>`
      : `<section class="mini"><span>🗓️ 計畫中</span><b class="num">${fmt(tot.plannedKcal)} 大卡</b><small>吃完記得按 ✓</small></section>`}
    </div>

    <div class="meal-grid">
      ${MEALS.map(m => {
        const bm = tot.byMeal[m], items = day[m] || [], target = t.meals?.[m] ?? null;
        const w = barParts(bm.eatenKcal, bm.plannedKcal, target);
        const mealOver = target != null && bm.eatenKcal + bm.plannedKcal > target;
        return `
        <section class="tile meal-${m}" data-meal="${m}">
          <button class="tile-main" data-open aria-label="${MEAL_LABEL[m]}，${esc(tileAmount(bm, target))} 大卡，查看內容">
            <span class="tile-top"><span class="tile-ico" aria-hidden="true">${MEAL_ICON[m]}</span><span class="tile-amt num ${mealOver ? 'over' : ''}">${tileAmount(bm, target)}</span></span>
            <b>${MEAL_LABEL[m]}</b>
            <span class="tile-sum">${esc(mealSummary(items))}</span>
            ${target == null ? '' : `<span class="tile-bar"><i style="width:${w.eaten}%"></i><i class="plan" style="width:${w.planned}%"></i></span>`}
          </button>
          <button class="tile-add" data-add aria-label="記錄${MEAL_LABEL[m]}">＋</button>
        </section>`;
      }).join('')}
    </div>
    <button class="btn cta block" data-next>📍 ${MEAL_LABEL[next]}吃什麼？</button>
    <button class="linkbtn center" data-info>熱量與蛋白質都是估算值，看看怎麼算 ›</button>`;

  bindDateNav();
  bindPlan();
  $view.querySelector('.bell').onclick = openBoard;
  $view.querySelector('[data-next]').onclick = () => openSuggest(next);
  $view.querySelectorAll('.tile').forEach(el => {
    const m = el.dataset.meal;
    el.querySelector('[data-open]').onclick = () => openMeal(m);
    el.querySelector('[data-add]').onclick = () => openAddFood(m);
  });
}

// 沒有目標、維持體重，或還沒回答健康問題時的說明
function planCard(t) {
  if (!t.reason) return '';
  const [title, text] = PLAN_TEXT[t.reason];
  return `<section class="card plan-card"><b>${title}</b><p>${text}</p>
    ${t.reason === 'unanswered' ? `<p class="plan-q">有下面任何一種情況嗎？</p>
      <ul>${CARE_ITEMS.map(x => `<li>${x}</li>`).join('')}</ul>
      <div class="row2"><button class="btn soft" data-care="no">都沒有</button><button class="btn ghost" data-care="yes">有，或不確定</button></div>
      <small class="muted">只會記下「沒有」或「有／不確定」，不會自動傳出去；如果你存了備份，備份裡也會有這個答案。之後可以到「我的」修改。</small>` : ''}
  </section>`;
}
function bindPlan() {
  $view.querySelector('[data-info]')?.addEventListener('click', openPlanInfo);
  $view.querySelectorAll('.plan-card [data-care]').forEach(b => b.onclick = () => {
    store.setProfile({ care: b.dataset.care });
    toast('已儲存，之後可以到「我的」修改');
    render();
  });
}

function openPlanInfo() {
  openSheet('熱量怎麼算？', `
    <section class="card info-card">
      <p><b>這只是估算值，不能保證準確。</b>就算身體條件差不多，每個人的消耗也可能不同。</p>
      <ol>
        <li>依性別、年齡、身高和體重，用 Mifflin-St Jeor 公式估算身體休息時消耗的熱量。</li>
        <li>再依活動量，估算一天總共消耗多少。活動量選太高，結果也會太高。</li>
        <li><b>想減重：</b>少算 500 大卡，但女性不低於 1,200、男性不低於 1,500。<br><b>已達標或想增重：</b>不會少算。</li>
        <li>食物熱量、蛋白質目標、每餐比例和運動加回，也都只是估算。</li>
      </ol>
    </section>
    <section class="card info-card">
      <b>這些人不要使用 App 的減重目標，請先問醫師或營養師</b>
      <ul><li>未滿 18 歲，或想減重的 65 歲以上長者</li><li>體重過輕</li>${CARE_ITEMS.map(x => `<li>${x}</li>`).join('')}</ul>
    </section>
    <section class="card info-card">
      <p>先記錄 2～4 週，看整體變化，不要只看一兩天。體重沒有變化時，不要馬上再少吃。</p>
      <p><b>如果瘦太快、頭暈、沒力或月經異常，不要繼續少吃，請去看醫師。如果昏倒、胸痛或意識不清，請馬上打 119。</b></p>
    </section>`, { keepPage: ui.tab !== 'today' });
}

// 一餐的完整內容：吃了、修改、刪除、找吃法、記錄
function openMeal(meal) {
  const date = ui.date;
  const draw = () => {
    const items = store.getDay(date)[meal] || [];
    const bm = store.dayTotals(date).byMeal[meal];
    const body = openSheet(`${MEAL_ICON[meal]} ${MEAL_LABEL[meal]}`, `
      <p class="sheet-sub num">${tileAmount(bm, targets().meals?.[meal] ?? null)} 大卡</p>
      <section class="card" style="padding:4px 14px">${items.length ? `<ul class="entries">${items.map(e => entryRow(e)).join('')}</ul>` : '<p class="empty" style="padding:14px 0">還沒有安排</p>'}</section>
      <div class="meal-actions">
        <button class="btn primary" data-suggest>📍 這餐吃什麼？</button>
        <button class="btn soft" data-add>＋ 記錄</button>
      </div>`);
    body.querySelectorAll('[data-eat]').forEach(b => b.onclick = () => { store.markEaten(date, meal, b.dataset.eat); toast('已記成吃了'); draw(); });
    body.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { store.removeEntry(date, meal, b.dataset.del); draw(); });
    body.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => openEditEntry(date, meal, b.dataset.edit));
    body.querySelector('[data-suggest]').onclick = () => openSuggest(meal);
    body.querySelector('[data-add]').onclick = () => openAddFood(meal);
  };
  draw();
}

// ---------- 這餐吃什麼 ----------
let placeCache = null; // { lat, lon, at, places }

function getPosition() {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject({ code: 'unsupported' });
    navigator.geolocation.getCurrentPosition(
      p => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
      err => reject({ code: err.code === 1 ? 'denied' : err.code === 3 ? 'timeout' : 'unavailable' }),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 120000 });
  });
}

// 定位同意只存在這台裝置，不會跟著備份或同步檔帶到別人的手機
const LOC_KEY = CHANNEL.key('locationConsent.v1');
const locConsent = {
  get() { try { return localStorage.getItem(LOC_KEY) === 'yes'; } catch { return false; } },
  set(on) { try { on ? localStorage.setItem(LOC_KEY, 'yes') : localStorage.removeItem(LOC_KEY); } catch { /* 存不了就每次詢問 */ } },
};
const LOC_NOTICE = '為了找附近店家，App 會把大概位置（座標模糊到約 100 公尺）傳給 OpenStreetMap 社群常用的地圖查詢伺服器 overpass-api.de，對方也會看到你的 IP 位址。精確位置只在手機上用來計算距離。飲食、體重和健康資料不會傳送。';

const LOC_MSG = {
  denied: '你沒有允許定位。可以到手機的「設定 › Safari › 位置」打開，或直接選你在哪種地方。',
  timeout: '定位太久沒有回應，先選你在哪種地方吧。',
  unavailable: '目前抓不到位置，先選你在哪種地方吧。',
  unsupported: '這個瀏覽器不支援定位，先選你在哪種地方吧。',
  insecure: '定位需要用 https 網址打開 App，先選你在哪種地方吧。',
  network: '附近店家資料伺服器忙碌或連不上，先選你在哪種地方吧。',
  empty: '附近 1 公里內查不到餐飲店家資料，先選你在哪種地方吧。',
};

function openSuggest(meal) {
  const state = { meal, places: null, reason: null, loading: true };
  const title = `${MEAL_LABEL[meal]}吃什麼？`;

  const budgetPill = () => {
    const b = mealBudget(ui.date, meal);
    if (b == null) return '';
    return b >= 0
      ? `<span class="budget-pill num">這餐還有 ${fmt(b)} 大卡</span>`
      : `<span class="budget-pill over num">這餐已超過 ${fmt(-b)} 大卡</span>`;
  };

  const showList = () => {
    let html = budgetPill();
    if (state.askConsent) {
      html += `<div class="notice">${esc(LOC_NOTICE)}</div>
        <button class="btn primary block" data-consent>同意並使用定位</button>
        <div class="group-title">不使用定位，自己選類型</div>${catGrid()}`;
    } else if (state.loading) {
      html += `<div class="status"><div class="spinner"></div>正在找你附近的店家…</div>`;
    } else if (state.reason) {
      html += `<div class="notice">${esc(LOC_MSG[state.reason])}</div>${catGrid()}
        ${state.reason === 'network' || state.reason === 'timeout' ? `<button class="linkbtn" data-retry>重新定位</button>` : ''}`;
    } else {
      const groups = {};
      for (const p of state.places) (groups[p.category] ||= []).push(p);
      const order = CATEGORIES.map(c => c.id).filter(id => groups[id]);
      order.sort((a, b) => groups[a][0].distance - groups[b][0].distance);
      html += order.map(cid => `
        <div class="group-title">${CATEGORY_BY_ID[cid].icon} ${CATEGORY_BY_ID[cid].label}</div>
        ${groups[cid].slice(0, 4).map(p => `
          <button class="place" data-place="${esc(p.id)}">
            <span class="ico">${CATEGORY_BY_ID[p.category].icon}</span>
            <span><div class="pname">${esc(p.name)}</div>
            <div class="pmeta num">${p.distance} 公尺${p.brand ? ' · ' + esc(p.brand) : ''}</div></span>
            <span class="chev">›</span>
          </button>`).join('')}`).join('');
      html += `<div class="group-title">或自己選類型</div>${catGrid()}`;
    }
    const body = openSheet(title, html);
    body.querySelector('[data-consent]')?.addEventListener('click', () => { locConsent.set(true); state.askConsent = false; locate(); });
    body.querySelector('[data-retry]')?.addEventListener('click', () => { placeCache = null; locate(); });
    body.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => showCombos(b.dataset.cat, null));
    body.querySelectorAll('[data-place]').forEach(b => b.onclick = () => {
      const p = state.places.find(x => x.id === b.dataset.place);
      showCombos(p.category, p);
    });
  };

  const catGrid = () => `<div class="cats">${CATEGORIES.map(c =>
    `<button class="cat" data-cat="${c.id}"><span class="ci">${c.icon}</span>${c.label}</button>`).join('')}</div>`;

  const showCombos = (cid, place) => {
    const budget = mealBudget(ui.date, meal);
    const combos = suggestForMeal(cid, budget, catalog.combos);
    const cat = CATEGORY_BY_ID[cid];
    const head = place
      ? `<div class="card" style="padding:12px 14px"><b>${esc(place.name)}</b>
           <div class="small muted num">${cat.icon} ${cat.label} · ${place.distance} 公尺</div>
           <a class="linkbtn" style="display:inline-block;text-decoration:none" target="_blank" rel="noopener noreferrer"
              href="https://maps.apple.com/?q=${encodeURIComponent(place.name)}&ll=${Number(place.lat)},${Number(place.lon)}">在地圖開啟 ›</a></div>`
      : `<div class="group-title">${cat.icon} ${cat.label}的建議吃法</div>`;
    const html = budgetPill() + head + combos.map((c, i) => `
      <div class="combo ${c.fits ? '' : 'miss'}">
        <div class="combo-head"><b>${esc(c.name)}</b><span class="num">${fmt(c.kcal)} 大卡</span></div>
        <div class="items">${c.items.map(esc).join('、')}<br><span class="small">蛋白質約 ${c.protein} g</span>
          ${c.fits ? '' : ' <span class="tag-over">超過這餐預算</span>'}</div>
        <div class="combo-actions">
          <button class="btn ghost" data-plan="${i}">加入計畫</button>
          <button class="btn primary" data-ate="${i}">記成已吃</button>
        </div>
      </div>`).join('') + `<p class="note">熱量為估計值，實際依店家份量而定</p>`;
    const body = openSheet(place ? '推薦吃法' : `${cat.label}`, html, { onBack: showList });
    const label = c => place ? `${c.name}（${place.name}）` : c.name;
    const add = (i, status) => {
      const c = combos[i];
      store.addEntry(ui.date, meal, { name: label(c), kcal: c.kcal, protein: c.protein, status });
      closeSheet();
      toast(status === 'planned' ? `已加入${MEAL_LABEL[meal]}計畫` : `已記錄${MEAL_LABEL[meal]}`);
    };
    body.querySelectorAll('[data-plan]').forEach(b => b.onclick = () => add(+b.dataset.plan, 'planned'));
    body.querySelectorAll('[data-ate]').forEach(b => b.onclick = () => add(+b.dataset.ate, 'eaten'));
  };

  const locate = async () => {
    state.loading = true; state.reason = null; showList();
    if (!window.isSecureContext) { state.loading = false; state.reason = 'insecure'; return showList(); }
    let pos;
    try { pos = await getPosition(); }
    catch (e) { state.loading = false; state.reason = e.code; return showList(); }
    if (placeCache && Date.now() - placeCache.at < 10 * 60 * 1000 && distanceM(pos.lat, pos.lon, placeCache.lat, placeCache.lon) < 150) {
      state.places = placeCache.places;
    } else {
      try {
        state.places = await fetchNearby(pos.lat, pos.lon);
        placeCache = { ...pos, at: Date.now(), places: state.places };
      } catch { state.loading = false; state.reason = 'network'; return showList(); }
    }
    state.loading = false;
    if (!state.places.length) state.reason = 'empty';
    if ($sheetRoot.firstElementChild) showList(); // 使用者可能已關閉面板
  };
  if (locConsent.get()) locate();
  else { state.loading = false; state.askConsent = true; showList(); }
}

// ---------- 記錄食物 ----------
function openAddFood(meal, presetStatus) {
  const isFuture = ui.date > todayKey();
  const s = { meal, q: '', portion: 1, status: presetStatus || (isFuture ? 'planned' : 'eaten'), custom: false };

  const body = openSheet('記錄食物', `
    <div class="sticky-tools">
      <div class="seg" style="margin-bottom:8px" data-group="meal">
        ${MEALS.map(m => `<button data-v="${m}" class="${s.meal === m ? 'on' : ''}">${MEAL_LABEL[m]}</button>`).join('')}
      </div>
      <div class="row2" style="margin-bottom:8px">
        <div class="seg" data-group="status">
          <button data-v="eaten" class="${s.status === 'eaten' ? 'on' : ''}">已吃</button>
          <button data-v="planned" class="${s.status === 'planned' ? 'on' : ''}">計畫</button>
        </div>
        <div class="seg" data-group="portion">${[0.5, 1, 1.5, 2].map(p => `<button data-v="${p}" class="${s.portion === p ? 'on' : ''}">×${p}</button>`).join('')}</div>
      </div>
      <input class="input" type="search" placeholder="搜尋食物，例如：雞胸、便當、豆漿" data-q enterkeyhint="search" autocomplete="off">
    </div>
    <div data-results></div>`);
  const $results = body.querySelector('[data-results]');
  const qi = body.querySelector('[data-q]');

  // 只重畫結果區，輸入框不動，注音輸入才不會被打斷
  const drawResults = () => {
    const st = store.getState();
    const all = searchFoods(s.q, st.customFoods, catalog.foods);
    const recent = s.q ? [] : st.recent.map(n => all.find(f => f.name === n)).filter(Boolean);
    const rest = all.filter(f => !recent.includes(f)).slice(0, 60);
    const row = f => `
      <div class="food">
        <div class="fname"><div>${esc(f.name)}</div><div class="fmeta num">${esc(f.unit)} · ${fmt(f.kcal * s.portion)} 大卡 · 蛋白質 ${fmt(f.protein * s.portion)} g</div></div>
        <button class="food-add" data-food="${esc(f.id)}">加入</button>
      </div>`;
    $results.innerHTML = `
      ${recent.length ? `<div class="group-title">最近吃過</div><div class="card" style="padding:4px 14px">${recent.map(row).join('')}</div>` : ''}
      ${rest.length ? `<div class="group-title">${s.q ? '搜尋結果' : '常見食物'}</div><div class="card" style="padding:4px 14px">${rest.map(row).join('')}</div>`
        : (recent.length ? '' : `<p class="empty" style="text-align:center">找不到「${esc(s.q)}」，可以自己新增</p>`)}
      <div class="group-title">找不到想要的？</div>
      ${s.custom ? `
        <div class="card">
          <label class="field"><span>名稱</span><input class="input" data-cname value="${esc(s.q)}" maxlength="40"></label>
          <div class="row2">
            <label class="field"><span>熱量（大卡）</span><input class="input" data-ckcal type="number" inputmode="numeric" min="0"></label>
            <label class="field"><span>蛋白質 g（可不填）</span><input class="input" data-cprot type="number" inputmode="numeric" min="0"></label>
          </div>
          <div class="err" data-cerr hidden></div>
          <button class="btn primary block" data-csave>新增並加入</button>
        </div>`
      : `<button class="btn ghost block" data-custom>＋ 自訂食物</button>`}`;
    $results.querySelectorAll('[data-food]').forEach(b => b.onclick = () => {
      const f = all.find(x => x.id === b.dataset.food);
      const name = s.portion === 1 ? f.name : `${f.name} ×${s.portion}`;
      store.addEntry(ui.date, s.meal, { name, kcal: f.kcal * s.portion, protein: f.protein * s.portion, status: s.status });
      toast(`已加入${MEAL_LABEL[s.meal]}：${f.name}`);
      b.textContent = '✓'; b.disabled = true;
    });
    $results.querySelector('[data-custom]')?.addEventListener('click', () => { s.custom = true; drawResults(); });
    $results.querySelector('[data-csave]')?.addEventListener('click', () => {
      const name = $results.querySelector('[data-cname]').value.trim();
      const kcal = Number($results.querySelector('[data-ckcal]').value);
      const prot = Number($results.querySelector('[data-cprot]').value || 0);
      const err = $results.querySelector('[data-cerr]');
      if (!name || !(kcal > 0) || kcal > 5000) { err.hidden = false; err.textContent = '請填名稱和 1～5000 之間的熱量'; return; }
      const f = store.addCustomFood({ name, kcal, protein: prot });
      store.addEntry(ui.date, s.meal, { name: f.name, kcal: f.kcal * s.portion, protein: f.protein * s.portion, status: s.status });
      s.custom = false; s.q = ''; qi.value = '';
      toast(`已新增並加入：${f.name}`);
      drawResults();
    });
  };

  body.querySelectorAll('[data-group]').forEach(g => g.querySelectorAll('button').forEach(b => b.onclick = () => {
    g.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
    const v = b.dataset.v;
    if (g.dataset.group === 'meal') s.meal = v;
    else if (g.dataset.group === 'status') s.status = v;
    else { s.portion = Number(v); drawResults(); }
  }));
  let composing = false;
  qi.addEventListener('compositionstart', () => { composing = true; });
  qi.addEventListener('compositionend', () => { composing = false; s.q = qi.value; drawResults(); });
  qi.addEventListener('input', () => { if (!composing) { s.q = qi.value; drawResults(); } });
  drawResults();
}

// ---------- 記錄分頁（當天清單＋快速加入）----------
function renderLog() {
  const date = ui.date;
  const day = store.getDay(date);
  const tot = store.dayTotals(date);
  const used = MEALS.filter(m => (day[m] || []).length);
  $view.innerHTML = `
    <div class="topbar"><h1>飲食記錄</h1>${dateNav(date)}</div>
    <section class="card kpis">
      <div><b class="num">${fmt(tot.eatenKcal)}</b><span>已吃大卡</span></div>
      <div><b class="num">${fmt(tot.plannedKcal)}</b><span>計畫大卡</span></div>
      ${dayGoal(date).goal == null ? `<div><b class="num">${fmt(tot.eatenProtein)}</b><span>蛋白質（g）</span></div>`
        : `<div><b class="num">${fmt(dayGoal(date).goal - tot.eatenKcal)}</b><span>剩餘大卡</span></div>`}
    </section>
    <button class="btn cta block" data-addnow style="margin-bottom:16px">＋ 記錄食物</button>
    ${used.length ? used.map(m => `
      <section class="log-meal meal-${m}">
        <div class="log-head"><span>${MEAL_ICON[m]} <b>${MEAL_LABEL[m]}</b></span><span class="num">已吃 ${fmt(tot.byMeal[m].eatenKcal)} 大卡</span></div>
        <ul class="entries">${day[m].map(e => entryRow(e, `data-m="${m}"`)).join('')}</ul>
      </section>`).join('')
    : `<div class="blank"><span>🍽️</span><p>這天還沒有任何記錄</p></div>`}`;
  bindDateNav();
  $view.querySelector('[data-addnow]').onclick = () => openAddFood(defaultMealNow());
  $view.querySelectorAll('[data-eat]').forEach(b => b.onclick = () => { store.markEaten(date, b.dataset.m, b.dataset.eat); render(); });
  $view.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { store.removeEntry(date, b.dataset.m, b.dataset.del); render(); });
  $view.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => openEditEntry(date, b.dataset.m, b.dataset.edit));
}

// ---------- 修改單筆記錄 ----------
function openEditEntry(date, meal, id) {
  const e = (store.getDay(date)[meal] || []).find(x => x.id === id);
  if (!e) return;
  const body = openSheet('修改記錄', `
    <div class="card">
      <label class="field"><span>名稱</span><input class="input" data-ename value="${esc(e.name)}" maxlength="60"></label>
      <div class="row2">
        <label class="field"><span>熱量（大卡）</span><input class="input num" data-ekcal type="number" inputmode="numeric" min="0" value="${esc(e.kcal)}"></label>
        <label class="field"><span>蛋白質（g）</span><input class="input num" data-eprot type="number" inputmode="numeric" min="0" value="${esc(e.protein)}"></label>
      </div>
      <div class="field"><span>餐別</span>
        <div class="seg" data-emeal>${MEALS.map(m => `<button data-v="${m}" class="${m === meal ? 'on' : ''}">${MEAL_LABEL[m]}</button>`).join('')}</div></div>
      <div class="field"><span>狀態</span>
        <div class="seg" data-estatus>
          <button data-v="eaten" class="${e.status === 'eaten' ? 'on' : ''}">已吃</button>
          <button data-v="planned" class="${e.status === 'planned' ? 'on' : ''}">計畫</button>
        </div></div>
      <div class="err" data-eerr hidden></div>
      <div class="row2">
        <button class="btn danger" data-edel>刪除</button>
        <button class="btn primary" data-esave>儲存</button>
      </div>
    </div>`);
  let newMeal = meal, status = e.status;
  const seg = (sel, set) => body.querySelectorAll(sel + ' button').forEach(b => b.onclick = () => {
    body.querySelectorAll(sel + ' button').forEach(x => x.classList.toggle('on', x === b)); set(b.dataset.v);
  });
  seg('[data-emeal]', v => newMeal = v);
  seg('[data-estatus]', v => status = v);
  body.querySelector('[data-edel]').onclick = () => { store.removeEntry(date, meal, id); closeSheet(); toast('已刪除'); };
  body.querySelector('[data-esave]').onclick = () => {
    const name = body.querySelector('[data-ename]').value.trim();
    const kcal = Number(body.querySelector('[data-ekcal]').value);
    const protein = Number(body.querySelector('[data-eprot]').value || 0);
    const err = body.querySelector('[data-eerr]');
    if (!name || !(kcal >= 0) || kcal > 5000) { err.hidden = false; err.textContent = '請填名稱和 0～5000 之間的熱量'; return; }
    if (newMeal === meal) {
      store.updateEntry(date, meal, id, { name, kcal, protein, status });
    } else {
      store.removeEntry(date, meal, id);
      store.addEntry(date, newMeal, { name, kcal, protein, status });
    }
    closeSheet();
    toast('已更新');
  };
}

// ---------- 體重 ----------
function weightChart(weights, goal) {
  const pts = weights.slice(-30);
  if (pts.length < 2) return `<p class="empty" style="text-align:center">記錄兩天以上就會出現趨勢圖</p>`;
  const W = 320, H = 190, L = 34, R = 10, T = 12, B = 24;
  const vals = pts.map(p => p.kg).concat(goal ?? []);
  let min = Math.floor(Math.min(...vals) - 1), max = Math.ceil(Math.max(...vals) + 1);
  const x = i => L + (W - L - R) * i / (pts.length - 1);
  const y = v => T + (H - T - B) * (max - v) / (max - min);
  const ticks = [min, (min + max) / 2, max];
  const md = d => d.slice(5).replace('-', '/');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="體重趨勢圖">
    ${ticks.map(v => `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v.toFixed(0)}</text>`).join('')}
    ${goal == null ? '' : `<line class="goal" x1="${L}" x2="${W - R}" y1="${y(goal)}" y2="${y(goal)}"/>`}
    <polyline class="line" points="${pts.map((p, i) => `${x(i)},${y(p.kg)}`).join(' ')}"/>
    ${pts.map((p, i) => `<circle class="pt" cx="${x(i)}" cy="${y(p.kg)}" r="3.5"/>`).join('')}
    <text x="${L}" y="${H - 6}">${md(pts[0].date)}</text>
    <text x="${W - R}" y="${H - 6}" text-anchor="end">${md(pts[pts.length - 1].date)}</text>
  </svg>`;
}

function renderWeight() {
  const st = store.getState();
  const p = st.profile;
  const ws = st.weights;
  const today = todayKey();
  const todayW = ws.find(w => w.date === today);
  const first = ws[0]?.kg ?? p.weightKg;
  const cur = p.weightKg;
  const t = targets();
  const showGoal = t.mode !== 'none'; // 不適合減重的人，不顯示目標和差距
  const toGo = Math.round(Math.abs(cur - p.goalWeightKg) * 10) / 10;
  $view.innerHTML = `
    <div class="topbar"><h1>體重</h1></div>
    <section class="hero weight-hero">
      <div class="hero-lbl">目前體重</div>
      <div class="hero-row">
        <div><span class="hero-num num">${esc(cur)}</span> 公斤</div>
        ${showGoal ? `<div class="hero-side num">目標 ${esc(p.goalWeightKg)}<br>${t.reason === 'reached' ? '已達成 🎉' : `還差 ${toGo}`}</div>` : ''}
      </div>
      ${ws.length && showGoal ? `<p class="hero-note">從 ${esc(first)} 公斤開始，變化 <b class="num">${(Math.round((cur - first) * 10) / 10).toFixed(1)}</b> 公斤</p>` : ''}
    </section>
    <section class="card">
      <label class="field" style="margin:0"><span>今天的體重（公斤）</span>
        <div class="row2" style="grid-template-columns:1fr auto">
          <input class="input num" data-w type="number" inputmode="decimal" step="0.1" min="20" max="300" value="${esc(todayW ? todayW.kg : '')}" placeholder="${esc(cur)}">
          <button class="btn primary" data-wsave>${todayW ? '更新' : '記錄'}</button>
        </div>
      </label>
      <div class="err" data-werr hidden></div>
    </section>
    <section class="card">${weightChart(ws, showGoal ? p.goalWeightKg : null)}</section>
    ${ws.length ? `<div class="group-title">歷史記錄</div><section class="card" style="padding:4px 14px"><ul class="wlist">
      ${ws.slice().reverse().slice(0, 30).map(w => `<li><span>${esc(dateLabel(w.date))}</span><b class="num">${esc(w.kg)} 公斤</b></li>`).join('')}
    </ul></section>` : ''}
    ${showGoal ? '<p class="note">體重更新後，熱量估算值會自動重新計算</p>' : ''}`;
  $view.querySelector('[data-wsave]').onclick = () => {
    const v = Number($view.querySelector('[data-w]').value);
    const err = $view.querySelector('[data-werr]');
    if (!(v >= 20 && v <= 300)) { err.hidden = false; err.textContent = '請輸入 20～300 之間的體重'; return; }
    store.addWeight(today, v);
    const next = targets();
    toast(`已記錄 ${v} 公斤${next.dailyKcal == null ? '' : `，每日估算約 ${fmt(next.dailyKcal)} 大卡`}`);
    render();
  };
}

// ---------- 設定 / 初次設定 ----------
const ACT_LABEL = { sedentary: '久坐（辦公室、少運動）', light: '輕度（每週運動 1–3 天）', moderate: '中度（每週運動 3–5 天）', active: '高度（每天運動或勞力工作）' };

function renderSetup(first) {
  const p = store.getState().profile || {};
  const ratio = p.mealRatio || DEFAULT_RATIO;
  const v = k => esc(p[k] ?? '');
  $view.innerHTML = `
    ${first ? `<div class="welcome"><h1>歡迎使用${CHANNEL.appName} 🥗</h1>
      <p>先填一些基本資料，我會先看看適不適合使用熱量估算。</p></div>
      ${isStandalone() ? '' : `<button type="button" class="install-link" data-install>
        <span class="install-ico">📲</span><span><b>建議先加入主畫面，再填資料</b><br><span class="small muted">按這裡看教學，之後就能像 App 一樣打開</span></span><span class="chev">›</span></button>`}`
      : `<div class="topbar"><h1>我的設定</h1></div>`}
    <form class="card" data-form novalidate>
      <label class="field"><span>綽號或名字（可以不填）</span>
        <input class="input" name="nickname" type="text" maxlength="${NICKNAME_MAX}" autocomplete="off" value="${v('nickname')}" placeholder="想讓 App 怎麼叫你？">
        <small class="muted">只會顯示在你的 App，不會自動傳給管理員。建議不要填全名；如果你存了備份，備份裡也會有這個名字。</small></label>
      <div class="field"><span>性別</span>
        <div class="seg" data-sex>
          <button type="button" data-v="female" class="${p.sex === 'female' ? 'on' : ''}">女性</button>
          <button type="button" data-v="male" class="${p.sex === 'male' ? 'on' : ''}">男性</button>
        </div></div>
      <div class="row2">
        <label class="field"><span>年齡</span><input class="input num" name="age" type="number" inputmode="numeric" min="12" max="100" value="${v('age')}"></label>
        <label class="field"><span>身高（公分）</span><input class="input num" name="heightCm" type="number" inputmode="decimal" min="120" max="230" value="${v('heightCm')}"></label>
      </div>
      <div class="row2">
        <label class="field"><span>目前體重（公斤）</span><input class="input num" name="weightKg" type="number" inputmode="decimal" step="0.1" min="30" max="300" value="${v('weightKg')}"></label>
        <label class="field" data-adult><span>目標體重（公斤）</span><input class="input num" name="goalWeightKg" type="number" inputmode="decimal" step="0.1" min="30" max="300" value="${v('goalWeightKg')}"></label>
      </div>
      <label class="field"><span>平常活動量</span>
        <select class="input" name="activity">
          <option value="" disabled ${p.activity ? '' : 'selected'}>請選擇</option>
          ${Object.entries(ACT_LABEL).map(([k, l]) => `<option value="${k}" ${p.activity === k ? 'selected' : ''}>${l}</option>`).join('')}
        </select></label>
      <div class="field" data-adult><span>有下面任何一種情況嗎？</span>
        <ul class="care-list">${CARE_ITEMS.map(x => `<li>${x}</li>`).join('')}</ul>
        <div class="seg" data-careseg>
          <button type="button" data-v="no" class="${p.care === 'no' ? 'on' : ''}">都沒有</button>
          <button type="button" data-v="yes" class="${p.care === 'yes' ? 'on' : ''}">有，或不確定</button>
        </div>
        <small class="muted">只會記下「沒有」或「有／不確定」，不會自動傳出去；如果你存了備份，備份裡也會有這個答案。</small></div>
      <div class="field"><span>每餐熱量比例（%）</span>
        <div class="row4">${MEALS.map(m => `<label class="field" style="margin:0"><span class="small">${MEAL_LABEL[m]}</span>
          <input class="input num" name="r_${m}" type="number" inputmode="numeric" min="0" max="100" value="${Math.round(ratio[m] * 100)}"></label>`).join('')}</div>
      </div>
      <div class="target-preview" data-preview></div>
      <button type="button" class="linkbtn" data-info>熱量怎麼算？哪些人不適合？›</button>
      <div class="err" data-err hidden></div>
      <button class="btn primary block" type="submit">${first ? '開始使用' : '儲存設定'}</button>
    </form>
    ${first ? `
      <div class="section-title">已經有 iCloud 資料了？</div>
      <section class="card">${syncSectionHTML(true)}</section>` : `
      <div class="section-title">公告</div>
      <section class="card"><button class="btn ghost block" data-board>📢 查看公告欄</button></section>
      <div class="section-title">iCloud 同步</div>
      <section class="card">${syncSectionHTML(false)}</section>
      <div class="section-title">Apple Watch／健康資料</div>
      <section class="card">${healthSectionHTML()}</section>
      <div class="section-title">儲存空間</div>
      <section class="card">${storageSectionHTML()}</section>
      <div class="section-title">位置隱私</div>
      <section class="card">
        <p class="small muted" style="margin:0 0 10px">${esc(LOC_NOTICE)}</p>
        <button class="btn ghost block" data-locoff ${locConsent.get() ? '' : 'disabled'}>${locConsent.get() ? '停止使用定位' : '目前沒有使用定位'}</button>
      </section>
      <div class="section-title">其他</div>
      <section class="card btn-list">
        <button class="btn danger block" data-clear>清除這台裝置上的資料</button>
      </section>
      <p class="note">飲控小幫手的建議僅供參考，不能取代醫師或營養師的專業意見</p>`}`;
  bindSync($view);
  bindHealth($view);
  bindPlan();
  $view.querySelector('[data-install]')?.addEventListener('click', openInstallGuide);
  $view.querySelector('[data-board]')?.addEventListener('click', openBoard);
  $view.querySelector('[data-locoff]')?.addEventListener('click', () => {
    locConsent.set(false); placeCache = null; toast('已停止使用定位，下次會先詢問你'); render();
  });
  $view.querySelector('[data-foodclean]')?.addEventListener('click', openFoodCleaner);

  const form = $view.querySelector('[data-form]');
  let sex = p.sex, care = p.care;
  const read = () => {
    const fd = new FormData(form);
    const n = k => Number(fd.get(k));
    const mealRatio = Object.fromEntries(MEALS.map(m => [m, n('r_' + m) / 100]));
    const minor = n('age') > 0 && n('age') < ADULT_AGE;
    return { nickname: cleanNickname(fd.get('nickname')), sex, care: minor ? p.care : care, age: n('age'), heightCm: n('heightCm'), weightKg: n('weightKg'),
      goalWeightKg: minor ? p.goalWeightKg || n('weightKg') : n('goalWeightKg'), activity: fd.get('activity'), mealRatio };
  };
  const validate = d => {
    if (!d.sex) return '請選擇性別';
    if (!(d.age >= 12 && d.age <= 100)) return '年齡請填 12～100';
    if (!(d.heightCm >= 120 && d.heightCm <= 230)) return '身高請填 120～230 公分';
    if (!(d.weightKg >= 30 && d.weightKg <= 300)) return '體重請填 30～300 公斤';
    if (!(d.goalWeightKg >= 30 && d.goalWeightKg <= 300)) return '目標體重請填 30～300 公斤';
    if (!d.activity) return '請選擇活動量';
    if (d.age >= ADULT_AGE && !d.care) return '請回答健康問題';
    const sum = Math.round(MEALS.reduce((a, m) => a + d.mealRatio[m] * 100, 0));
    if (sum !== 100) return `每餐比例加起來要是 100%（目前 ${sum}%）`;
    return null;
  };
  const preview = () => {
    const d = read();
    const el = $view.querySelector('[data-preview]');
    form.querySelectorAll('[data-adult]').forEach(x => { x.hidden = d.age > 0 && d.age < ADULT_AGE; });
    if (validate(d)) { el.innerHTML = '填完資料後，這裡會顯示適不適合使用熱量估算'; return; }
    const t = calcTargets(d);
    const why = t.reason ? `<strong>${PLAN_TEXT[t.reason][0]}</strong><br><span class="small">${PLAN_TEXT[t.reason][1]}</span>` : '';
    if (t.dailyKcal == null) { el.innerHTML = why; return; }
    el.innerHTML = `${why ? why + '<br>' : ''}${t.mode === 'maintain' ? '維持體重約' : '每日目標約'} <b class="num">${fmt(t.dailyKcal)}</b> 大卡 · 蛋白質約 ${t.protein} g<br>
      <span class="small muted num">估計每日消耗約 ${fmt(t.tdee)} 大卡${t.mode === 'lose' ? `，少算約 ${fmt(t.tdee - t.dailyKcal)} 大卡` : ''}</span><br>
      <span class="small muted num">${MEALS.map(m => `${MEAL_LABEL[m]} ${t.meals[m]}`).join(' · ')}</span>`;
  };
  form.querySelectorAll('[data-sex] button').forEach(b => b.onclick = () => {
    sex = b.dataset.v;
    form.querySelectorAll('[data-sex] button').forEach(x => x.classList.toggle('on', x === b));
    preview();
  });
  form.querySelectorAll('[data-careseg] button').forEach(b => b.onclick = () => {
    care = b.dataset.v;
    form.querySelectorAll('[data-careseg] button').forEach(x => x.classList.toggle('on', x === b));
    preview();
  });
  form.addEventListener('input', preview);
  preview();
  form.onsubmit = e => {
    e.preventDefault();
    const d = read();
    const msg = validate(d);
    const err = $view.querySelector('[data-err]');
    if (msg) { err.hidden = false; err.textContent = msg; return; }
    const wasFirst = first;
    const oldW = p.weightKg;
    store.setProfile(d);
    if (wasFirst || d.weightKg !== oldW) store.addWeight(todayKey(), d.weightKg);
    if (wasFirst) ui.tab = 'today';
    toast(wasFirst ? '設定完成！開始規劃今天的飲食吧' : '已儲存');
    window.scrollTo(0, 0);
    render();
  };

  $view.querySelector('[data-clear]')?.addEventListener('click', () => {
    if (confirm('確定要清除這台裝置上的所有資料嗎？iCloud 裡的檔案不會被刪除。')) { store.clearAll(); locConsent.set(false); placeCache = null; ui.tab = 'today'; render(); }
  });
}

// ---------- iCloud 同步 ----------
const sync = { handle: null, status: 'none', busy: false }; // status: none | linked | needs-permission | error
const fmtTime = iso => {
  if (!iso) return '還沒存過';
  const d = new Date(iso);
  const key = todayKey(d);
  const hm = d.toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false });
  return `${key === todayKey() ? '今天' : dateLabel(key)} ${hm}`;
};

const SYNC_HELP = `
  ${CHANNEL.beta ? '<p class="small muted" style="margin:10px 0 0">測試版會存成不同檔名，也不會自動存檔。第一次可以讀取正式版的資料檔來試用，只會複製一份，不會改到正式版。</p>' : ''}
  <details class="help">
    <summary>同步規則說明</summary>
    <ol>
      <li><b>以最後存的那一份為準。</b>手機和電腦不會自動合併，後存的會蓋掉先存的。</li>
      <li><b>手機記錄完：</b>按「存到 iCloud」→「儲存到檔案」→ 選 <b>iCloud 雲碟 › 飲控小幫手</b> → 如果問要不要取代，選<b>「取代」</b>。</li>
      <li><b>要在電腦上看或修改之前：</b>先按「重新讀取」，拿到手機最新存的資料。</li>
      <li><b>電腦上改完：</b>會自動存回 iCloud，不用另外存檔。</li>
      <li><b>回到手機繼續用之前：</b>按「從 iCloud 讀取」，選 <b>${CHANNEL.fileName}</b>。</li>
      <li><b>同一段時間只在一邊改。</b>兩邊都改了還沒同步，就會有一邊的修改不見。</li>
      <li>檔名請維持 <b>${CHANNEL.fileName}</b>。如果檔名後面多了「 2」，代表存檔時沒有選「取代」，請刪掉舊的、把新的改回原名。</li>
      <li>電腦請用 <b>Chrome</b> 打開，才能直接連結 iCloud 檔案並自動存檔。</li>
    </ol>
  </details>`;

function syncSectionHTML(first) {
  const meta = store.getState().meta;
  const unsynced = store.hasUnsyncedChanges();
  if (fs.canLinkFile()) {
    // 電腦版
    if (sync.status === 'linked') return `
      <p class="sync-state ok">✓ 已連結 <b>${esc(sync.handle.name)}</b>，修改會自動存回 iCloud</p>
      <p class="small muted" style="margin:0 0 10px">上次存檔：${esc(fmtTime(meta.savedAt))}</p>
      <div class="btn-list">
        <button class="btn ghost block" data-sync="reload">重新讀取（拿手機最新的資料）</button>
        <button class="btn ghost block" data-sync="unlink">取消連結</button>
      </div>${SYNC_HELP}`;
    if (sync.status === 'needs-permission') return `
      <p class="sync-state warn">需要你同意，才能繼續讀寫 <b>${esc(sync.handle.name)}</b></p>
      <div class="btn-list"><button class="btn primary block" data-sync="grant">允許讀寫並載入</button>
      <button class="btn ghost block" data-sync="unlink">改連結別的檔案</button></div>${SYNC_HELP}`;
    return `
      ${sync.status === 'error' ? '<p class="sync-state warn">剛剛讀寫檔案失敗，請重新連結</p>' : ''}
      <p class="small muted" style="margin:0 0 10px">${first ? '如果手機上已經在用，選 iCloud 雲碟 › 飲控小幫手 裡的檔案，就能直接載入。' : '連結 iCloud 雲碟 › 飲控小幫手 裡的資料檔，之後的修改會自動存回去。'}</p>
      <div class="btn-list">
        <button class="btn primary block" data-sync="open">開啟 iCloud 裡的資料檔</button>
        ${first ? '' : '<button class="btn ghost block" data-sync="create">在 iCloud 建立新資料檔</button>'}
      </div>${SYNC_HELP}`;
  }
  // 手機版
  return `
    ${first ? '' : `<p class="sync-state ${unsynced ? 'warn' : 'ok'}">${unsynced ? '有新的記錄還沒存到 iCloud' : '✓ 所有記錄都已存到 iCloud'}</p>
    <p class="small muted" style="margin:0 0 10px">上次存到 iCloud：${esc(fmtTime(meta.savedAt))}</p>`}
    <div class="btn-list">
      ${first ? '' : '<button class="btn primary block" data-sync="share">存到 iCloud</button>'}
      <label class="btn ${first ? 'primary' : 'ghost'} block">從 iCloud 讀取<input type="file" accept="application/json,.json" data-sync-file hidden></label>
    </div>${SYNC_HELP}`;
}

function loadFromText(text, source) {
  const r = store.importJSON(text);
  if (!r.ok) { toast(r.error); return false; }
  if (isProfileComplete(store.getState().profile)) ui.tab = ui.tab === 'settings' ? 'settings' : 'today';
  toast(`已從${source}載入資料`);
  render();
  return true;
}

function bindSync(root) {
  root.querySelectorAll('[data-sync]').forEach(b => b.onclick = async () => {
    const act = b.dataset.sync;
    try {
      if (act === 'share') {
        const file = new File([store.exportJSON()], fs.FILE_NAME, { type: 'application/json' });
        if (navigator.canShare?.({ files: [file] })) {
          await navigator.share({ files: [file] });
        } else {
          const a = document.createElement('a');
          a.href = URL.createObjectURL(file); a.download = fs.FILE_NAME; a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        }
        store.markSynced();
        toast('已存檔，記得選 iCloud 雲碟 › 飲控小幫手');
        render();
      } else if (act === 'open' || act === 'create') {
        const h = act === 'open' ? await fs.pickExisting() : await fs.pickNew();
        if (act === 'open') {
          if (!loadFromText(await fs.readText(h), 'iCloud 檔案')) { await fs.forgetHandle(); sync.handle = null; sync.status = 'none'; return render(); }
          sync.handle = h; sync.status = 'linked';
        } else {
          sync.handle = h; sync.status = 'linked';
          await fs.writeText(h, store.exportJSON()); store.markSynced(); toast('已建立資料檔'); }
        render();
      } else if (act === 'grant') {
        if ((await fs.permission(sync.handle, true)) === 'granted') {
          sync.status = loadFromText(await fs.readText(sync.handle), 'iCloud 檔案') ? 'linked' : 'error';
        }
        render();
      } else if (act === 'reload') {
        if (store.hasUnsyncedChanges() && !confirm('這台電腦上有還沒存回檔案的修改，重新讀取會蓋掉它們。要繼續嗎？')) return;
        if (!loadFromText(await fs.readText(sync.handle), 'iCloud 檔案')) { sync.status = 'error'; render(); } // 停止自動存檔，避免蓋掉檔案
      } else if (act === 'unlink') {
        await fs.forgetHandle();
        sync.handle = null; sync.status = 'none';
        render();
      }
    } catch (e) {
      if (e?.name === 'AbortError') return; // 使用者取消
      sync.status = sync.handle ? 'error' : 'none';
      toast('檔案讀寫失敗：' + (e?.message || '未知錯誤'));
      render();
    }
  });
  const fileInput = root.querySelector('[data-sync-file]');
  if (fileInput) fileInput.onchange = async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    if (store.hasUnsyncedChanges() && isProfileComplete(store.getState().profile) &&
        !confirm('手機上有還沒存到 iCloud 的新記錄，讀取後會被檔案內容蓋掉。要繼續嗎？')) return;
    loadFromText(await f.text(), ' iCloud ');
  };
}

// ---------- 健康資料 ----------
const healthTimes = () => normTimes(store.getPref('healthTimes', DEFAULT_TIMES));

function healthSectionHTML() {
  const times = healthTimes();
  const last = store.getPref('healthReadAt', null);
  const h = store.getHealth(todayKey());
  const n = store.healthDates().length;
  return `
    <div class="field"><span>每天同步時間（捷徑自動執行的時間）</span>
      <div class="times">
        ${times.map((t, i) => `<div class="time-row">
          <input class="input num" type="time" data-htime="${i}" value="${esc(t)}">
          <button class="icon-btn" data-hdel="${i}" aria-label="移除這個時間" ${times.length <= 1 ? 'disabled' : ''}>${ICON.x}</button>
        </div>`).join('')}
        ${times.length < 6 ? '<button class="btn ghost" data-hadd>＋ 新增時間</button>' : ''}
      </div></div>
    <p class="small muted" style="margin:0 0 10px">${h ? `今天：活動 ${esc(h.activeKcal ?? '–')} 大卡 · ${esc(h.steps ?? '–')} 步${h.weightKg ? ` · ${esc(h.weightKg)} 公斤` : ''}` : '今天還沒讀取健康資料'}${last ? `<br>上次讀取：${esc(fmtTime(last))}` : ''}</p>
    <div class="btn-list">
      <label class="btn primary block">讀取健康資料<input type="file" accept="application/json,.json,text/plain" data-hfile hidden></label>
      <button class="btn ghost block" data-hmanage ${n ? '' : 'disabled'}>刪除健康資料${n ? `（已存 ${n} 天）` : ''}</button>
    </div>
    <details class="help">
      <summary>運動熱量怎麼加回？</summary>
      <ol>
        <li>你設定的活動量已經算進一部分日常活動，只有 Apple Watch 記錄的活動消耗<b>超過這部分</b>才加回。</li>
        <li>超過的部分只加回<b>一半</b>，因為手錶常高估消耗。</li>
        <li>健康資料裡有體重的話，會自動記到「體重」分頁。</li>
      </ol>
    </details>
    <details class="help">
      <summary>捷徑設定與儲存空間說明</summary>
      <ol>
        <li>捷徑「同步健康資料」會讀取今天的活動能量、步數和最新體重，存成 <b>iCloud 雲碟 › 飲控小幫手 › ${HEALTH_FILE}</b>。</li>
        <li>在「捷徑」App ›「自動化」為每個同步時間（${times.map(esc).join('、')}）各建一個「特定時間 › 每天 › 立即執行」，都選「同步健康資料」。</li>
        <li>捷徑跑完後，回到這裡按「讀取健康資料」。過了同步時間還沒讀取，App 上方會提醒你。</li>
        <li><b>iCloud 不會越存越多：</b>捷徑每次都<b>覆寫同一個檔案</b>，只會有一個不到 1 KB 的檔案。</li>
        <li>App 裡每天只留一筆健康資料（同一天讀多次會更新那一筆），一年約 20 KB。想清掉舊的，用「刪除健康資料」選日期刪除。</li>
      </ol>
    </details>`;
}

function bindHealth(root) {
  const saveTimes = list => {
    const t = normTimes(list);
    if (!t.length) return;
    store.setPref('healthTimes', t);
    toast(`同步時間：${t.join('、')}，記得捷徑自動化也要一致`);
    render();
  };
  root.querySelectorAll('[data-htime]').forEach(inp => inp.onchange = () => {
    const list = healthTimes(); list[+inp.dataset.htime] = inp.value; saveTimes(list);
  });
  root.querySelectorAll('[data-hdel]').forEach(b => b.onclick = () => {
    const list = healthTimes(); list.splice(+b.dataset.hdel, 1); saveTimes(list);
  });
  root.querySelector('[data-hadd]')?.addEventListener('click', () => {
    const list = healthTimes();
    const used = new Set(list);
    const next = ['08:00', '12:00', '18:00', '22:00', '09:00', '14:00', '21:00'].find(t => !used.has(t)) || '12:30';
    saveTimes([...list, next]);
  });
  root.querySelector('[data-hmanage]')?.addEventListener('click', openHealthManager);
  const fi = root.querySelector('[data-hfile]');
  if (fi) fi.onchange = async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    const r = parseHealth(await f.text());
    if (!r.ok) { toast(r.error); return; }
    store.setHealth(r.data);
    store.setPref('healthReadAt', new Date().toISOString());
    const bonus = activityBonus(targets(), r.data.activeKcal);
    toast(`已讀取 ${dateLabel(r.data.date)}的健康資料${bonus > 0 ? `，加回 ${bonus} 大卡` : ''}`);
    render();
  };
}

// 選擇要刪除哪些日期的健康資料
function openHealthManager() {
  const sel = new Set();
  const draw = () => {
    const dates = store.healthDates().reverse();
    if (!dates.length) { closeSheet(); toast('沒有健康資料了'); return; }
    const today = todayKey();
    const olderThan = days => dates.filter(d => d < shiftDate(today, -days));
    const quick = [['7 天以前', 7], ['30 天以前', 30], ['90 天以前', 90]];
    const body = openSheet('刪除健康資料', `
      <p class="small muted" style="margin:0 0 10px">只會刪除 App 裡的健康資料（活動、步數），不影響飲食記錄、體重記錄和「健康」App 本身。</p>
      <div class="chips">
        ${quick.map(([l, d]) => `<button class="chip" data-q="${d}" ${olderThan(d).length ? '' : 'disabled'}>${l}（${olderThan(d).length}）</button>`).join('')}
        <button class="chip" data-all>全選（${dates.length}）</button>
        <button class="chip" data-none>取消全選</button>
      </div>
      <section class="card" style="padding:4px 14px">
        ${dates.map(d => { const h = store.getHealth(d); return `
          <label class="hrow">
            <input type="checkbox" data-d="${esc(d)}" ${sel.has(d) ? 'checked' : ''}>
            <span class="hdate">${esc(dateLabel(d))}</span>
            <span class="small muted num">${esc(h.activeKcal ?? '–')} 大卡 · ${esc(h.steps ?? '–')} 步</span>
          </label>`; }).join('')}
      </section>
      <button class="btn danger block" data-go ${sel.size ? '' : 'disabled'}>刪除選取的 ${sel.size} 天</button>`);
    body.querySelectorAll('[data-d]').forEach(c => c.onchange = () => { c.checked ? sel.add(c.dataset.d) : sel.delete(c.dataset.d); draw(); });
    body.querySelectorAll('[data-q]').forEach(b => b.onclick = () => { sel.clear(); olderThan(+b.dataset.q).forEach(d => sel.add(d)); draw(); });
    body.querySelector('[data-all]').onclick = () => { dates.forEach(d => sel.add(d)); draw(); };
    body.querySelector('[data-none]').onclick = () => { sel.clear(); draw(); };
    body.querySelector('[data-go]').onclick = () => {
      if (!confirm(`確定刪除 ${sel.size} 天的健康資料？刪除後這幾天不會再加回運動熱量。`)) return;
      store.deleteHealth([...sel]);
      toast(`已刪除 ${sel.size} 天的健康資料`);
      sel.clear();
      draw();
    };
  };
  draw();
}

// ---------- 儲存空間 ----------
const fmtSize = b => b < 1024 ? `${b} B` : b < 1024 * 1024 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1024 / 1024).toFixed(2)} MB`;

function storageSectionHTML() {
  const u = store.usage();
  const pct = Math.min(100, u.total / u.limit * 100);
  const n = store.foodBefore(todayKey()).days;
  return `
    <div class="stat"><span>已使用約 <b class="num">${fmtSize(u.total)}</b></span><span class="muted num">上限約 ${fmtSize(u.limit)}</span></div>
    <div class="bar" style="margin:6px 0 12px"><i style="width:${Math.max(pct, 1)}%${pct >= 80 ? ';background:var(--warn)' : ''}"></i></div>
    <div class="stats" style="margin-bottom:12px">
      <div class="stat"><span class="muted">飲食記錄</span><span class="num">${fmtSize(u.food)}</span></div>
      <div class="stat"><span class="muted">健康資料</span><span class="num">${fmtSize(u.health)}</span></div>
      <div class="stat"><span class="muted">體重、設定與其他</span><span class="num">${fmtSize(u.other)}</span></div>
    </div>
    <button class="btn ghost block" data-foodclean ${n ? '' : 'disabled'}>刪除舊的飲食記錄${n ? `（今天以前 ${n} 天）` : ''}</button>
    <p class="small muted" style="margin:10px 0 0">用量和上限都是估計值，只計算這個 App 在這台裝置上的資料。健康資料請到上方「刪除健康資料」清理。</p>`;
}

// 另存成不同檔名，之後同步蓋掉主檔案時，備份仍保有舊記錄
async function saveBackup() {
  const t = new Date();
  const hm = String(t.getHours()).padStart(2, '0') + String(t.getMinutes()).padStart(2, '0');
  const file = new File([store.exportJSON()], `${CHANNEL.backupPrefix}-${todayKey()}-${hm}.json`, { type: 'application/json' });
  if (!fs.canLinkFile() && navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }); return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function openFoodCleaner() {
  const today = todayKey();
  const body = openSheet('刪除舊的飲食記錄', `
    <p class="small muted" style="margin:0 0 10px">只會刪除飲食記錄。體重、健康資料、自訂食物和設定都會保留，今天和之後的計畫也不會刪除。</p>
    <div class="chips">${[['90 天以前', 90], ['180 天以前', 180], ['1 年以前', 365]].map(([l, d]) =>
      `<button class="chip" data-cut="${shiftDate(today, -d)}">${l}（${store.foodBefore(shiftDate(today, -d)).days}）</button>`).join('')}</div>
    <label class="field"><span>刪除這天以前的記錄（不含這天）</span>
      <input class="input num" type="date" data-cutoff max="${today}" value="${shiftDate(today, -90)}"></label>
    <div class="notice" data-preview></div>
    <div class="btn-list">
      <button class="btn soft block" data-backup>先另存一份備份</button>
      <button class="btn danger block" data-go></button>
    </div>
    <details class="help"><summary>刪除前請先看</summary><ol>
      <li>刪除後<b>無法復原</b>，只能從備份找回。</li>
      <li>之後再存到 iCloud，<b>${CHANNEL.fileName}</b> 裡的舊記錄也會消失。電腦版連結檔案後會自動存檔，所以刪除後就會更新檔案。</li>
      <li>備份的檔名有日期和時間，不會蓋掉同步用的檔案。按下備份後，請到「檔案」App <b>確認備份已經存好</b>，再刪除。</li>
      <li>從備份讀取時，會<b>取代</b> App 目前的所有資料，不會合併。讀取前請先備份目前的資料。</li>
    </ol></details>`);
  const input = body.querySelector('[data-cutoff]');
  const go = body.querySelector('[data-go]');
  const valid = () => input.value && input.value <= today;
  const refresh = () => {
    const r = valid() ? store.foodBefore(input.value) : null;
    body.querySelector('[data-preview]').textContent = !r ? '請選擇今天或更早的日期'
      : r.days ? `會刪除 ${r.days} 天、共 ${r.entries} 筆記錄（${r.first} 到 ${r.last}）` : '這天以前沒有飲食記錄';
    go.disabled = !r?.days;
    go.textContent = r?.days ? `刪除這 ${r.days} 天的記錄` : '沒有可刪除的記錄';
  };
  input.oninput = input.onchange = refresh;
  body.querySelectorAll('[data-cut]').forEach(b => b.onclick = () => { input.value = b.dataset.cut; refresh(); });
  body.querySelector('[data-backup]').onclick = async () => {
    try { await saveBackup(); toast('請到「檔案」確認備份已經存好'); }
    catch (e) { if (e?.name !== 'AbortError') toast('備份失敗，請先不要刪除'); }
  };
  go.onclick = () => {
    if (!valid()) return refresh();
    const cutoff = input.value;
    const r = store.foodBefore(cutoff);
    if (!r.days || !confirm(`確定刪除 ${cutoff} 以前的 ${r.days} 天、${r.entries} 筆飲食記錄？\n\n刪除後無法復原。請先確認備份已經存好。`)) return;
    store.deleteFoodBefore(cutoff);
    closeSheet();
    toast(store.saveFailed() ? '刪除結果沒有存起來，請稍後再試' : `已刪除 ${r.days} 天的飲食記錄`);
  };
  refresh();
}

// 電腦版：資料一有變動就自動寫回連結的檔案
let writeTimer;
store.subscribe(() => {
  if (sync.status !== 'linked') return;
  clearTimeout(writeTimer);
  writeTimer = setTimeout(async () => {
    try { await fs.writeText(sync.handle, store.exportJSON()); store.markSynced(); }
    catch (e) { sync.status = 'error'; toast('自動存檔失敗，請到「我的」重新連結檔案'); }
  }, 400);
});

async function restoreLink() {
  if (!fs.canLinkFile()) return;
  const h = await fs.loadHandle();
  if (!h) return;
  sync.handle = h;
  if ((await fs.permission(h)) === 'granted') {
    sync.status = 'linked';
    try { if (!store.importJSON(await fs.readText(h)).ok) sync.status = 'error'; } catch { sync.status = 'error'; }
  } else {
    sync.status = 'needs-permission';
  }
  render();
}

// ---------- 啟動 ----------
document.getElementById('channel').hidden = !CHANNEL.beta;
document.body.classList.toggle('is-beta', CHANNEL.beta);
render();
restoreLink();
fetchContent().then(({ content }) => {
  shared = content;
  catalog = buildCatalog(content);
  // 只重畫「今天」，避免打斷正在填的表單或開著的面板
  if (ui.tab === 'today' && !$sheetRoot.firstElementChild && isProfileComplete(store.getState().profile)) render();
}).catch(() => {}); // 抓不到就用內建資料
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
