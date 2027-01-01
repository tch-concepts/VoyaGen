/**
 * 新增行程視窗 (標題、出發日期、天數、主題)，以及「建立新檔並打開」(匯入也用)。
 */
import { voyaSession } from '../services/store.js';
import { voyaAuth } from '../services/auth.js';
import { LOGIN_CHANGED_MSG, voyaDrive } from '../services/drive.js';
import { voyaRender } from './trip/trip.js';
import { showToast } from '../ui/toast.js';
import { bindActions } from '../ui/actions.js';
import { endSentence } from '../data/validate.js';
import { buildNewTrip, DEFAULT_DAYS, DEFAULT_THEME, parseDays } from '../data/new-trip.js';
import { THEME_LABELS, THEME_PALETTES } from '../data/themes.js';

/**
 * 用第 9 步的檔名規則在 Drive 建立新檔，成功後用帶 ?data= 的網址打開，並進入編輯模式。
 * 成功回傳 true；失敗丟出錯誤 (呼叫端顯示)。建立中換了登入狀態：不打開，回傳 false。
 */
export async function createItineraryAndOpen(data) {
    const ctx = voyaSession.capture();
    const result = await voyaDrive.saveItineraryToDrive(data);
    if (!voyaSession.isSameLogin(ctx)) {
        voyaAuth.toastLoginNeeded(LOGIN_CHANGED_MSG, 'info', 6000);
        return false;
    }
    voyaRender.openSavedItinerary(result.directUrl, { edit: true });
    return true;
}

const $ = (id) => document.getElementById(id);

function updateThemeSwatch() {
    const select = $('modal-create-theme');
    const swatch = $('modal-create-theme-swatch');
    if (!select || !swatch) return;
    const palette = Object.prototype.hasOwnProperty.call(THEME_PALETTES, select.value) ? THEME_PALETTES[select.value] : null;
    swatch.style.backgroundColor = palette ? palette.accent_primary : 'transparent';
    swatch.classList.toggle('hidden', !palette);
}

// 選單內容全用 DOM 建立 (textContent)，不拼 HTML
function fillThemeOptions(select, selectedKey) {
    select.textContent = '';
    for (const key of Object.keys(THEME_PALETTES)) {
        const opt = document.createElement('option');
        opt.value = key;
        opt.textContent = `■ ${THEME_LABELS[key]}`;
        opt.style.color = THEME_PALETTES[key].accent_primary;
        select.appendChild(opt);
    }
    select.value = selectedKey;
    updateThemeSwatch();
}

export function openCreateModal() {
    if (!voyaAuth.isLoggedIn()) {
        voyaAuth.toastLoginNeeded('請先登入 Google 帳號才能儲存至雲端硬碟', 'info', 5000);
        return;
    }
    $('modal-create-title').value = '';
    $('modal-create-start-date').value = '';
    $('modal-create-days').value = String(DEFAULT_DAYS);
    fillThemeOptions($('modal-create-theme'), DEFAULT_THEME);
    setBusy(false);
    $('create-trip-modal').classList.remove('hidden');
}

export function closeCreateModal() {
    const modal = $('create-trip-modal');
    if (modal) modal.classList.add('hidden');
}

let busy = false;
function setBusy(value) {
    busy = value;
    const btn = $('btn-create-trip-submit');
    if (!btn) return;
    btn.disabled = value;
    btn.textContent = value ? '儲存中' : '建立';
}

export async function saveCreateModal() {
    if (busy) return;
    const title = $('modal-create-title').value.trim();
    if (!title) {
        showToast('請輸入標題。', 'error');
        return;
    }
    const days = parseDays($('modal-create-days').value);
    if (days === null) {
        showToast('天數須介於 1 至 30 天。', 'error');
        return;
    }
    const data = buildNewTrip({
        title,
        startDate: $('modal-create-start-date').value.trim(),
        days,
        theme: $('modal-create-theme').value
    });
    setBusy(true);
    try {
        const opened = await createItineraryAndOpen(data);
        if (opened) closeCreateModal();
    } catch (err) {
        console.error('建立行程失敗:', err);
        showToast(endSentence(err.message), 'error', 6000);
    } finally {
        setBusy(false);
    }
}

// BEGIN actions
bindActions(document, {
    click: {
        'open-create-modal': () => openCreateModal(),
        'close-create-modal': () => closeCreateModal(),
        'save-create-modal': () => saveCreateModal(),
    },
    change: {
        'create-theme-change': () => updateThemeSwatch(),
    },
});
// END actions
