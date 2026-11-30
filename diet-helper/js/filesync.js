// 電腦版（Chrome / Edge）：連結 iCloud 雲碟裡的資料檔，自動讀寫。
// 手機 Safari 不支援，改用分享選單存檔、檔案選擇器讀檔。
import { CHANNEL } from './channel.js';

export const FILE_NAME = CHANNEL.fileName;
export const canLinkFile = () => CHANNEL.allowFileLink && typeof window !== 'undefined' && 'showOpenFilePicker' in window;

const DB = 'dietHelperFiles', STORE = 'handles', KEY = 'icloud';

function idb(mode, fn) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = () => reject(tx.error);
    };
  });
}
const saveHandle = h => idb('readwrite', s => s.put(h, KEY));
export const forgetHandle = () => idb('readwrite', s => s.delete(KEY)).catch(() => {});
export const loadHandle = () => idb('readonly', s => s.get(KEY)).catch(() => null);

const PICK_OPTS = { types: [{ description: '飲控小幫手資料', accept: { 'application/json': ['.json'] } }] };

export async function pickExisting() {
  const [h] = await window.showOpenFilePicker({ ...PICK_OPTS, multiple: false });
  await saveHandle(h);
  return h;
}
export async function pickNew() {
  const h = await window.showSaveFilePicker({ ...PICK_OPTS, suggestedName: FILE_NAME });
  await saveHandle(h);
  return h;
}

// 'granted' | 'prompt' | 'denied'；request 只能在使用者點擊時呼叫
export async function permission(h, request = false) {
  const opts = { mode: 'readwrite' };
  if ((await h.queryPermission(opts)) === 'granted') return 'granted';
  return request ? h.requestPermission(opts) : 'prompt';
}

export async function readText(h) {
  return (await h.getFile()).text();
}
export async function writeText(h, text) {
  const w = await h.createWritable();
  await w.write(text);
  await w.close();
}
