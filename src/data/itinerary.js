/**
 * 出發日期、結束日期與天數的連動（不碰 DOM 的純函式）。
 * shortcut: 暫時檔，行為照搬 generator.js 的 handleDateChange／handleDaysChange；階段 7d 搬進 data/itinerary.js。
 */

// 兩個日期字串 (YYYY-MM-DD) 算天數；任一為空或結束早於出發時回傳 null（表示不更新）
function daysFromDates(startStr, endStr) {
    if (!startStr || !endStr) return null;
    const start = new Date(startStr);
    const end = new Date(endStr);
    if (end >= start) {
        const diffTime = Math.abs(end - start);
        return Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;
    }
    return null;
}

// 出發日期字串與天數算結束日期字串 (YYYY-MM-DD)；缺值或天數不是正整數時回傳 null（表示不更新）
function endDateFromDays(startStr, daysValue) {
    if (!startStr || !daysValue) return null;
    const days = parseInt(daysValue, 10);
    if (days > 0) {
        const start = new Date(startStr);
        const end = new Date(start);
        end.setDate(start.getDate() + days - 1);
        const yyyy = end.getFullYear();
        const mm = String(end.getMonth() + 1).padStart(2, '0');
        const dd = String(end.getDate()).padStart(2, '0');
        return `${yyyy}-${mm}-${dd}`;
    }
    return null;
}

export const voyaDateLink = { daysFromDates, endDateFromDays };

/**
 * 天數自動歸一化重編號 (Re-index Days)
 */
export function reindexDays(data) {
    if (!data || !data.days) return;
    data.days.forEach((day, index) => {
        const newNum = index + 1;
        day.day_number = newNum;
        if (!day.date_label || /^DAY\s*\d+$/i.test(String(day.date_label).trim())) {
            day.date_label = `DAY ${newNum}`;
        }
    });
}
