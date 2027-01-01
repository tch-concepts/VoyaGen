/**
 * 行程匯出成 PDF (列印)。原本在 src/render.js。
 */
import { voyaSafe } from '../../ui/html.js';
import { validateItineraryData } from '../../data/validate.js';
import { showToast } from '../../ui/toast.js';
import { itineraryData } from '../../services/store.js';
import { applyTheme } from '../../ui/theme.js';
import { renderItemHtml } from './timeline.js';
import { formatDateRange, formatDayLabel } from '../../data/itinerary.js';

// 核心匯出 PDF 列印邏輯 (支援單個與批次)
export const exportItineraryToPdf = async function(itineraryOrList) {
    const esc = voyaSafe.escapeHtml;
    // 結構不合格 (例如 version、start_date 格式不對) 的行程不匯出，並提示原因
    const itineraries = (Array.isArray(itineraryOrList) ? itineraryOrList : [itineraryOrList]).filter(it => {
        const invalidMsg = validateItineraryData(it);
        if (invalidMsg) showToast(`略過無法匯出的行程：${invalidMsg}`, 'error', 5000);
        return !invalidMsg;
    });
    const printArea = document.getElementById('print-all-days-area');
    if (!printArea || itineraries.length === 0) return;

    const originalTheme = itineraryData?.meta?.theme ? itineraryData.meta.theme : null;
    const originalTitle = document.title;

    const showTransfers = localStorage.getItem('showTransfers') !== 'false';
    if (!showTransfers) {
        document.body.classList.add('hide-transfers-print');
    } else {
        document.body.classList.remove('hide-transfers-print');
    }

    for (let i = 0; i < itineraries.length; i++) {
        const itinerary = itineraries[i];
        const meta = itinerary.meta || {};
        const days = itinerary.days || [];

        applyTheme(meta.theme || 'classic');
        document.title = meta.title || "VoyaGen 旅遊行程";

        const dateRange = formatDateRange(meta.start_date, days.length);
        let htmlContent = `
            <div class="print-itinerary-section">
                <div class="print-cover">
                    <h1>${esc(meta.title || "VoyaGen 旅遊行程")}</h1>
                    <p>${esc(meta.subtitle || "✦ 旅遊行程 ✦")}</p>
                    <div class="flex items-center justify-center gap-4 text-sm mt-4 flex-wrap">
                        ${dateRange ? `<span><i class="fa-regular fa-calendar mr-1.5"></i>${esc(dateRange)}</span>` : ""}
                        ${meta.route ? `${dateRange ? '<span class="opacity-50">|</span>' : ''}<span><i class="fa-solid fa-route mr-1.5"></i>${esc(meta.route)}</span>` : ""}
                    </div>
                </div>
        `;

        for (const [dayIndex, day] of days.entries()) {
            const timeline = day.timeline || day.items || day.activities || [];
            const timelineHtml = timeline.map(item => {
                return renderItemHtml(item);
            }).join("");

            htmlContent += `
                <div class="print-day-section">
                    <div class="mb-6 border-b pb-4 border-slate-100">
                        <div class="text-amber-600 font-bold text-sm tracking-widest font-mono uppercase mb-1">${esc(formatDayLabel(meta.start_date, dayIndex))}</div>
                        <h2 class="text-2xl font-black text-indigo-900 tracking-tight">${esc(day.day_title)}</h2>
                    </div>
                    <div class="print-timeline-container relative pl-4 border-l-2">
                        ${timelineHtml}
                    </div>
                </div>
            `;
        }

        htmlContent += `</div>`;
        printArea.innerHTML = htmlContent;

        window.print();
        await new Promise(resolve => setTimeout(resolve, 500));
    }

    if (originalTheme) {
        applyTheme(originalTheme);
    }
    document.title = originalTitle;
    document.body.classList.remove('hide-transfers-print');
    printArea.innerHTML = '';
};
