// 渲染單個行程時間軸項目
function renderItemHtml(item, colorTheme = '', dayNum = null, itemIdx = null) {
    // 行程檔的值一律先過濾再拼進 HTML；dayNum / itemIdx 必須是整數才會進事件程式
    const esc = voyaSafe.escapeHtml;
    colorTheme = voyaSafe.safeColorTheme(colorTheme);
    dayNum = voyaSafe.toPositiveInt(dayNum);
    itemIdx = (Number.isSafeInteger(itemIdx) && itemIdx >= 0) ? itemIdx : null;
    let classes = "";
    let dotClass = "";
    const itemClass = (colorTheme && colorTheme !== 'amber')
        ? `timeline-item-${colorTheme}`
        : 'timeline-item-theme';
    
    if (item.type === "transfer") {
        classes = "timeline-item-transfer";
        dotClass = "timeline-dot-transfer";
    } else if (item.type === "milestone") {
        classes = `${itemClass} milestone-highlight rounded-xl p-4 mb-6 border-l-4 border-transparent shadow-sm`;
        dotClass = "timeline-dot";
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
    
    const isEdit = (window.voyaEditor && typeof window.voyaEditor.isEditMode === 'function' && window.voyaEditor.isEditMode() && dayNum !== null && itemIdx !== null);

    let editBarHtml = "";
    if (isEdit) {
        const days = (typeof window.getItineraryData === 'function' && window.getItineraryData()?.days) ? window.getItineraryData().days : [];
        const dayOptions = days.filter(d => voyaSafe.toPositiveInt(d.day_number) !== null).map(d => `<option value="${d.day_number}" ${d.day_number === dayNum ? 'disabled' : ''}>Day ${d.day_number}</option>`).join('');

        editBarHtml = `
            <div class="edit-action-bar bg-amber-500 text-white rounded-lg px-2.5 py-1 mb-2.5 flex items-center justify-between text-xs shadow-sm">
                <div class="flex items-center gap-1.5">
                    <span class="font-bold text-[11px] opacity-90 cursor-grab"><i class="fa-solid fa-grip-vertical"></i> 拖曳</span>
                    <button onclick="voyaEditor.openItemEditModal(${dayNum}, ${itemIdx})" class="hover:bg-amber-600 px-2 py-0.5 rounded transition-colors font-bold flex items-center gap-1" title="編輯細節"><i class="fa-solid fa-pen"></i> 編輯</button>
                    <button onclick="voyaEditor.moveItem(${dayNum}, ${itemIdx}, -1)" class="hover:bg-amber-600 px-1.5 py-0.5 rounded transition-colors" title="上移"><i class="fa-solid fa-chevron-up"></i></button>
                    <button onclick="voyaEditor.moveItem(${dayNum}, ${itemIdx}, 1)" class="hover:bg-amber-600 px-1.5 py-0.5 rounded transition-colors" title="下移"><i class="fa-solid fa-chevron-down"></i></button>
                </div>
                <div class="flex items-center gap-1.5">
                    <select onchange="if(this.value){ voyaEditor.moveItemToDay(${dayNum}, ${itemIdx}, this.value); }" class="bg-amber-600 hover:bg-amber-700 text-white text-[11px] rounded px-1.5 py-0.5 border-none outline-none font-bold cursor-pointer">
                        <option value="">🚚 移至天數...</option>
                        ${dayOptions}
                    </select>
                    <button onclick="voyaEditor.deleteItem(${dayNum}, ${itemIdx})" class="hover:bg-rose-600 px-2 py-0.5 rounded transition-colors text-white font-bold" title="刪除"><i class="fa-solid fa-trash-can"></i></button>
                </div>
            </div>
        `;
    }

    const baseClass = (colorTheme && colorTheme !== 'amber') ? '' : 'timeline-item';
    const dragAttrs = isEdit ? `draggable="true" ondragstart="voyaEditor.handleDragStart(event, ${dayNum}, ${itemIdx})" ondragend="voyaEditor.handleDragEnd(event)" ondragover="voyaEditor.handleItemDragOver(event)" ondragleave="voyaEditor.handleItemDragLeave(event)" ondrop="voyaEditor.handleItemDropOnItem(event, ${dayNum}, ${itemIdx})"` : '';

    return `
        <div class="${[baseClass, classes].filter(Boolean).join(' ')}" ${dragAttrs}>
            ${editBarHtml}
            <div class="${dotClass}"></div>
            <div class="text-amber-600 font-bold text-sm mb-1 tracking-wider font-mono">${esc(item.time)}</div>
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

// 讓 Node 測試可以呼叫 (瀏覽器裡函式本來就是全域的)
if (typeof globalThis !== 'undefined') {
    globalThis.renderItemHtml = renderItemHtml;
}
