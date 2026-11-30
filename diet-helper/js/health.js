// 解析「捷徑」從健康 App 匯出的資料檔，並計算運動加回的熱量
export const HEALTH_FILE = '健康資料.json';
export const EAT_BACK_RATIO = 0.5; // 手錶常高估消耗，只加回一半

const num = v => {
  if (v == null) return null;
  const n = parseFloat(String(v).replace(/,/g, '').replace(/[^\d.\-]/g, ''));
  return Number.isFinite(n) ? n : null;
};

function normDate(v) {
  const m = String(v ?? '').match(/(\d{4})\D(\d{1,2})\D(\d{1,2})/);
  if (!m) return null;
  return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}

export function parseHealth(text) {
  if (String(text).length > 100000) return { ok: false, error: '檔案太大，不是健康資料檔' };
  let raw;
  try { raw = JSON.parse(text); } catch {
    // 捷徑寫出的 key=value 純文字格式
    raw = {};
    for (const line of String(text).split(/\r?\n/)) {
      const m = line.match(/^\s*(\w+)\s*[=:]\s*(.*)$/);
      if (m) raw[m[1]] = m[2].trim();
    }
    if (!Object.keys(raw).length) return { ok: false, error: '健康資料檔不是有效的格式' };
  }
  const date = normDate(raw?.date);
  if (!date) return { ok: false, error: '健康資料檔缺少日期' };
  const kcal = num(raw.activeKcal), steps = num(raw.steps), w = num(raw.weightKg);
  return {
    ok: true,
    data: {
      date,
      activeKcal: kcal != null && kcal >= 0 && kcal < 10000 ? Math.round(kcal) : null,
      steps: steps != null && steps >= 0 && steps < 200000 ? Math.round(steps) : null,
      weightKg: w != null && w >= 20 && w <= 300 ? Math.round(w * 10) / 10 : null,
    },
  };
}

// 活動量設定已經假設了一部分日常活動（TDEE − BMR×1.2），只有超過的部分按比例加回
export function activityBonus(targets, activeKcal) {
  if (!activeKcal || targets.dailyKcal == null) return 0;
  const assumed = targets.tdee - Math.round(targets.bmr * 1.2);
  return Math.max(0, Math.round((activeKcal - assumed) * EAT_BACK_RATIO));
}

export const DEFAULT_TIMES = ['11:00', '16:00', '20:00'];

export function normTimes(list) {
  const ok = (list || []).filter(t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t));
  return [...new Set(ok)].sort();
}

// 今天已經過了哪個同步時間（給 10 分鐘讓捷徑跑完），而且之後還沒讀取 → 回傳該時間
export function dueSyncTime(times, now = new Date(), readAtIso = null) {
  const readAt = readAtIso ? new Date(readAtIso) : null;
  let due = null;
  for (const t of normTimes(times)) {
    const [h, m] = t.split(':').map(Number);
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m);
    if (now - at >= 10 * 60 * 1000) due = { t, at };
  }
  if (!due) return null;
  return readAt && readAt >= due.at ? null : due.t;
}
