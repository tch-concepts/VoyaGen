// 唯一的進入點。事件寫在 HTML 裡的做法已經取消：元素標 data-action，各畫面模組載入時用 bindActions 註冊自己的分派表
// (見 src/ui/actions.js)。所以這裡只負責載入各模組，不把任何東西掛到 window。
// 匯入順序影響 DOMContentLoaded 監聽器的註冊順序，和原本相同。
import './services/auth.js';
import './ui/account-menu.js';
import './services/drive.js';
import './views/library.js';
import './views/create.js';
import './views/import.js';
import './views/trip/editor.js';
import './views/trip/trip.js';
import './views/trip/timeline.js';
import { initRouter } from './router.js';
import { fillConsentNotices } from './ui/consent-notice.js';
import { fillLoginBlocks } from './ui/login-block.js';

// 行程庫未登入畫面與登入卡片裡的授權提醒 (字句只定義在 consent-notice.js)
fillLoginBlocks(); // 先填登入區塊 (內含提醒框)，再填其餘提醒框空位
fillConsentNotices();

// 路由啟動：原本 router.js 在載入時自己註冊 DOMContentLoaded；改由這裡註冊，
// 排在 auth.js 的 DOMContentLoaded 監聽器 (模組載入時註冊) 之後，和原本的載入順序相同。
// 本檔是 <script type="module"> (defer)，執行時 DOMContentLoaded 還沒觸發。
document.addEventListener('DOMContentLoaded', initRouter);
