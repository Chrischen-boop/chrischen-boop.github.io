// 正式版與測試版在同一個網域，會共用瀏覽器儲存空間，所以所有名稱都要分開
export function channelFor(url) {
  const beta = new URL(url).pathname.endsWith('/beta/js/channel.js');
  return {
    beta,
    key: name => `dietHelper.${beta ? 'beta.' : ''}${name}`,
    appName: beta ? '飲控測試版' : '飲控小幫手',
    fileName: beta ? '飲控測試版資料.json' : '飲控小幫手資料.json',
    backupPrefix: beta ? '飲控測試版備份' : '飲控小幫手備份',
    allowFileLink: !beta, // 測試版不連結檔案，避免自動存檔蓋掉正式版資料
  };
}
export const CHANNEL = channelFor(import.meta.url);
