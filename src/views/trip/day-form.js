/**
 * 當日視窗：編輯某一天的標題 (day_title)。
 */
import { recordStateAndSave, requireWritable } from './editor.js';
import { getItineraryData, getWritableFileId, voyaSession } from '../../services/store.js';
import { showToast } from '../../ui/toast.js';
import { bindActions } from '../../ui/actions.js';
import { formatDayLabel } from '../../data/itinerary.js';

let editingDay = null; // { dayNumber, fileId, ctx }

export function openDayModal(dayNumber) {
    if (!requireWritable()) return;
    const data = getItineraryData();
    if (!data || !data.days) return;
    const day = data.days[dayNumber - 1];
    if (!day) return;

    editingDay = { dayNumber, fileId: getWritableFileId(), ctx: voyaSession.capture() };

    // 視窗標題用畫面上現有的日期寫法 (沒有出發日就只有 Day N)
    const heading = document.getElementById('modal-day-heading');
    if (heading) heading.textContent = formatDayLabel(data.meta && data.meta.start_date, dayNumber - 1);
    const title = document.getElementById('modal-day-title');
    if (title) title.value = day.day_title || '';

    const modal = document.getElementById('day-edit-modal');
    if (modal) modal.classList.remove('hidden');
}

export function closeDayModal() {
    const modal = document.getElementById('day-edit-modal');
    if (modal) modal.classList.add('hidden');
    editingDay = null;
    const title = document.getElementById('modal-day-title');
    if (title) title.value = '';
}

export function saveDayModal() {
    if (!requireWritable()) return;
    if (!editingDay) return;

    // 視窗必須是在同一個檔案、同一個登入狀態、同一份畫面上打開的
    if (!voyaSession.isCurrent(editingDay.ctx) || editingDay.fileId !== getWritableFileId()) {
        closeDayModal();
        showToast('行程或登入狀態已經換了，這次編輯沒有儲存。', 'info', 5000);
        return;
    }

    const data = getItineraryData();
    if (!data || !data.days) return;
    const day = data.days[editingDay.dayNumber - 1];
    if (!day) return;

    const input = document.getElementById('modal-day-title');
    const newTitle = input ? input.value.trim() : '';
    if (!newTitle) {
        showToast('請輸入標題。', 'error');
        return;
    }

    day.day_title = newTitle;
    closeDayModal();
    recordStateAndSave(data); // 一次儲存 = 一步復原
    showToast('標題已更新。', 'success');
}

// BEGIN actions
bindActions(document, {
    click: {
        'close-day-modal': () => closeDayModal(),
        'save-day-modal': () => saveDayModal(),
    },
});
// END actions
