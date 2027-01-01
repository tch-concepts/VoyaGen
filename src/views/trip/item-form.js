/**
 * 項目編輯視窗。原本在 src/editor.js。
 */
import { recordStateAndSave, requireWritable } from './editor.js';
import { getItineraryData, getWritableFileId, voyaSession } from '../../services/store.js';
import { voyaSafe } from '../../ui/html.js';
import { showToast } from '../../ui/toast.js';
import { bindActions } from '../../ui/actions.js';
import { collectNotes } from '../../data/itinerary.js';
import { applyTimeFields, itemDuration, linkTimes, normalizeTimeInput, timeState } from '../../data/time.js';

let editingTarget = null; // { dayNumber, itemIndex }

const TIME_FIELD_IDS = { start: 'modal-edit-start', end: 'modal-edit-end', duration: 'modal-edit-duration' };

function getTimeFields() {
    const read = (key) => { const el = document.getElementById(TIME_FIELD_IDS[key]); return el ? String(el.value || '').trim() : ''; };
    return { start: read('start'), end: read('end'), duration: read('duration') };
}

function setTimeFields(fields) {
    for (const key of Object.keys(TIME_FIELD_IDS)) {
        const el = document.getElementById(TIME_FIELD_IDS[key]);
        if (el) el.value = fields[key];
    }
}

// 開始、結束是文字欄：離開欄位時正規化，不合法就在欄位下顯示錯誤。回傳這兩欄是否都合法
function checkTimeText() {
    let ok = true;
    for (const key of ['start', 'end']) {
        const el = document.getElementById(TIME_FIELD_IDS[key]);
        if (!el) continue;
        const r = normalizeTimeInput(el.value);
        if (r.valid) el.value = r.value;
        else ok = false;
        const err = document.getElementById(TIME_FIELD_IDS[key] + '-error');
        if (err) err.classList.toggle('hidden', r.valid);
    }
    return ok;
}

// 改了其中一個時間欄位：其他兩個跟著連動 (規則在 data/time.js)。文字欄不合法時先不連動
function onTimeFieldChange(el) {
    if (!checkTimeText()) return;
    setTimeFields(linkTimes(getTimeFields(), el.getAttribute('data-field')));
}

// 類型：兩顆按鈕，一次只選一個；值放在隱藏欄位 modal-edit-type ('activity' / 'transfer')
function setItemType(value) {
    const type = value === 'transfer' ? 'transfer' : 'activity';
    const input = document.getElementById('modal-edit-type');
    if (input) input.value = type;
    document.querySelectorAll('[data-action="pick-item-type"]').forEach(btn => {
        const on = btn.getAttribute('data-type') === type;
        ICON_SELECTED.forEach(c => btn.classList.toggle(c, on));
        SEGMENT_UNSELECTED.forEach(c => btn.classList.toggle(c, !on));
        btn.setAttribute('aria-pressed', String(on));
    });
}

/**
 * 開啟項目編輯 Modal
 */
export function openItemEditModal(dayNumber, itemIndex) {
    if (!requireWritable()) return;
    const data = getItineraryData();
    if (!data || !data.days) return;

    const day = data.days[dayNumber - 1];
    if (!day || !day.timeline || !day.timeline[itemIndex]) return;

    editingTarget = { dayNumber, itemIndex, fileId: getWritableFileId(), ctx: voyaSession.capture() };
    const item = day.timeline[itemIndex];

    // 填入 modal 欄位
    const inputTitle = document.getElementById('modal-edit-title');
    const inputType = document.getElementById('modal-edit-type');
    const inputHighlight = document.getElementById('modal-edit-highlight');
    const inputDesc = document.getElementById('modal-edit-desc');
    const inputMapLink = document.getElementById('modal-edit-maplink');
    const bulletsContainer = document.getElementById('modal-edit-bullets-container');
    const notesContainer = document.getElementById('modal-edit-notes-container');

    // 時間：完整 (開始+結束+行程時間)、只有時間點 (只有開始)、還沒排時間 (只有行程時間)
    const state = timeState(item);
    setTimeFields({
        start: state === 'pending' ? '' : (item.start_time || ''),
        end: state === 'full' ? item.end_time : '',
        duration: itemDuration(item) !== null ? String(itemDuration(item)) : ''
    });
    if (inputHighlight) inputHighlight.checked = item.highlight === true;
    if (inputTitle) inputTitle.value = item.title || '';
    setItemType(item.type);
    checkTimeText();
    if (inputDesc) inputDesc.value = item.description || '';
    if (inputMapLink) inputMapLink.value = item.map_link || '';

    // 渲染 Bullets 編輯列表
    if (bulletsContainer) {
        bulletsContainer.innerHTML = '';
        const bullets = item.bullets || [];
        bullets.forEach((b) => {
            addBulletInputRow(bulletsContainer, b);
        });
    }

    // 渲染 Notes 編輯列表
    if (notesContainer) {
        notesContainer.innerHTML = '';
        const notes = item.notes || [];
        notes.forEach((note, noteIndex) => {
            addNoteInputRow(notesContainer, note.title || '', note.content || '', note.icon || DEFAULT_NOTE_ICON, noteIndex);
        });
    }

    // 顯示 Modal
    const modal = document.getElementById('item-edit-modal');
    if (modal) modal.classList.remove('hidden');
}

/**
 * 新增 Bullet 輸入列
 */
export function addBulletInputRow(container, value = '') {
    const div = document.createElement('div');
    div.className = 'flex items-center gap-2 mb-2 bullet-row';
    div.innerHTML = `
        <input type="text" class="bullet-input w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 focus:outline-none focus:border-indigo-500" value="${voyaSafe.escapeHtml(value)}" placeholder="例如：建議提前預訂門票">
        <button type="button" data-action="remove-bullet-row" class="text-rose-500 hover:text-rose-700 px-2 py-1 text-xs">
            <i class="fa-solid fa-trash-can"></i>
        </button>
    `;
    container.appendChild(div);
}

// 備註圖示：一排常用圖示按鈕 (點選即選中)，另有「其他圖示」輸入欄可填任意 Font Awesome 類別 (存檔時仍經 safeIconClass 檢查)
export const NOTE_ICONS = [
    'fa-solid fa-lightbulb', 'fa-solid fa-ticket', 'fa-solid fa-clock', 'fa-solid fa-triangle-exclamation', 'fa-solid fa-utensils',
    'fa-solid fa-train', 'fa-solid fa-bed', 'fa-solid fa-wallet', 'fa-solid fa-bag-shopping', 'fa-solid fa-umbrella'
];
export const DEFAULT_NOTE_ICON = 'fa-solid fa-lightbulb';
const ICON_SELECTED = ['bg-indigo-100', 'text-indigo-700', 'border-indigo-400'];
const SEGMENT_UNSELECTED = ['bg-transparent', 'text-slate-500', 'border-transparent', 'hover:bg-slate-100'];
const ICON_UNSELECTED = ['bg-white', 'text-slate-500', 'border-slate-200', 'hover:bg-slate-100'];

const normalizeIcon = (value) => String(value || '').trim().split(/\s+/).filter(Boolean).join(' ');

function noteIconPickerHtml(icon) {
    const esc = voyaSafe.escapeHtml;
    const current = normalizeIcon(icon) || DEFAULT_NOTE_ICON;
    const isPreset = NOTE_ICONS.includes(current);
    const buttons = NOTE_ICONS.map(c => `<button type="button" data-action="pick-note-icon" data-icon="${esc(c)}" aria-label="${esc(c.replace('fa-solid ', ''))}" class="note-icon-btn w-7 h-7 rounded-lg border flex items-center justify-center text-xs ${(c === current ? ICON_SELECTED : ICON_UNSELECTED).join(' ')}"><i class="${esc(c)}"></i></button>`).join('');
    return `
        <div class="flex flex-wrap items-center gap-1.5 mb-1.5">
            <input type="hidden" class="note-icon-input" value="${esc(current)}">
            ${buttons}
            <input type="text" data-action="note-icon-custom" class="note-icon-custom w-28 px-2 py-1 text-xs rounded border border-slate-200 font-mono text-slate-500" value="${isPreset ? '' : esc(current)}" placeholder="其他圖示">
        </div>`;
}

// 依目前的選擇畫出哪顆圖示按鈕是選中的：「其他圖示」欄有填就以它為主 (圖示按鈕都不亮)
function markSelectedIcon(row) {
    const hidden = row.querySelector('.note-icon-input');
    const custom = row.querySelector('.note-icon-custom');
    const chosen = (custom && custom.value.trim()) ? '' : normalizeIcon(hidden && hidden.value);
    row.querySelectorAll('.note-icon-btn').forEach(btn => {
        const on = btn.getAttribute('data-icon') === chosen;
        ICON_SELECTED.forEach(c => btn.classList.toggle(c, on));
        ICON_UNSELECTED.forEach(c => btn.classList.toggle(c, !on));
    });
}

function pickNoteIcon(btn) {
    const row = btn.closest('.note-row');
    if (!row) return;
    const hidden = row.querySelector('.note-icon-input');
    const custom = row.querySelector('.note-icon-custom');
    if (hidden) hidden.value = btn.getAttribute('data-icon') || DEFAULT_NOTE_ICON;
    if (custom) custom.value = '';
    markSelectedIcon(row);
}

// 這一列備註最後要存的圖示：「其他圖示」有填用它，否則用選的；一律過 safeIconClass (不合格用預設圖示)
export function noteRowIcon(row) {
    const custom = row.querySelector('.note-icon-custom');
    const hidden = row.querySelector('.note-icon-input');
    const raw = (custom && custom.value.trim()) || (hidden && hidden.value.trim()) || '';
    return raw ? voyaSafe.safeIconClass(raw, DEFAULT_NOTE_ICON) : DEFAULT_NOTE_ICON;
}

/**
 * 新增 Note 輸入列
 */
export function addNoteInputRow(container, title = '', content = '', icon = DEFAULT_NOTE_ICON, index = -1) {
    const div = document.createElement('div');
    div.className = 'bg-slate-50 p-3 rounded-lg border border-slate-200 mb-2.5 note-row';
    div.dataset.noteIndex = String(index); // 原本在 item.notes 的位置 (新增的列是 -1)
    div.innerHTML = `
        ${noteIconPickerHtml(icon)}
        <div class="flex items-center gap-2 mb-1.5">
            <input type="text" class="note-title-input w-full px-2.5 py-1 text-xs font-bold rounded border border-slate-200" value="${voyaSafe.escapeHtml(title)}" placeholder="標題">
        </div>
        <div class="flex items-center gap-2">
            <input type="text" class="note-content-input w-full px-2.5 py-1 text-xs rounded border border-slate-200" value="${voyaSafe.escapeHtml(content)}" placeholder="內容">
            <button type="button" data-action="remove-note-row" class="text-rose-500 hover:text-rose-700 px-2 py-1 text-xs">
                <i class="fa-solid fa-trash-can"></i>
            </button>
        </div>
    `;
    container.appendChild(div);
}
/**
 * 儲存 Modal 編輯變更
 */
export function saveItemModal() {
    if (!requireWritable()) return;
    if (!editingTarget) return;

    // 編輯視窗必須是在同一個檔案、同一個登入狀態、同一份畫面上打開的
    if (!voyaSession.isCurrent(editingTarget.ctx) || editingTarget.fileId !== getWritableFileId()) {
        closeItemEditModal();
        showToast('行程或登入狀態已經換了，這次編輯沒有儲存。', 'info', 5000);
        return;
    }

    const data = getItineraryData();
    if (!data || !data.days) return;

    const day = data.days[editingTarget.dayNumber - 1];
    if (!day || !day.timeline || !day.timeline[editingTarget.itemIndex]) return;

    const item = day.timeline[editingTarget.itemIndex];

    const inputTitle = document.getElementById('modal-edit-title');
    const inputType = document.getElementById('modal-edit-type');
    const inputHighlight = document.getElementById('modal-edit-highlight');
    const inputDesc = document.getElementById('modal-edit-desc');
    const inputMapLink = document.getElementById('modal-edit-maplink');

    if (!checkTimeText()) return; // 時間格式不合法：欄位下已顯示錯誤，不儲存
    applyTimeFields(item, getTimeFields());
    if (inputHighlight) {
        if (inputHighlight.checked) item.highlight = true;
        else delete item.highlight;
    }
    if (inputTitle) item.title = inputTitle.value.trim();
    if (inputType) item.type = inputType.value;
    if (inputDesc) item.description = inputDesc.value.trim();
    if (inputMapLink) item.map_link = inputMapLink.value.trim();

    // 收集 Bullets
    const bulletInputs = document.querySelectorAll('.bullet-input');
    const bullets = [];
    bulletInputs.forEach(inp => {
        if (inp.value.trim()) bullets.push(inp.value.trim());
    });
    item.bullets = bullets;

    // 收集 Notes
    const noteRows = document.querySelectorAll('.note-row');
    const rows = [];
    noteRows.forEach(row => {
        const titleInp = row.querySelector('.note-title-input');
        const contentInp = row.querySelector('.note-content-input');
        if (titleInp && contentInp && (titleInp.value.trim() || contentInp.value.trim())) {
            rows.push({
                index: Number(row.dataset.noteIndex),
                title: titleInp.value.trim(),
                icon: noteRowIcon(row),
                content: contentInp.value.trim()
            });
        }
    });
    const notes = collectNotes(rows, item.notes);
    item.notes = notes;

    // 關閉 Modal
    closeItemEditModal();

    // 紀錄 State 並存檔
    recordStateAndSave(data);
    showToast('✅ 已更新項目', 'success');
}

/**
 * 關閉 Modal
 */
export function closeItemEditModal() {
    const modal = document.getElementById('item-edit-modal');
    if (modal) modal.classList.add('hidden');
    editingTarget = null;
    setItemType('activity');
    const hl = document.getElementById('modal-edit-highlight');
    if (hl) hl.checked = false;
    // 清空欄位，不留上一個行程的內容
    ['modal-edit-start', 'modal-edit-end', 'modal-edit-duration', 'modal-edit-title', 'modal-edit-desc', 'modal-edit-maplink'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
    ['modal-edit-bullets-container', 'modal-edit-notes-container'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.innerHTML = '';
    });
}

// 項目編輯視窗裡「刪除這一列」的按鈕 (按鈕是程式動態加進去的)
// BEGIN actions
bindActions(document, {
    click: {
        'remove-bullet-row': (el) => el.parentElement.remove(),
        'remove-note-row': (el) => el.closest('.note-row').remove(),
        'pick-note-icon': (el) => pickNoteIcon(el),
        'pick-item-type': (el) => setItemType(el.getAttribute('data-type')),
    },
    input: {
        'note-icon-custom': (el) => { const row = el.closest('.note-row'); if (row) markSelectedIcon(row); },
    },
    change: {
        'item-time-change': (el) => onTimeFieldChange(el),
    },
});
// END actions
