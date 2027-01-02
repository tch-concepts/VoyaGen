import { voyaSafe } from '../../ui/html.js';
import { toPositiveInt } from '../../data/validate.js';
import { formatDayLabel } from '../../data/itinerary.js';
import { formatDurationText, formatTimeText, timeState } from '../../data/time.js';
import { voyaEditor } from './editor.js';
import { showToast } from '../../ui/toast.js';
import { getItineraryData, itineraryData } from '../../services/store.js';
import { bindActions, itemParams, parsePositiveInt } from '../../ui/actions.js';
import { hasPrevDay, hasNextDay, showDayNav, parseDayInput } from '../../data/day-nav.js';

// 編輯模式下，可以點的文字後面加的淡色鉛筆圖示
const EDIT_PENCIL_HTML = '<i class="edit-pencil fa-solid fa-pen text-xs opacity-40 ml-2"></i>';

// 渲染單個行程時間軸項目
export function renderItemHtml(item, colorTheme = '', dayNum = null, itemIdx = null) {
    // 行程檔的值一律先過濾再拼進 HTML；dayNum / itemIdx 必須是整數才會進事件程式
    const esc = voyaSafe.escapeHtml;
    colorTheme = voyaSafe.safeColorTheme(colorTheme);
    dayNum = toPositiveInt(dayNum);
    itemIdx = (Number.isSafeInteger(itemIdx) && itemIdx >= 0) ? itemIdx : null;
    let classes = "";
    let dotClass = "";
    const itemClass = (colorTheme && colorTheme !== 'amber')
        ? `timeline-item-${colorTheme}`
        : 'timeline-item-theme';
    
    // highlight: true 一律用重點樣式，不論類型；重點的交通項目也不會被「顯示交通」開關和列印隱藏
    if (item.highlight === true) {
        classes = `${itemClass} milestone-highlight rounded-xl p-4 mb-6 border-l-4 border-transparent shadow-sm`;
        dotClass = "timeline-dot";
    } else if (item.type === "transfer") {
        classes = "timeline-item-transfer transfer-muted";
        dotClass = "timeline-dot-transfer";
    } else {
        classes = itemClass;
        dotClass = "timeline-dot";
    }
    
    let mapHtml = "";
    const mapUrl = voyaSafe.safeHttpsUrl(item.map_link);
    if (mapUrl) {
        mapHtml = `
            <a href="${esc(mapUrl)}" target="_blank" rel="noopener noreferrer" class="ml-1 tap-area map-link-${colorTheme || 'theme'}" title="Google Maps導航">
                <i class="fa-solid fa-location-dot"></i>
            </a>
        `;
    }
    
    let descHtml = "";
    if (item.description) {
        descHtml = `<p class="text-slate-600 text-sm">${esc(item.description)}</p>`;
    }
    
    let bulletHtml = "";
    const bullets = item.bullets || [];
    if (bullets.length > 0) {
        bulletHtml = `
            <ul class="bullet-list text-slate-600 text-sm mt-1">
                ${bullets.map(b => `<li>${esc(b)}</li>`).join("")}
            </ul>
        `;
    }
    
    let notesHtml = "";
    const notes = item.notes || [];
    if (notes.length > 0) {
        notesHtml = notes.map(note => {
            const noteClass = (colorTheme && colorTheme !== 'amber') ? `note-box-${colorTheme}` : "";
            const iconClass = voyaSafe.safeIconClass(note.icon);
            const iconStyle = !noteClass ? `style="color: var(--color-accent-primary)"` : "";

            return `
                <div class="note-box ${noteClass} text-xs p-3.5 rounded-lg flex items-start mt-3 shadow-sm">
                    <i class="${esc(iconClass)} text-[14px] mr-2 shrink-0 mt-0.5" ${iconStyle}></i>
                    <div>
                        <span class="font-bold block mb-0.5">${esc(note.title)}</span>
                        ${esc(note.content)}
                    </div>
                </div>
            `;
        }).join("");
    }
    
    const isEdit = (voyaEditor.isEditMode() && dayNum !== null && itemIdx !== null);
    // 編輯模式：第一行文字右邊留給右上角的按鈕
    const timeClass = isEdit ? 'text-amber-600 font-bold text-sm mb-1 tracking-wider font-mono pr-32' : 'text-amber-600 font-bold text-sm mb-1 tracking-wider font-mono';
    const titleClass = isEdit ? 'text-lg font-bold text-slate-800 mb-1 leading-snug pr-32 flex items-baseline' : 'text-lg font-bold text-slate-800 mb-1 leading-snug';

    // 時間三種狀態：完整 / 只有時間點 / 時間待定 (沙漏圖示 + 分鐘 + 小標籤；0 分鐘只有小標籤)
    let timeHtml;
    if (timeState(item) === 'pending') {
        // 行程時間大於 0：沙漏 + 分鐘 + 標籤；等於 0：只顯示標籤
        const durationHtml = item.duration > 0 ? `<i class="fa-solid fa-hourglass-half mr-1"></i>${esc(formatDurationText(item.duration))} ` : '';
        timeHtml = `<div class="${timeClass}">${durationHtml}<span class="ml-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 text-[11px] font-bold tracking-normal">時間待定</span></div>`;
    } else {
        timeHtml = `<div class="${timeClass}">${esc(formatTimeText(item))}</div>`;
    }

    // 編輯模式的卡片按鈕：左邊拖曳把手；右上角一排半透明小圖示 (上移、下移、移至天數、刪除)，滑過變清楚。
    // 「移至天數」是圖示按鈕，上面疊一個透明的原生選單：按了就跳出天數清單 (手機上是系統的選單)。
    let editControlsHtml = "";
    if (isEdit) {
        const days = getItineraryData()?.days ? getItineraryData().days : [];
        // 第幾天就是順序 (從 1 起算)，檔案裡不存 day_number
        const dayOptions = days.map((d, i) => `<option value="${i + 1}" ${i + 1 === dayNum ? 'disabled' : ''}>Day ${i + 1}</option>`).join('');
        const iconBase = 'w-6 h-6 rounded-md flex items-center justify-center text-[11px] bg-white/80 border border-slate-200/80 text-slate-500 hover:bg-white transition-colors';
        const iconBtn = `${iconBase} hover:text-slate-800`;

        editControlsHtml = `
            <div class="flex justify-end gap-5 mb-1 md:mb-0 md:absolute md:top-2 md:right-2 md:gap-1 md:items-center opacity-50 hover:opacity-100 focus-within:opacity-100 transition-opacity">
                <button type="button" ${voyaSafe.actionAttrs('move-item', { day: dayNum, index: itemIdx, direction: -1 })} class="${iconBtn} tap-area" title="上移" aria-label="上移"><i class="fa-solid fa-chevron-up"></i></button>
                <button type="button" ${voyaSafe.actionAttrs('move-item', { day: dayNum, index: itemIdx, direction: 1 })} class="${iconBtn} tap-area" title="下移" aria-label="下移"><i class="fa-solid fa-chevron-down"></i></button>
                <span class="relative ${iconBtn}" title="移至天數">
                    <i class="fa-solid fa-calendar-day"></i>
                    <select ${voyaSafe.actionAttrs('move-item-to-day', { day: dayNum, index: itemIdx })} class="absolute -inset-2.5 md:inset-0 w-auto h-auto opacity-0 cursor-pointer" aria-label="移至天數">
                        <option value="">移至天數...</option>
                        ${dayOptions}
                    </select>
                </span>
                <button type="button" ${voyaSafe.actionAttrs('delete-item', { day: dayNum, index: itemIdx })} class="${iconBase} tap-area md:ml-3 hover:text-rose-600" title="刪除" aria-label="刪除"><i class="fa-solid fa-trash-can"></i></button>
            </div>
        `;
    }
    const baseClass = (colorTheme && colorTheme !== 'amber') ? '' : 'timeline-item';
    // 編輯模式：整張卡片可以點 (開編輯視窗)，滑過時顯示手形游標與淡淡的外框
    const editCardClass = isEdit ? 'relative cursor-pointer edit-card' : '';
    // 拖曳符號：編輯模式下放在標題文字前面，和標題同一行
    const gripHtml = isEdit ? '<span class="text-slate-300 cursor-grab text-xs mr-2 shrink-0" title="拖曳"><i class="fa-solid fa-grip-vertical"></i></span>' : '';
    const dragAttrs = isEdit ? `draggable="true"${voyaSafe.actionAttrs('timeline-item', { day: dayNum, index: itemIdx })}` : '';

    return `
        <div class="${[baseClass, classes, editCardClass].filter(Boolean).join(' ')}" ${dragAttrs}>
            ${editControlsHtml}
            <div class="${dotClass}"></div>
            ${timeHtml}
            <h3 class="${titleClass}">
                ${gripHtml}<span>${esc(item.title)}${mapHtml}</span>
            </h3>
            ${descHtml}
            ${bulletHtml}
            ${notesHtml}
        </div>
    `;
}

// 每天內容最下方的換天列：上一天、天數輸入框、下一天 (只有 1 天時不顯示)
function renderDayNavHtml(dayNum, total) {
    if (!showDayNav(total)) return '';
    const btnClass = 'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-xl px-3 h-11 md:h-9 text-xs font-bold shadow-sm transition-all cursor-pointer whitespace-nowrap';
    const prev = hasPrevDay(dayNum, total)
        ? `<button type="button" ${voyaSafe.actionAttrs('day-nav-step', { delta: -1 })} class="${btnClass}" aria-label="上一天">‹ 上一天</button>`
        : '';
    const next = hasNextDay(dayNum, total)
        ? `<button type="button" ${voyaSafe.actionAttrs('day-nav-step', { delta: 1 })} class="${btnClass}" aria-label="下一天">下一天 ›</button>`
        : '';
    return `
        <div class="mt-8 pt-4 border-t border-slate-100 grid grid-cols-[1fr_auto_1fr] items-center gap-2 print:hidden">
            <div class="justify-self-start">${prev}</div>
            <div class="flex items-center gap-1 text-xs font-bold text-slate-600 whitespace-nowrap">
                <input type="text" inputmode="numeric" value="${dayNum}" ${voyaSafe.actionAttrs('day-nav-input', { current: dayNum })} class="w-11 h-11 md:w-10 md:h-9 text-center text-xs font-bold border border-slate-200 rounded-xl bg-white" aria-label="輸入天數">
                <span>/ ${total}</span>
            </div>
            <div class="justify-self-end">${next}</div>
        </div>
    `;
}

// 換到指定天數並捲回最上方 (行程標題)
function goToDay(dayNum) {
    switchDay(dayNum);
    const title = document.getElementById('trip-title');
    if (title && typeof title.scrollIntoView === 'function') title.scrollIntoView({ block: 'start' });
}
// 切換天數
export function switchDay(dayNum) {
    // dayNum 會進 id 和事件程式，只收正整數
    dayNum = toPositiveInt(dayNum);
    if (dayNum === null) return;
    localStorage.setItem('selectedDay', dayNum);

    document.querySelectorAll('.day-btn').forEach(btn => {
        btn.classList.remove('active');
        btn.classList.add('text-slate-600', 'border-slate-100', 'hover:bg-slate-50');
    });

    const activeBtn = document.getElementById('btn-day' + dayNum);
    if (activeBtn) {
        activeBtn.classList.remove('text-slate-600', 'border-slate-100', 'hover:bg-slate-50');
        activeBtn.classList.add('active');
    }

    const dayContentArea = document.getElementById('day-content-area');
    if (!dayContentArea || !itineraryData) return;

    const days = itineraryData.days || [];
    const dayData = days[dayNum - 1];
    if (!dayData) {
        dayContentArea.innerHTML = `<div class="p-8 bg-rose-50 text-rose-600 rounded-xl font-bold text-center">找不到 Day ${dayNum} 行程內容</div>`;
        return;
    }

    const timeline = dayData.timeline || dayData.items || dayData.activities || [];
    let timelineHtml = timeline.map((item, index) => {
        return renderItemHtml(item, '', dayNum, index);
    }).join("");

    if (voyaEditor.isEditMode()) {
        timelineHtml += `
            <div class="mt-8 pt-4 border-t border-dashed border-slate-200 text-center">
                <button ${voyaSafe.actionAttrs('add-item', { day: dayNum })} class="btn-theme-soft px-5 py-2.5 rounded-xl text-xs font-bold transition-all shadow-sm flex items-center gap-2 mx-auto cursor-pointer">
                    <i class="fa-solid fa-plus text-xs"></i>
                    新增項目
                </button>
            </div>
        `;
    }

    timelineHtml += renderDayNavHtml(dayNum, days.length);

    // 編輯模式：當日標題可以點 (開當日視窗)
    const dayTitleAttrs = voyaEditor.isEditMode() ? voyaSafe.actionAttrs('edit-day-title', { day: dayNum }) : '';
    const dayTitleClass = voyaEditor.isEditMode()
        ? 'text-2xl font-black text-theme-dark tracking-tight cursor-pointer rounded-lg hover:bg-slate-100'
        : 'text-2xl font-black text-theme-dark tracking-tight';
    const dayHeaderHtml = `
        <div class="mb-6 border-b pb-4 border-slate-100 flex items-center justify-between">
            <div>
                <div class="text-amber-600 font-bold text-base tracking-widest font-mono uppercase mb-1.5">${voyaSafe.escapeHtml(formatDayLabel(itineraryData.meta && itineraryData.meta.start_date, dayNum - 1))}</div>
                <h2${dayTitleAttrs} class="${dayTitleClass}">${voyaSafe.escapeHtml(dayData.day_title)}${voyaEditor.isEditMode() ? EDIT_PENCIL_HTML : ''}</h2>
            </div>
        </div>
    `;

    dayContentArea.innerHTML = `<div class="animate-fade-in">${dayHeaderHtml} ${timelineHtml}</div>`;

    syncTransferToggle();
}

// 「顯示交通」圖示鈕：編輯模式強制按下並停用；離開後回到原本的偏好 (localStorage，預設隱藏)
export function syncTransferToggle() {
    const toggleEl = document.getElementById('transfer-toggle');
    if (toggleEl) {
        const forced = voyaEditor.isEditMode();
        const saved = localStorage.getItem('showTransfers');
        toggleEl.disabled = forced;
        toggleEl.setAttribute('aria-disabled', String(forced));
        applyTransferToggle(forced ? true : saved === 'true');
    } else {
        applyTransferVisibility(true);
    }
}

// 更新按鈕外觀、提示與 aria，並套用到時間軸
function applyTransferToggle(on) {
    const el = document.getElementById('transfer-toggle');
    const label = on ? '隱藏交通' : '顯示交通';
    el.setAttribute('aria-pressed', String(on));
    el.setAttribute('aria-label', label);
    el.setAttribute('data-tooltip', label);
    el.classList.toggle('btn-theme', on);
    for (const c of ['bg-white', 'text-slate-400', 'border-slate-200', 'opacity-70']) el.classList.toggle(c, !on);
    el.classList.toggle('border-transparent', on);
    if (!voyaEditor.isEditMode()) localStorage.setItem('showTransfers', on);
    applyTransferVisibility(on);
}

function applyTransferVisibility(on) {
    document.querySelectorAll('.timeline-item-transfer').forEach(el => {
        el.classList.toggle('hidden', !on);
    });
}

// 點擊切換交通隱藏與顯示
export function toggleTransfers() {
    const el = document.getElementById('transfer-toggle');
    if (!el || el.disabled) return;
    const on = el.getAttribute('aria-pressed') !== 'true';
    applyTransferToggle(on);
    showToast(on ? '已顯示交通' : '已隱藏交通', 'info');
}
// 編輯模式下時間軸項目的拖曳 (項目放開在另一個項目上，換位置)，以及點卡片開編輯視窗
// BEGIN actions
bindActions(document, {
    click: {
        'timeline-item': (el, event) => voyaEditor.handleItemCardClick(el, event),
        'day-nav-step': (el) => {
            const cur = parsePositiveInt(localStorage.getItem('selectedDay')) || 1;
            const delta = el.getAttribute('data-delta') === '-1' ? -1 : 1;
            goToDay(cur + delta);
        },
    },
    change: {
        'day-nav-input': (el) => {
            const total = ((itineraryData && itineraryData.days) || []).length;
            const cur = parsePositiveInt(el.getAttribute('data-current'));
            const target = parseDayInput(el.value, total);
            if (target === null || target === cur) { el.value = cur; return; }
            goToDay(target);
        },
    },
    dragstart: {
        'timeline-item': (el, event) => { const p = itemParams(el); if (p) voyaEditor.handleDragStart(event, p.day, p.index); },
    },
    dragend: {
        'timeline-item': (el, event) => voyaEditor.handleDragEnd(event),
    },
    dragover: {
        'timeline-item': (el, event) => voyaEditor.handleItemDragOver(event),
    },
    dragleave: {
        'timeline-item': (el, event) => voyaEditor.handleItemDragLeave(event),
    },
    drop: {
        'timeline-item': (el, event) => { const p = itemParams(el); if (p) voyaEditor.handleItemDropOnItem(event, p.day, p.index); },
    },
});
// END actions
