// 7e 刪除：本檔的兩段 Object.assign(window, {...}) 都是暫時橋接。
// 7c 把 src\*.js 改成 ES 模組後，模組不再自動掛在 window 上；
// 但 HTML 裡的行內事件 (onclick 等) 還要靠全域名稱，7e 改成 data-action 後這兩段一起刪。
// 順序重要：session.js 必須最先被評估 (它建立 window.currentLoadedFileId 存取器，7d 再改成明確的存取函式)。

import './session.js'; // 必須最先被評估：建立 window.currentLoadedFileId 存取器
import { VOYA_CONFIG } from './config.js';
import { openDonateModal, closeDonateModal } from './donate.js';
import { voyaSafe } from './sanitize.js';
import { normalizeDataUrl, voyaUrl } from './url-parser.js';
import { voyaYaml } from './yaml-utils.js';
import { voyaSession } from './session.js';
import { renderItemHtml } from './templates.js';
import { voyaAuth } from './auth.js';
import { voyaDrive } from './drive.js';

// BEGIN handler-bridge
// 行內事件 (onclick、onchange、oninput、onsubmit、拖曳等) 實際用到的名稱；scripts\check-inline-handlers.js 會核對
Object.assign(window, {
    openDonateModal,
    closeDonateModal,
    voyaAuth,
    voyaDrive,
});
// END handler-bridge

// BEGIN transitional-bridge
// 尚未轉成模組的經典腳本還在用的裸名稱；所有檔案轉完的最後一個提交刪除
Object.assign(window, {
    VOYA_CONFIG,
    voyaSafe,
    voyaSession,
    renderItemHtml,
    normalizeDataUrl,
    voyaUrl,
    voyaYaml,
});
// END transitional-bridge
