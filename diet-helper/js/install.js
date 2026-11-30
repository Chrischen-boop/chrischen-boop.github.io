// 「加入主畫面」教學：依裝置選擇步驟，並辨識無法加入主畫面的 App 內建瀏覽器
export function detectDevice(ua = '') {
  return {
    os: /Android/i.test(ua) ? 'android' : 'ios',
    inApp: /\bLine\/|FBAN|FBAV|FB_IAB|Instagram/i.test(ua),
  };
}

export function appUrl(href) {
  const u = new URL('./', href);
  return u.origin + u.pathname;
}

export function isStandalone() {
  return navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
}

export const INSTALL_STEPS = {
  ios: {
    label: 'iPhone / iPad', browser: 'Safari',
    steps: [
      '用 <b>Safari</b> 打開這個網頁。',
      '按網址列左邊的 <b>「頁面選單」</b>，再按 <b>「分享」</b>。<br><span class="muted">如果畫面上直接看得到分享按鈕（方框加向上箭頭），直接按它就好。</span>',
      '往下滑，按 <b>「加入主畫面」</b>。<br><span class="muted">找不到的話，滑到最下面按「編輯動作」，把它加進來。</span>',
      '如果有 <b>「打開為網頁 App」</b>，請確認已經打開，再按 <b>「加入」</b>。',
    ],
  },
  android: {
    label: 'Android', browser: 'Chrome',
    steps: [
      '用 <b>Chrome</b> 打開這個網頁。',
      '按網址列右邊的 <b>「更多」（⋮）</b>。',
      '按 <b>「安裝並建立捷徑」</b>，再按 <b>「安裝」</b>。<br><span class="muted">有些版本會寫「加到主畫面」。</span>',
      '依照畫面上的指示完成。',
    ],
  },
};
