/**
 * 行程資訊視窗：編輯標題、副標題、路線、出發日期、天數、主題。
 */
import { recordStateAndSave, requireWritable } from './editor.js';
import { getItineraryData, getWritableFileId, voyaSession } from '../../services/store.js';
import { showToast } from '../../ui/toast.js';
import { bindActions } from '../../ui/actions.js';
import { THEME_PALETTES, THEME_SWATCH, THEME_LABELS, THEME_ALIASES } from '../../data/themes.js';
import { DAYS_RANGE_MSG, NEW_DAY_TITLE, parseDays } from '../../data/new-trip.js';

let editingInfo = null; // { fileId, ctx, initialTheme }

// meta.theme 是六種名稱之一的文字；回傳對應的鍵，沒有或不認得回傳 ''
function themeKeyOf(theme) {
    const primary = typeof theme === 'string' ? theme : (theme && typeof theme === 'object' ? theme.primary : '');
    const name = typeof primary === 'string' ? primary.trim().toLowerCase() : '';
    if (Object.prototype.hasOwnProperty.call(THEME_PALETTES, name)) return name;
    if (Object.prototype.hasOwnProperty.call(THEME_ALIASES, name)) return THEME_ALIASES[name];
    return '';
}

function updateThemeSwatch() {
    const select = document.getElementById('modal-info-theme');
    const swatch = document.getElementById('modal-info-theme-swatch');
    if (!select || !swatch) return;
    const palette = Object.prototype.hasOwnProperty.call(THEME_PALETTES, select.value) ? THEME_PALETTES[select.value] : null;
    swatch.style.backgroundColor = palette ? THEME_SWATCH[select.value] : 'transparent';
    swatch.classList.toggle('hidden', !palette);
}

// 選單內容全用 DOM 建立 (textContent)，不拼 HTML
function fillThemeOptions(select, selectedKey) {
    select.textContent = '';
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.disabled = true;
    placeholder.textContent = '請選擇主題';
    select.appendChild(placeholder);
    for (const key of Object.keys(THEME_PALETTES)) {
        const opt = document.createElement('option');
        opt.value = key;
        opt.textContent = THEME_LABELS[key];
        opt.style.color = THEME_PALETTES[key].accent_primary;
        select.appendChild(opt);
    }
    select.value = selectedKey;
    updateThemeSwatch();
}

export function openInfoModal() {
    if (!requireWritable()) return;
    const data = getItineraryData();
    if (!data || !data.meta) return;

    const meta = data.meta;
    const initialTheme = themeKeyOf(meta.theme);
    editingInfo = { fileId: getWritableFileId(), ctx: voyaSession.capture(), initialTheme };

    const title = document.getElementById('modal-info-title');
    const subtitle = document.getElementById('modal-info-subtitle');
    const route = document.getElementById('modal-info-route');
    const startDate = document.getElementById('modal-info-start-date');
    const theme = document.getElementById('modal-info-theme');
    if (startDate) startDate.value = meta.start_date || '';
    const days = document.getElementById('modal-info-days');
    if (days) days.value = String((data.days || []).length);
    if (title) title.value = meta.title || '';
    if (subtitle) subtitle.value = meta.subtitle || '';
    if (route) route.value = meta.route || '';
    if (theme) fillThemeOptions(theme, initialTheme);

    const modal = document.getElementById('info-edit-modal');
    if (modal) modal.classList.remove('hidden');
}

export function closeInfoModal() {
    const modal = document.getElementById('info-edit-modal');
    if (modal) modal.classList.add('hidden');
    editingInfo = null;
    ['modal-info-title', 'modal-info-subtitle', 'modal-info-route', 'modal-info-start-date', 'modal-info-days'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
}

export function saveInfoModal() {
    if (!requireWritable()) return;
    if (!editingInfo) return;

    // 視窗必須是在同一個檔案、同一個登入狀態、同一份畫面上打開的
    if (!voyaSession.isCurrent(editingInfo.ctx) || editingInfo.fileId !== getWritableFileId()) {
        closeInfoModal();
        showToast('行程或登入狀態已經換了，這次編輯沒有儲存。', 'info', 5000);
        return;
    }

    const data = getItineraryData();
    if (!data || !data.meta) return;

    const title = document.getElementById('modal-info-title');
    const subtitle = document.getElementById('modal-info-subtitle');
    const route = document.getElementById('modal-info-route');
    const startDate = document.getElementById('modal-info-start-date');
    const theme = document.getElementById('modal-info-theme');

    const newTitle = title ? title.value.trim() : '';
    if (!newTitle) {
        showToast('請輸入標題', 'error');
        return;
    }

    // 天數：1 至 60。增加就在後面補「新的一天」；減少時，要刪掉的那幾天有項目就先詢問，取消就什麼都不存
    const daysInput = document.getElementById('modal-info-days');
    const newDays = parseDays(daysInput ? daysInput.value : '');
    if (newDays === null) {
        showToast(DAYS_RANGE_MSG, 'error');
        return;
    }
    const days = data.days || (data.days = []);
    if (newDays < days.length && days.slice(newDays).some(d => d && Array.isArray(d.timeline) && d.timeline.length > 0)) {
        if (!confirm('後面幾天的項目也會一起刪除，確定要減少天數嗎？')) return;
    }

    data.meta.title = newTitle;
    if (newDays < days.length) days.length = newDays;
    while (days.length < newDays) days.push({ day_title: NEW_DAY_TITLE, timeline: [] });
    // 副標題、路線空白就刪掉欄位 (schema 兩者都是選填文字)
    for (const [field, el] of [['subtitle', subtitle], ['route', route]]) {
        const value = el ? el.value.trim() : '';
        if (value) data.meta[field] = value;
        else delete data.meta[field];
    }
    // 出發日期選填：空白就刪掉 meta.start_date (每天只顯示第幾天)；有填就存 YYYY-MM-DD 文字
    const startValue = startDate ? startDate.value.trim() : '';
    if (startValue) data.meta.start_date = startValue;
    else delete data.meta.start_date;
    // 主題沒有換就不動原本的 meta.theme；換了才取代
    if (theme && theme.value && theme.value !== editingInfo.initialTheme && Object.prototype.hasOwnProperty.call(THEME_PALETTES, theme.value)) {
        data.meta.theme = theme.value;
    }

    closeInfoModal();
    recordStateAndSave(data);
    showToast('已更新行程資訊', 'success');
}

// BEGIN actions
bindActions(document, {
    click: {
        'close-info-modal': () => closeInfoModal(),
        'save-info-modal': () => saveInfoModal(),
    },
    change: {
        'info-theme-change': () => updateThemeSwatch(),
    },
});
// END actions
