// 7e 刪除：本檔的兩段 Object.assign(window, {...}) 都是暫時橋接。
// 7c 把 src\*.js 改成 ES 模組後，模組不再自動掛在 window 上；
// 但 HTML 裡的行內事件 (onclick 等) 還要靠全域名稱，7e 改成 data-action 後這兩段一起刪。
// 順序重要：session.js 必須最先被評估 (它建立 window.currentLoadedFileId 存取器，7d 再改成明確的存取函式)。

import './services/store.js'; // 必須最先被評估：建立 window.currentLoadedFileId 存取器
import { voyaAuth as authService } from './services/auth.js';
import { handleUserButtonClick } from './ui/account-menu.js';
import { voyaDrive as driveService } from './services/drive.js';
import { onCheckboxChange, toggleSelectAll, deleteSelectedItineraries, downloadSelectedJson, exportSelectedPdf } from './views/library.js';
import { uploadLocalJsonFile } from './views/import.js';
import { voyaEditor, voyaUndoStack } from './views/trip/editor.js';
import { voyaRender } from './views/trip/trip.js';
import { switchDay } from './views/trip/timeline.js';
import { navigateTo, initRouter } from './router.js';

// 行內事件用的 voyaAuth、voyaDrive：函式搬到新資料夾後，在這裡湊回原本的名稱 (7e 一起刪)
const voyaAuth = { ...authService, handleUserButtonClick };
const voyaDrive = { ...driveService, onCheckboxChange, toggleSelectAll, deleteSelectedItineraries, downloadSelectedJson, exportSelectedPdf, uploadLocalJsonFile };

// BEGIN handler-bridge
// 行內事件 (onclick、onchange、oninput、onsubmit、拖曳等) 實際用到的名稱；scripts\check-inline-handlers.js 會核對
Object.assign(window, {
    navigateTo,
    switchDay,
    voyaAuth,
    voyaDrive,
    voyaEditor,
    voyaRender,
    voyaUndoStack,
});
// END handler-bridge

// 路由啟動：原本 router.js 在載入時自己註冊 DOMContentLoaded；改由這裡註冊，
// 排在 auth.js 的 DOMContentLoaded 監聽器 (模組載入時註冊) 之後，和原本的載入順序相同。
// 本檔是 <script type="module"> (defer)，執行時 DOMContentLoaded 還沒觸發。
document.addEventListener('DOMContentLoaded', initRouter);
