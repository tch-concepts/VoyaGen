/**
 * 項目編輯視窗。原本在 src/editor.js。
 */
import { recordStateAndSave, requireWritable } from './editor.js';
import { getItineraryData, getWritableFileId, voyaSession } from '../../services/store.js';
import { voyaSafe } from '../../ui/html.js';
import { showToast } from '../../ui/toast.js';
import { bindActions } from '../../ui/actions.js';

let editingTarget = null; // { dayNumber, itemIndex }

/**
 * 開啟項目編輯 Modal
 */
export function openItemEditModal(dayNumber, itemIndex) {
    if (!requireWritable()) return;
    const data = getItineraryData();
    if (!data || !data.days) return;

    const day = data.days.find(d => d.day_number === dayNumber);
    if (!day || !day.timeline || !day.timeline[itemIndex]) return;

    editingTarget = { dayNumber, itemIndex, fileId: getWritableFileId(), ctx: voyaSession.capture() };
    const item = day.timeline[itemIndex];

    // 填入 modal 欄位
    const inputTime = document.getElementById('modal-edit-time');
    const inputTitle = document.getElementById('modal-edit-title');
    const inputType = document.getElementById('modal-edit-type');
    const inputDesc = document.getElementById('modal-edit-desc');
    const inputMapLink = document.getElementById('modal-edit-maplink');
    const bulletsContainer = document.getElementById('modal-edit-bullets-container');
    const notesContainer = document.getElementById('modal-edit-notes-container');

    if (inputTime) inputTime.value = item.time || '';
    if (inputTitle) inputTitle.value = item.title || '';
    if (inputType) inputType.value = item.type || 'activity';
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
        notes.forEach((note) => {
            addNoteInputRow(notesContainer, note.title || '', note.content || '', note.icon || 'fa-solid fa-lightbulb');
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
        <input type="text" class="bullet-input w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 focus:outline-none focus:border-indigo-500" value="${voyaSafe.escapeHtml(value)}" placeholder="新增重點提醒 (例如：建議提前預訂門票)">
        <button type="button" data-action="remove-bullet-row" class="text-rose-500 hover:text-rose-700 px-2 py-1 text-xs">
            <i class="fa-solid fa-trash-can"></i>
        </button>
    `;
    container.appendChild(div);
}

/**
 * 新增 Note 輸入列
 */
export function addNoteInputRow(container, title = '', content = '', icon = 'fa-solid fa-lightbulb') {
    const div = document.createElement('div');
    div.className = 'bg-slate-50 p-3 rounded-lg border border-slate-200 mb-2.5 note-row';
    div.innerHTML = `
        <div class="flex items-center gap-2 mb-1.5">
            <input type="text" class="note-title-input w-1/3 px-2.5 py-1 text-xs font-bold rounded border border-slate-200" value="${voyaSafe.escapeHtml(title)}" placeholder="卡片標題 (如: 貼心提醒)">
            <input type="text" class="note-icon-input w-2/3 px-2.5 py-1 text-xs rounded border border-slate-200 font-mono text-slate-500" value="${voyaSafe.escapeHtml(icon)}" placeholder="FontAwesome Icon (如: fa-solid fa-taxi)">
        </div>
        <div class="flex items-center gap-2">
            <input type="text" class="note-content-input w-full px-2.5 py-1 text-xs rounded border border-slate-200" value="${voyaSafe.escapeHtml(content)}" placeholder="詳細提醒內容...">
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

    const day = data.days.find(d => d.day_number === editingTarget.dayNumber);
    if (!day || !day.timeline || !day.timeline[editingTarget.itemIndex]) return;

    const item = day.timeline[editingTarget.itemIndex];

    const inputTime = document.getElementById('modal-edit-time');
    const inputTitle = document.getElementById('modal-edit-title');
    const inputType = document.getElementById('modal-edit-type');
    const inputDesc = document.getElementById('modal-edit-desc');
    const inputMapLink = document.getElementById('modal-edit-maplink');

    if (inputTime) item.time = inputTime.value.trim();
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
    const notes = [];
    noteRows.forEach(row => {
        const titleInp = row.querySelector('.note-title-input');
        const iconInp = row.querySelector('.note-icon-input');
        const contentInp = row.querySelector('.note-content-input');
        if (titleInp && contentInp && (titleInp.value.trim() || contentInp.value.trim())) {
            notes.push({
                title: titleInp.value.trim(),
                icon: (iconInp && iconInp.value.trim()) ? iconInp.value.trim() : 'fa-solid fa-lightbulb',
                content: contentInp.value.trim()
            });
        }
    });
    item.notes = notes;

    // 關閉 Modal
    closeItemEditModal();

    // 紀錄 State 並存檔
    recordStateAndSave(data);
    showToast('✅ 景點內容已更新', 'success');
}

/**
 * 關閉 Modal
 */
export function closeItemEditModal() {
    const modal = document.getElementById('item-edit-modal');
    if (modal) modal.classList.add('hidden');
    editingTarget = null;
    // 清空欄位，不留上一個行程的內容
    ['modal-edit-time', 'modal-edit-title', 'modal-edit-desc', 'modal-edit-maplink'].forEach(id => {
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
    },
});
// END actions
