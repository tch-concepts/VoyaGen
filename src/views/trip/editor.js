/**
 * VoyaGen 手動編輯器模組 (Manual Itinerary Editor)
 * 負責視覺化編輯模式切換、Modal 編輯器、順序調整、跨 Day 移動與拖曳
 */
import { getItineraryData, getWritableFileId, undoHistory, voyaSession } from '../../services/store.js';
import { voyaAuth } from '../../services/auth.js';
import { showToast } from '../../ui/toast.js';
import { renderItineraryData } from './trip.js';
import { voyaDrive } from '../../services/drive.js';
import { endSentence } from '../../data/validate.js';
import { addBulletInputRow, addNoteInputRow, closeItemEditModal, openItemEditModal, saveItemModal } from './item-form.js';
import { closeInfoModal, openInfoModal, saveInfoModal } from './info-form.js';
import { closeDayModal, openDayModal, saveDayModal } from './day-form.js';
import { switchDay } from './timeline.js';
import { todayText } from '../../data/itinerary.js';
import { unscheduleItem } from '../../data/time.js';
import { bindActions, directionParam, itemParams, parsePositiveInt, positiveIntParam } from '../../ui/actions.js';

let editModeActive = false;

let draggedItemInfo = null; // { dayNumber, itemIndex }

// 編輯模式下，頂部標題區可以點 (點了開行程資訊視窗)：滑過時的手形游標與淡淡的底色
const HEADER_EDIT_CLASSES = ['cursor-pointer', 'rounded-lg', 'hover:bg-white/10'];

/**
 * 檢查是否為手動編輯模式
 */
function isEditMode() {
    return editModeActive;
}

/**
 * 寫入入口的總閘：只有登入、而且 Drive 回報這個檔可以編輯 (render.js 的 init 設定
 * getWritableFileId()) 才能改動行程。其他情況一律唯讀。
 */
function isWritable() {
    return !!getWritableFileId() && voyaAuth.isLoggedIn();
}

export function requireWritable() {
    if (isWritable()) return true;
    // 登入到期失效時一律顯示「登入已過期」那一句
    voyaAuth.toastLoginNeeded(voyaSession.loginChangedSinceConfirm()
        ? '登入狀態已變更，請重新載入頁面。'
        : '這個行程是唯讀的，無法編輯。', 'info', 5000);
    return false;
}

/**
 * 切換手動編輯模式
 */
function toggleEditMode(forceState = null, rerender = true) {
    const nextState = (forceState !== null) ? forceState : !editModeActive;
    if (nextState && !requireWritable()) return;
    editModeActive = nextState;

    const infoBtn = document.getElementById('btn-trip-info-toolbar');
    if (infoBtn) infoBtn.classList.toggle('hidden', !editModeActive);
    const undoBtn = document.getElementById('btn-undo-toolbar');
    if (undoBtn) undoBtn.classList.toggle('hidden', !editModeActive);
    const redoBtn = document.getElementById('btn-redo-toolbar');
    if (redoBtn) redoBtn.classList.toggle('hidden', !editModeActive);
    document.querySelectorAll('[data-action="edit-header"]').forEach(el => {
        HEADER_EDIT_CLASSES.forEach(c => el.classList.toggle(c, editModeActive));
    });
    // 側欄：打開時滑出、面板可聚焦；收起時移出畫面、面板 inert (按鈕不能被 Tab 聚焦)
    const drawer = document.getElementById('viewer-toolbar');
    if (drawer) drawer.classList.toggle('translate-x-full', !editModeActive);
    const panel = document.getElementById('viewer-toolbar-panel');
    if (panel) {
        panel.classList.toggle('shadow-lg', editModeActive);
        if (editModeActive) panel.removeAttribute('inert');
        else panel.setAttribute('inert', '');
    }
    const btn = document.getElementById('btn-toggle-edit-mode');
    if (btn) {
        const icon = btn.querySelector('i');
        if (icon) icon.className = editModeActive ? 'fa-solid fa-chevron-right' : 'fa-solid fa-chevron-left';
        if (editModeActive) {
            btn.setAttribute('data-tooltip', '離開編輯模式');
            showToast('✏ 已開啟手動編輯模式！點擊景點卡片上方按鈕即可編輯', 'info');
        } else {
            btn.setAttribute('data-tooltip', '手動編輯模式');
        }
    }

    // 重繪當前行程檢視
    if (rerender) {
        const data = getItineraryData();
        if (data) {
            renderItineraryData(data);
        }
    }
}

// 編輯模式下點頂部標題區：開行程資訊視窗；非編輯模式不作用
function handleHeaderClick() {
    if (!editModeActive) return;
    openInfoModal();
}

// 編輯模式下點當日標題：開當日視窗
function handleDayTitleClick(dayNumber) {
    if (!editModeActive) return;
    openDayModal(dayNumber);
}

// 編輯模式下點項目卡片：開項目編輯視窗 (和「編輯」按鈕相同)。
// 拖曳中不開；點到卡片內的按鈕、選單、連結、輸入元件時只做那個元素自己的事；正在選取文字時不開。
function handleItemCardClick(el, event) {
    if (!editModeActive || draggedItemInfo) return;
    const target = event && event.target;
    if (target && typeof target.closest === 'function') {
        const inner = target.closest('button, select, option, a, input, textarea, label');
        if (inner && el.contains(inner)) return;
    }
    const selection = (typeof window.getSelection === 'function') ? window.getSelection() : null;
    if (selection && String(selection).length > 0) return;
    const p = itemParams(el);
    if (p) openItemEditModal(p.day, p.index);
}

/**
 * 將目前行程狀態推入 Undo 並發起自動寫入 Google Drive
 */
export function recordStateAndSave(data) {
    if (!isWritable()) return;
    // 存檔時 App 自動寫最後更新日期
    if (data.meta) data.meta.last_updated = todayText();
    undoHistory.push(data);

    // 即時重繪 UI
    renderItineraryData(data);

    // 自動異步同步至 Google Drive：只更新目前打開、已確認可編輯的那個檔案 ID，不用檔名找檔
    const fileId = getWritableFileId();
    const title = (data.meta && data.meta.title) ? data.meta.title : 'itinerary';
    voyaDrive.saveItineraryToDrive(title, data, fileId).catch(err => {
        console.warn('手動編輯後自動同步至 Drive 失敗:', err);
        showToast(endSentence(`修改未儲存：${err.message}`), 'error', 6000);
    });
}

/**
 * 於同天內調整項目順序 (-1: 上移, 1: 下移)
 */
function moveItem(dayNumber, itemIndex, direction) {
    if (!requireWritable()) return;
    const data = getItineraryData();
    if (!data || !data.days) return;

    const day = data.days[dayNumber - 1];
    if (!day || !day.timeline) return;

    const targetIdx = itemIndex + direction;
    if (targetIdx < 0 || targetIdx >= day.timeline.length) return;

    // 交換元素
    const temp = day.timeline[itemIndex];
    day.timeline[itemIndex] = day.timeline[targetIdx];
    day.timeline[targetIdx] = temp;
    // 順序改了 (和拖曳相同)：被移動的項目清掉開始與結束時間，只留行程時間；旁邊的項目不動
    unscheduleItem(day.timeline[targetIdx]);

    recordStateAndSave(data);
}

/**
 * 跨 Day 移動項目 (將項目移至目標天數末尾)
 */
function moveItemToDay(fromDayNumber, itemIndex, toDayNumber) {
    if (!requireWritable()) return;
    toDayNumber = Number(toDayNumber);
    if (fromDayNumber === toDayNumber) return;

    const data = getItineraryData();
    if (!data || !data.days) return;

    const fromDay = data.days[fromDayNumber - 1];
    const toDay = data.days[toDayNumber - 1];
    if (!fromDay || !toDay || !fromDay.timeline || !toDay.timeline) return;

    // 從原天數取出項目
    const [movedItem] = fromDay.timeline.splice(itemIndex, 1);
    if (!movedItem) return;

    // 移到別天：清掉開始與結束時間，只留行程時間
    unscheduleItem(movedItem);

    // 插入至目標天數末尾
    toDay.timeline.push(movedItem);

    recordStateAndSave(data);
    showToast(`🚚 已將景點移至 Day ${toDayNumber}`, 'success');
}

/**
 * 刪除項目
 */
function deleteItem(dayNumber, itemIndex) {
    if (!requireWritable()) return;
    const data = getItineraryData();
    if (!data || !data.days) return;

    const day = data.days[dayNumber - 1];
    if (!day || !day.timeline || !day.timeline[itemIndex]) return;

    if (!confirm(`確定要刪除景點「${day.timeline[itemIndex].title || '此項目'}」嗎？`)) {
        return;
    }

    day.timeline.splice(itemIndex, 1);
    recordStateAndSave(data);
    showToast('🗑️ 景點已刪除 (可點擊工具列「復原」復原)', 'info');
}

/**
 * 新增行程項目
 */
function addItem(dayNumber) {
    if (!requireWritable()) return;
    const data = getItineraryData();
    if (!data || !data.days) return;

    const day = data.days[dayNumber - 1];
    if (!day) return;
    if (!day.timeline) day.timeline = [];

    const newItem = {
        type: 'activity',
        title: '新行程景點',
        duration: 60,
        description: '請輸入景點簡介與活動內容...',
        bullets: [],
        notes: [],
        map_link: ''
    };

    day.timeline.push(newItem);
    const newItemIndex = day.timeline.length - 1;

    recordStateAndSave(data);

    // 自動開啟該新項目的 Modal 編輯器
    setTimeout(() => {
        openItemEditModal(dayNumber, newItemIndex);
    }, 100);
}

/**
 * HTML5 拖曳控制 (Drag & Drop)
 */
function handleDragStart(event, dayNumber, itemIndex) {
    if (!requireWritable()) return;
    draggedItemInfo = { dayNumber, itemIndex };
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', JSON.stringify(draggedItemInfo));
    if (event.currentTarget && event.currentTarget.classList) {
        event.currentTarget.classList.add('opacity-40');
    }
}

function handleDragEnd(event) {
    if (event.currentTarget && event.currentTarget.classList) {
        event.currentTarget.classList.remove('opacity-40');
    }
    draggedItemInfo = null;
}

function handleDropOnDay(event, targetDayNumber) {
    if (!requireWritable()) return;
    event.preventDefault();
    if (!draggedItemInfo) return;
    const { dayNumber, itemIndex } = draggedItemInfo;
    moveItemToDay(dayNumber, itemIndex, targetDayNumber);
    // 自動切換至目標 Day 視圖
    switchDay(targetDayNumber);
}

/**
 * 同天 (單頁) 或跨天拖曳至特定卡片位置重排 (Item-to-Item Drop)
 */
function handleItemDragOver(event) {
    event.preventDefault();
    if (event.currentTarget && event.currentTarget.classList) {
        event.currentTarget.classList.add('ring-2', 'ring-amber-400', 'bg-amber-50/30');
    }
}

function handleItemDragLeave(event) {
    if (event.currentTarget && event.currentTarget.classList) {
        event.currentTarget.classList.remove('ring-2', 'ring-amber-400', 'bg-amber-50/30');
    }
}

function handleItemDropOnItem(event, targetDayNumber, targetItemIndex) {
    if (!requireWritable()) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.currentTarget && event.currentTarget.classList) {
        event.currentTarget.classList.remove('ring-2', 'ring-amber-400', 'bg-amber-50/30');
    }
    if (!draggedItemInfo) return;

    const { dayNumber: fromDay, itemIndex: fromIdx } = draggedItemInfo;

    const data = getItineraryData();
    if (!data || !data.days) return;

    if (fromDay === targetDayNumber) {
        // 同天單頁內拖曳重排 (Same day reorder)
        const day = data.days[fromDay - 1];
        if (!day || !day.timeline) return;

        if (fromIdx === targetItemIndex) return;

        // 移出原項目並插入至目標位置
        const [moved] = day.timeline.splice(fromIdx, 1);
        day.timeline.splice(targetItemIndex, 0, moved);
        unscheduleItem(moved);

        recordStateAndSave(data);
        showToast('↕️ 已調整景點卡片順序', 'info');
    } else {
        // 跨天拖曳並插入至指定位置 (Cross day insert to specific position)
        const fromDayObj = data.days[fromDay - 1];
        const toDayObj = data.days[targetDayNumber - 1];
        if (!fromDayObj || !toDayObj || !fromDayObj.timeline || !toDayObj.timeline) return;

        const [moved] = fromDayObj.timeline.splice(fromIdx, 1);
        if (!moved) return;

        toDayObj.timeline.splice(targetItemIndex, 0, moved);
        unscheduleItem(moved);

        recordStateAndSave(data);
        showToast(`🚚 已將景點移至 Day ${targetDayNumber}`, 'success');
    }
}

/**
 * 手動新增一天 (Add Day)
 */
function addDay() {
    if (!requireWritable()) return;
    const data = getItineraryData();
    if (!data) return;
    if (!data.days) data.days = [];

    const newDayNum = data.days.length + 1;

    const newDay = {
        day_title: '新的一天',
        timeline: []
    };

    data.days.push(newDay);

    recordStateAndSave(data);

    // 異步切換至新天數視圖
    switchDay(newDayNum);

    showToast(`✨ 已新增 Day ${newDayNum}！`, 'success');
}

/**
 * 調整 Day 順序 (-1: 左/前移, 1: 右/後移)
 */
function moveDay(dayNumber, direction, event = null) {
    if (!requireWritable()) return;
    if (event) event.stopPropagation();

    const data = getItineraryData();
    if (!data || !data.days) return;

    const currentIdx = dayNumber - 1;
    if (!data.days[currentIdx]) return;

    const targetIdx = currentIdx + direction;
    if (targetIdx < 0 || targetIdx >= data.days.length) return;

    // 交換天數
    const temp = data.days[currentIdx];
    data.days[currentIdx] = data.days[targetIdx];
    data.days[targetIdx] = temp;

    recordStateAndSave(data);

    const newDayNum = targetIdx + 1;
    switchDay(newDayNum);
}

/**
 * 刪除整天 (Delete Day)
 */
function deleteDay(dayNumber, event = null) {
    if (!requireWritable()) return;
    if (event) event.stopPropagation();

    const data = getItineraryData();
    if (!data || !data.days) return;

    if (data.days.length <= 1) {
        showToast('⚠️ 最少需保留 1 天行程，無法再刪除', 'warning');
        return;
    }

    const dayObj = data.days[dayNumber - 1];
    const dayTitle = dayObj ? (dayObj.day_title || `Day ${dayNumber}`) : `Day ${dayNumber}`;

    if (!confirm(`確定要刪除「${dayTitle}」及其內的所有景點嗎？`)) {
        return;
    }

    const currentIdx = dayNumber - 1;
    if (data.days[currentIdx]) {
        data.days.splice(currentIdx, 1);
    }

    recordStateAndSave(data);

    const nextDayNum = Math.min(Math.max(currentIdx + 1, 1), data.days.length);
    switchDay(nextDayNum);

    showToast(`🗑️ 已刪除天數 (全天數已自動重新編號)`, 'info');
}

/**
 * Day 頁籤拖曳排序 (Day Tab Drag & Drop)
 */
let draggedDayNumber = null;

function handleDayTabDragStart(event, dayNumber) {
    if (!requireWritable()) return;
    draggedDayNumber = dayNumber;
    event.dataTransfer.effectAllowed = 'move';
    if (event.currentTarget && event.currentTarget.classList) {
        event.currentTarget.classList.add('opacity-40');
    }
}

function handleDayTabDragEnd(event) {
    if (event.currentTarget && event.currentTarget.classList) {
        event.currentTarget.classList.remove('opacity-40');
    }
    draggedDayNumber = null;
}

function handleDayTabDrop(event, targetDayNumber) {
    if (!requireWritable()) return;
    event.preventDefault();
    if (!draggedDayNumber || draggedDayNumber === targetDayNumber) return;

    const data = getItineraryData();
    if (!data || !data.days) return;

    const fromIdx = draggedDayNumber - 1;
    const toIdx = targetDayNumber - 1;

    if (!data.days[fromIdx] || !data.days[toIdx]) return;

    const [movedDay] = data.days.splice(fromIdx, 1);
    data.days.splice(toIdx, 0, movedDay);

    recordStateAndSave(data);

    const newTargetDayNum = toIdx + 1;
    switchDay(newTargetDayNum);
}

// 對外 API
export const voyaEditor = {
    isEditMode,
    toggleEditMode,
    openItemEditModal,
    addBulletInputRow,
    addNoteInputRow,
    saveItemModal,
    closeItemEditModal,
    openInfoModal,
    saveInfoModal,
    closeInfoModal,
    openDayModal,
    saveDayModal,
    closeDayModal,
    handleHeaderClick,
    handleDayTitleClick,
    handleItemCardClick,
    moveItem,
    moveItemToDay,
    deleteItem,
    addItem,
    addDay,
    moveDay,
    deleteDay,
    handleDragStart,
    handleDragEnd,
    handleDropOnDay,
    handleItemDragOver,
    handleItemDragLeave,
    handleItemDropOnItem,
    handleDayTabDragStart,
    handleDayTabDragEnd,
    handleDayTabDrop
};

// 復原 (紀錄本身在 services/store.js 的 undoHistory)
// 把還原後的狀態寫回目前打開、已確認可編輯的那個檔案 ID (復原、重做共用)
function saveRestoredState(state, label) {
    voyaDrive.saveItineraryToDrive(
        state.meta?.title || 'itinerary',
        state,
        getWritableFileId()
    ).catch(err => {
        console.warn('Undo/Redo 背景同步至 Drive 失敗:', err);
        showToast(endSentence(`${label}未儲存：${err.message}`), 'error', 6000);
    });
}

export const voyaUndoStack = {
    undo() {
        // 沒確認可寫的檔案不能復原 (也就不會存檔)
        if (!editModeActive || !getWritableFileId() || !voyaAuth.isLoggedIn()) return;
        const previousState = undoHistory.popPrevious();
        if (!previousState) return;
        renderItineraryData(previousState);
        undoHistory.updateButtonState();
        showToast('已復原上一次修改。', 'info');
        saveRestoredState(previousState, '復原');
    },
    // 重做：檢查、重畫、存檔都和復原相同
    redo() {
        if (!editModeActive || !getWritableFileId() || !voyaAuth.isLoggedIn()) return;
        const nextState = undoHistory.popNext();
        if (!nextState) return;
        renderItineraryData(nextState);
        undoHistory.updateButtonState();
        showToast('已重做上一次修改。', 'info');
        saveRestoredState(nextState, '重做');
    }
};

// 快捷鍵：Ctrl/Cmd+Z 復原，Ctrl/Cmd+Y 或 Ctrl/Cmd+Shift+Z 重做。
// 只在編輯模式、焦點不在輸入元件、沒有編輯視窗開著時作用。
export function handleEditShortcut(event) {
    if (!editModeActive || !(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = typeof event.key === 'string' ? event.key.toLowerCase() : '';
    const action = (key === 'z' && !event.shiftKey) ? 'undo'
        : ((key === 'z' && event.shiftKey) || (key === 'y' && !event.shiftKey)) ? 'redo' : null;
    if (!action) return;
    const target = event.target;
    if (target && typeof target.closest === 'function' && target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
    if (target && target.isContentEditable) return;
    for (const id of ['item-edit-modal', 'info-edit-modal', 'day-edit-modal']) {
        const modal = document.getElementById(id);
        if (modal && !modal.classList.contains('hidden')) return;
    }
    event.preventDefault();
    voyaUndoStack[action]();
}
if (typeof document !== 'undefined') document.addEventListener('keydown', handleEditShortcut);

// 編輯器的按鈕：工具列 (復原、編輯模式)、項目編輯視窗、時間軸項目的編輯列、天數頁籤的控制。
// 數字參數 (data-day、data-index、data-direction) 驗證不合格就什麼都不做。

// BEGIN actions
bindActions(document, {
    click: {
        'undo': () => voyaUndoStack.undo(),
        'redo': () => voyaUndoStack.redo(),
        'toggle-edit-mode': () => voyaEditor.toggleEditMode(),
        'open-info-modal': () => voyaEditor.openInfoModal(),
        'edit-header': () => voyaEditor.handleHeaderClick(),
        'edit-day-title': (el) => { const day = positiveIntParam(el, 'day'); if (day !== null) voyaEditor.handleDayTitleClick(day); },
        'close-item-modal': () => voyaEditor.closeItemEditModal(),
        'save-item-modal': () => voyaEditor.saveItemModal(),
        'add-bullet-row': () => voyaEditor.addBulletInputRow(document.getElementById('modal-edit-bullets-container')),
        'add-note-row': () => voyaEditor.addNoteInputRow(document.getElementById('modal-edit-notes-container')),
        'open-item-edit': (el) => { const p = itemParams(el); if (p) voyaEditor.openItemEditModal(p.day, p.index); },
        'move-item': (el) => { const p = itemParams(el); const d = directionParam(el, 'direction'); if (p && d !== null) voyaEditor.moveItem(p.day, p.index, d); },
        'delete-item': (el) => { const p = itemParams(el); if (p) voyaEditor.deleteItem(p.day, p.index); },
        'add-item': (el) => { const day = positiveIntParam(el, 'day'); if (day !== null) voyaEditor.addItem(day); },
        'add-day': () => voyaEditor.addDay(),
        'move-day': (el, event) => { const day = positiveIntParam(el, 'day'); const d = directionParam(el, 'direction'); if (day !== null && d !== null) voyaEditor.moveDay(day, d, event); },
        'delete-day': (el, event) => { const day = positiveIntParam(el, 'day'); if (day !== null) voyaEditor.deleteDay(day, event); },
    },
    change: {
        'move-item-to-day': (el) => { const p = itemParams(el); const to = parsePositiveInt(el.value); if (p && to !== null) voyaEditor.moveItemToDay(p.day, p.index, to); },
    },
});
// END actions
