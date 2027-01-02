/**
 * 編輯側欄的存檔狀態 (儲存中／已儲存／未儲存，按一下重試)，以及還有修改沒存好時關分頁的詢問。
 * 狀態在 services/saver.js；這裡只負責畫面。
 */
import { saver } from '../../services/saver.js';
import { showToast } from '../../ui/toast.js';
import { endSentence } from '../../data/validate.js';
import { bindActions } from '../../ui/actions.js';

const STATUS_TEXT = { saving: '儲存中', saved: '已儲存', failed: '未儲存，按一下重試' };
// 手機只顯示圖示 (文字留給螢幕閱讀器與提示)，電腦圖示加文字
const STATUS_ICON = { saving: 'fa-circle-notch fa-spin', saved: 'fa-check', failed: 'fa-circle-exclamation' };
// 每個狀態的顏色 (現有 Tailwind 類別，完整寫出)
const STATE_CLASSES = ['text-slate-500', 'text-emerald-600', 'text-rose-600', 'hover:bg-rose-50', 'cursor-pointer'];
const STATE_STYLE = {
    saving: ['text-slate-500'],
    saved: ['text-emerald-600'],
    failed: ['text-rose-600', 'hover:bg-rose-50', 'cursor-pointer']
};

let visible = false; // 只有編輯模式才顯示

function render() {
    const el = document.getElementById('save-status');
    if (!el) return;
    const { state } = saver.getState();
    const show = visible && !!STATUS_TEXT[state];
    el.classList.toggle('hidden', !show);
    STATE_CLASSES.forEach(c => el.classList.toggle(c, false));
    if (!show) return;
    STATE_STYLE[state].forEach(c => el.classList.toggle(c, true));
    el.innerHTML = `<i class="fa-solid ${STATUS_ICON[state]}"></i><span class="sr-only md:not-sr-only md:ms-1">${STATUS_TEXT[state]}</span>`;
    el.setAttribute('data-tooltip', STATUS_TEXT[state]);
    el.disabled = state !== 'failed'; // 只有失敗時可以點
}

// 編輯模式打開或關閉時呼叫
export function setSaveStatusVisible(value) {
    visible = !!value;
    render();
}

saver.subscribe(({ state, error, label }) => {
    render();
    if (state === 'failed') {
        console.warn('自動同步至 Drive 失敗:', error);
        showToast(endSentence(`${label}未儲存：${error && error.message}`), 'error', 6000);
    }
});

// 還有修改沒存好 (排隊中、儲存中或失敗)：關分頁或重新整理時讓瀏覽器詢問 (字句是瀏覽器自己的)
export function handleBeforeUnload(event) {
    if (!saver.hasUnsaved()) return;
    event.preventDefault();
    event.returnValue = '';
    return '';
}
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('beforeunload', handleBeforeUnload);
}

// BEGIN actions
bindActions(document, {
    click: {
        'retry-save': () => saver.retry(),
    },
});
// END actions