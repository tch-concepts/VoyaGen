/**
 * 隱私權政策與服務條款頁的進入點：只綁定唯一的「返回」按鈕。
 */
import { bindActions } from './ui/actions.js';

// BEGIN actions
bindActions(document, {
    click: {
        // 從主頁用新分頁打開的：關掉分頁；直接開啟的：照連結回主頁
        'close-policy-page': (el, event) => { if (window.opener) { event.preventDefault(); window.close(); } },
    },
});
// END actions
