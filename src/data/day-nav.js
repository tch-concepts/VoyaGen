// 換天列的邊界判斷 (純函式)
// 是否顯示「上一天」
export const hasPrevDay = (day, total) => Number.isInteger(day) && Number.isInteger(total) && total > 1 && day > 1;
// 是否顯示「下一天」
export const hasNextDay = (day, total) => Number.isInteger(day) && Number.isInteger(total) && day >= 1 && day < total;
// 是否顯示整列 (只有 1 天就不顯示)
export const showDayNav = (total) => Number.isInteger(total) && total > 1;
// 輸入值轉成要前往的天數；不是 1 到 total 的整數就回傳 null
export function parseDayInput(raw, total) {
    const s = String(raw == null ? '' : raw).trim();
    if (!/^\d{1,6}$/.test(s)) return null;
    const n = Number(s);
    return (n >= 1 && n <= total) ? n : null;
}
