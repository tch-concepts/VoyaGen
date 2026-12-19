// 7e 刪除：本檔的兩段 Object.assign(window, {...}) 都是暫時橋接。
// 7c 把 src\*.js 改成 ES 模組後，模組不再自動掛在 window 上；
// 但 HTML 裡的行內事件 (onclick 等) 還要靠全域名稱，7e 改成 data-action 後這兩段一起刪。
// 匯入順序不再有限制：window.currentLoadedFileId 存取器已改成 services/store.js 的 getWritableFileId / setWritableFileId。

// 只為了載入模組 (各畫面模組載入時註冊自己的 data-action 分派表與 DOMContentLoaded 監聽器)，順序和原本相同
import './services/auth.js';
import './ui/account-menu.js';
import './services/drive.js';
import './views/library.js';
import './views/import.js';
import { voyaEditor, voyaUndoStack } from './views/trip/editor.js';
import { voyaRender } from './views/trip/trip.js';
import { switchDay } from './views/trip/timeline.js';
import { initRouter } from './router.js';

// BEGIN handler-bridge
// 行內事件 (onclick、onchange、oninput、onsubmit、拖曳等) 實際用到的名稱；scripts\check-inline-handlers.js 會核對
Object.assign(window, {
    switchDay,
    voyaEditor,
    voyaRender,
    voyaUndoStack,
});
// END handler-bridge

// 路由啟動：原本 router.js 在載入時自己註冊 DOMContentLoaded；改由這裡註冊，
// 排在 auth.js 的 DOMContentLoaded 監聽器 (模組載入時註冊) 之後，和原本的載入順序相同。
// 本檔是 <script type="module"> (defer)，執行時 DOMContentLoaded 還沒觸發。
document.addEventListener('DOMContentLoaded', initRouter);
