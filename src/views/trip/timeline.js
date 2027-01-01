import { voyaSafe } from '../../ui/html.js';
import { toPositiveInt } from '../../data/validate.js';
import { formatDayLabel } from '../../data/itinerary.js';
import { formatDurationText, formatTimeText, timeState } from '../../data/time.js';
import { voyaEditor } from './editor.js';
import { getItineraryData, itineraryData } from '../../services/store.js';
import { bindActions, itemParams } from '../../ui/actions.js';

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
        classes = "timeline-item-transfer";
        dotClass = "timeline-dot-transfer";
    } else {
        classes = itemClass;
        dotClass = "timeline-dot";
    }
    
    let mapHtml = "";
    const mapUrl = voyaSafe.safeHttpsUrl(item.map_link);
    if (mapUrl) {
        mapHtml = `
            <a href="${esc(mapUrl)}" target="_blank" rel="noopener noreferrer" class="ml-1 map-link-${colorTheme || 'theme'}" title="Google Maps導航">
                <i class="fa-solid fa-location-dot text-[10px]"></i>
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
    
    // 時間三種狀態：完整 / 只有時間點 / 時間待定 (沙漏圖示 + 分鐘 + 小標籤；0 分鐘只有小標籤)
    let timeHtml;
    if (timeState(item) === 'pending') {
        // 行程時間大於 0：沙漏 + 分鐘 + 標籤；等於 0：只顯示標籤
        const durationHtml = item.duration > 0 ? `<i class="fa-solid fa-hourglass-half mr-1"></i>${esc(formatDurationText(item.duration))} ` : '';
        timeHtml = `<div class="text-amber-600 font-bold text-sm mb-1 tracking-wider font-mono">${durationHtml}<span class="ml-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 text-[11px] font-bold tracking-normal">時間待定</span></div>`;
    } else {
        timeHtml = `<div class="text-amber-600 font-bold text-sm mb-1 tracking-wider font-mono">${esc(formatTimeText(item))}</div>`;
    }

    const isEdit = (voyaEditor.isEditMode() && dayNum !== null && itemIdx !== null);

    let editBarHtml = "";
    if (isEdit) {
        const days = getItineraryData()?.days ? getItineraryData().days : [];
        // 第幾天就是順序 (從 1 起算)，檔案裡不存 day_number
        const dayOptions = days.map((d, i) => `<option value="${i + 1}" ${i + 1 === dayNum ? 'disabled' : ''}>Day ${i + 1}</option>`).join('');

        editBarHtml = `
            <div class="edit-action-bar bg-amber-500 text-white rounded-lg px-2.5 py-1 mb-2.5 flex items-center justify-between gap-4 text-xs shadow-sm">
                <div class="flex items-center gap-1.5">
                    <span class="font-bold text-[11px] opacity-90 cursor-grab"><i class="fa-solid fa-grip-vertical"></i> 拖曳</span>
                    <button ${voyaSafe.actionAttrs('move-item', { day: dayNum, index: itemIdx, direction: -1 })} class="hover:bg-amber-600 px-1.5 py-0.5 rounded transition-colors" title="上移"><i class="fa-solid fa-chevron-up"></i></button>
                    <button ${voyaSafe.actionAttrs('move-item', { day: dayNum, index: itemIdx, direction: 1 })} class="hover:bg-amber-600 px-1.5 py-0.5 rounded transition-colors" title="下移"><i class="fa-solid fa-chevron-down"></i></button>
                    <select ${voyaSafe.actionAttrs('move-item-to-day', { day: dayNum, index: itemIdx })} class="bg-amber-600 hover:bg-amber-700 text-white text-[11px] rounded px-1.5 py-0.5 border-none outline-none font-bold cursor-pointer">
                        <option value="">🚚 移至天數...</option>
                        ${dayOptions}
                    </select>
                </div>
                <div class="flex items-center gap-4">
                    <button ${voyaSafe.actionAttrs('open-item-edit', { day: dayNum, index: itemIdx })} class="hover:bg-amber-600 px-2 py-0.5 rounded transition-colors font-bold flex items-center gap-1" title="編輯細節"><i class="fa-solid fa-pen"></i> 編輯</button>
                    <button ${voyaSafe.actionAttrs('delete-item', { day: dayNum, index: itemIdx })} class="hover:bg-rose-600 px-2 py-0.5 rounded transition-colors text-white font-bold" title="刪除"><i class="fa-solid fa-trash-can"></i></button>
                </div>
            </div>
        `;
    }

    const baseClass = (colorTheme && colorTheme !== 'amber') ? '' : 'timeline-item';
    // 編輯模式：整張卡片可以點 (開編輯視窗)，滑過時顯示手形游標與淡淡的外框
    const editCardClass = isEdit ? 'cursor-pointer hover:ring-2 hover:ring-amber-300' : '';
    const dragAttrs = isEdit ? `draggable="true"${voyaSafe.actionAttrs('timeline-item', { day: dayNum, index: itemIdx })}` : '';

    return `
        <div class="${[baseClass, classes, editCardClass].filter(Boolean).join(' ')}" ${dragAttrs}>
            ${editBarHtml}
            <div class="${dotClass}"></div>
            ${timeHtml}
            <h3 class="text-lg font-bold text-slate-800 mb-1 leading-snug">
                ${esc(item.title)}
                ${mapHtml}
            </h3>
            ${descHtml}
            ${bulletHtml}
            ${notesHtml}
        </div>
    `;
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
                <button ${voyaSafe.actionAttrs('add-item', { day: dayNum })} class="bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 px-5 py-2.5 rounded-xl text-xs font-bold transition-all shadow-sm flex items-center gap-2 mx-auto cursor-pointer">
                    <i class="fa-solid fa-plus text-xs"></i>
                    新增 Day ${dayNum} 行程景點
                </button>
            </div>
        `;
    }

    // 編輯模式：當日標題可以點 (開當日視窗)
    const dayTitleAttrs = voyaEditor.isEditMode() ? voyaSafe.actionAttrs('edit-day-title', { day: dayNum }) : '';
    const dayTitleClass = voyaEditor.isEditMode()
        ? 'text-2xl font-black text-indigo-900 tracking-tight cursor-pointer rounded-lg hover:bg-slate-100'
        : 'text-2xl font-black text-indigo-900 tracking-tight';
    const dayHeaderHtml = `
        <div class="mb-6 border-b pb-4 border-slate-100 flex items-center justify-between">
            <div>
                <div class="text-amber-600 font-bold text-base tracking-widest font-mono uppercase mb-1.5">${voyaSafe.escapeHtml(formatDayLabel(itineraryData.meta && itineraryData.meta.start_date, dayNum - 1))}</div>
                <h2${dayTitleAttrs} class="${dayTitleClass}">${voyaSafe.escapeHtml(dayData.day_title)}</h2>
            </div>
        </div>
    `;

    dayContentArea.innerHTML = `<div class="animate-fade-in">${dayHeaderHtml} ${timelineHtml}</div>`;

    const toggleEl = document.getElementById('transfer-toggle');
    if (toggleEl && localStorage.getItem('showTransfers') !== null) {
        toggleEl.checked = localStorage.getItem('showTransfers') === 'true';
    }

    toggleTransfers();
}

// 切換交通隱藏與顯示
export function toggleTransfers() {
    const toggleElement = document.getElementById('transfer-toggle');
    if (!toggleElement) return;

    const isChecked = toggleElement.checked;
    localStorage.setItem('showTransfers', isChecked);

    document.querySelectorAll('.timeline-item-transfer').forEach(el => {
        el.classList.toggle('hidden', !isChecked);
    });
}

// 編輯模式下時間軸項目的拖曳 (項目放開在另一個項目上，換位置)，以及點卡片開編輯視窗
// BEGIN actions
bindActions(document, {
    click: {
        'timeline-item': (el, event) => voyaEditor.handleItemCardClick(el, event),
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
