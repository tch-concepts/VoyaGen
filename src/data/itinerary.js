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
 * 每天的日期：行程只存出發日 start_date (YYYY-MM-DD)，第 N 天 = start_date + (N-1) 天。
 * 全部用 UTC 計算，不受時區與夏令時間影響。
 */
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

// 是不是真實存在的日期 (YYYY-MM-DD；2027-02-30 不算)
export function isRealDate(value) {
    const m = typeof value === 'string' ? DATE_PATTERN.exec(value) : null;
    if (!m) return false;
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const date = new Date(Date.UTC(y, mo - 1, d));
    return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

// 出發日往後第 offset 天的 Date (UTC)；出發日不合法回傳 null
function dateAt(startDate, offset) {
    if (!isRealDate(startDate)) return null;
    const [y, mo, d] = startDate.split('-').map(Number);
    return new Date(Date.UTC(y, mo - 1, d + offset));
}

// 第 dayIndex 天 (從 0 起算) 的日期文字 YYYY-MM-DD
export function dayDateText(startDate, dayIndex) {
    const date = dateAt(startDate, dayIndex);
    return date ? date.toISOString().slice(0, 10) : '';
}

// '3/20 (五)'
export function formatMonthDay(startDate, dayIndex) {
    const date = dateAt(startDate, dayIndex);
    return date ? `${date.getUTCMonth() + 1}/${date.getUTCDate()} (${WEEKDAYS[date.getUTCDay()]})` : '';
}

// 每天標題上方的日期：'Day 1 — 3/20 (五)' (和舊範本的 date_label 同形式)
export function formatDayLabel(startDate, dayIndex) {
    const md = formatMonthDay(startDate, dayIndex);
    return md ? `Day ${dayIndex + 1} — ${md}` : `Day ${dayIndex + 1}`;
}

// 行程頁頂部的起訖日期：'3/20 - 3/24' (和舊範本的 date_range 同形式)
export function formatDateRange(startDate, dayCount) {
    const first = dateAt(startDate, 0);
    const last = dateAt(startDate, Math.max(dayCount, 1) - 1);
    if (!first || !last) return '';
    return `${first.getUTCMonth() + 1}/${first.getUTCDate()} - ${last.getUTCMonth() + 1}/${last.getUTCDate()}`;
}

// 今天的日期 YYYY-MM-DD (本機時區)，存檔時寫進 meta.last_updated
export function todayText(now = new Date()) {
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

// 舊格式外面多包一層 ({ itinerary: {...} } 或 { data: {...} })：取出裡面的行程，
// 外層其他欄位 (不認得的也一樣) 併到最上層保留，存檔時不丟；同名時以裡面的為準
export function unwrapItinerary(parsed) {
    if (!parsed || typeof parsed !== 'object' || parsed.days) return parsed;
    for (const key of ['itinerary', 'data']) {
        const inner = parsed[key];
        if (inner && inner.days) {
            const { [key]: _wrapper, ...rest } = parsed;
            return { ...rest, ...inner };
        }
    }
    return parsed;
}

// 編輯視窗收集備註：rows 是畫面上每一列 { index: 原本在 item.notes 的位置 (新增的列為 -1), title, icon, content }；
// 有原本的備註就保留它不認得的欄位，只換 title、icon、content
export function collectNotes(rows, oldNotes) {
    const old = Array.isArray(oldNotes) ? oldNotes : [];
    return rows.map(({ index, title, icon, content }) => {
        const orig = (Number.isInteger(index) && old[index] && typeof old[index] === 'object') ? old[index] : {};
        return { ...orig, title, icon, content };
    });
}