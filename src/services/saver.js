/**
 * 存檔的單一入口：畫面上所有會改行程的動作 (編輯、拖曳、復原、重做、當日視窗、行程資訊視窗) 都經過 recordStateAndSave，
 * 再由這裡排隊存到 Drive (同時只跑一個，排隊只存最新一份)。排隊邏輯在 data/save-queue.js。
 * 實際存檔的函式由 services/drive.js 載入時設定 (這裡不匯入 drive，避免循環匯入)。
 */
import { createSaveQueue } from '../data/save-queue.js';

export const saver = createSaveQueue();
// 要離開目前的行程 (別的分頁換了登入、站內換頁或換行程) 時：還有修改沒存好就先詢問。
// 回傳 true 表示可以離開；按取消回傳 false，呼叫端要保留本分頁未存的內容
export const LEAVE_UNSAVED_MSG = '還有修改尚未儲存，確定要離開嗎？';
export function confirmLeaveIfUnsaved(ask = (msg) => confirm(msg)) {
    return !saver.hasUnsaved() || ask(LEAVE_UNSAVED_MSG) === true;
}