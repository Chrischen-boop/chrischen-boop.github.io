// 啟動 App。更新時若新舊檔案混在一起而打不開，就顯示說明，避免空白畫面讓人誤刪 App
import('./app.js').catch(err => {
  console.error(err);
  const view = document.getElementById('view');
  document.getElementById('tabs').hidden = true;
  view.innerHTML = `<section class="card boot-error">
    <h1>App 暫時打不開</h1>
    <p>可能正在更新。請連上網路，等幾分鐘再重新載入。</p>
    <p><b>這個畫面不會刪掉你的記錄。請不要刪除 App，也不要清除網站資料。</b></p>
    <button class="btn cta block">重新載入</button>
  </section>`;
  view.querySelector('button').onclick = () => location.reload();
});
