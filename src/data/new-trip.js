/**
 * 新增行程：由視窗的欄位做出一份新的行程資料 (純資料)。
 */
import { isRealDate } from './itinerary.js';
import { THEME_NAMES, CURRENT_VERSION } from './validate.js';

export const DEFAULT_DAYS = 3;
export const MIN_DAYS = 1;
export const MAX_DAYS = 60;
export const DEFAULT_TITLE = '未命名行程';
export const DAYS_RANGE_MSG = '天數須介於 1 至 60 天';
export const DEFAULT_THEME = 'classic';
export const NEW_DAY_TITLE = '新的一天';

// 天數欄位 (文字或數字) -> 1 到 60 的整數；不合格回傳 null
export function parseDays(value) {
    const text = String(value === null || value === undefined ? '' : value).trim();
    if (!/^\d{1,3}$/.test(text)) return null;
    const n = Number(text);
    return n >= MIN_DAYS && n <= MAX_DAYS ? n : null;
}

/**
 * 做出新行程：version、meta (title；有填才寫 start_date；theme)、N 天，每天標題「新的一天」、項目清單是空的。
 * title 空白就用預設標題「未命名行程」；days 要先用 parseDays 取得。
 */
export function buildNewTrip({ title, startDate = '', days = DEFAULT_DAYS, theme = DEFAULT_THEME }) {
    const meta = { title: String(title === null || title === undefined ? '' : title).trim() || DEFAULT_TITLE };
    if (isRealDate(startDate)) meta.start_date = startDate;
    meta.theme = THEME_NAMES.includes(theme) ? theme : DEFAULT_THEME;
    return {
        version: CURRENT_VERSION,
        meta,
        days: Array.from({ length: days }, () => ({ day_title: NEW_DAY_TITLE, timeline: [] }))
    };
}
