/**
 * 存檔的單一入口：畫面上所有會改行程的動作 (編輯、拖曳、復原、重做、當日視窗、行程資訊視窗) 都經過 recordStateAndSave，
 * 再由這裡排隊存到 Drive (同時只跑一個，排隊只存最新一份)。排隊邏輯在 data/save-queue.js。
 * 實際存檔的函式由 services/drive.js 載入時設定 (這裡不匯入 drive，避免循環匯入)。
 */
import { createSaveQueue } from '../data/save-queue.js';

export const saver = createSaveQueue();