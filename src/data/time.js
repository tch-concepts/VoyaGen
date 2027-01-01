/**
 * 項目的時間 (純資料，不碰畫面)。
 * 三種狀態：完整 (start_time + end_time)、只有時間點 (只有 start_time)、還沒排時間 (只有 duration，分鐘)。
 * end_time 早於 start_time 表示隔天。
 */

const HM_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DAY_MINUTES = 24 * 60;
// 新增項目、以及編輯視窗行程時間欄位不合格又沒有舊值時，預設用這個值 (分鐘)
export const DEFAULT_DURATION = 60;

// 是不是合法的 HH:MM (00:00 到 23:59)
export function isHM(value) {
    return typeof value === 'string' && HM_PATTERN.test(value);
}

// 'HH:MM' -> 當天第幾分鐘；不合法回傳 null
export function toMinutes(hm) {
    const m = typeof hm === 'string' ? HM_PATTERN.exec(hm) : null;
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

// 分鐘數 -> 'HH:MM' (超過一天的部分折回當天)
export function fromMinutes(total) {
    const t = ((Math.round(total) % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
    return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

// 兩個 HH:MM 相差幾分鐘；結束早於開始算隔天。任一不合法回傳 null
export function durationBetween(start, end) {
    const s = toMinutes(start);
    const e = toMinutes(end);
    if (s === null || e === null) return null;
    return (e - s + DAY_MINUTES) % DAY_MINUTES;
}

// 開始時間加上行程時間 (分鐘) 得到結束時間；不合法回傳 null
export function endFromDuration(start, duration) {
    const s = toMinutes(start);
    if (s === null || !Number.isSafeInteger(duration) || duration < 0) return null;
    return fromMinutes(s + duration);
}

// 結束時間是不是隔天 (早於開始時間)
export function crossesMidnight(start, end) {
    const s = toMinutes(start);
    const e = toMinutes(end);
    return s !== null && e !== null && e < s;
}

// 項目的時間狀態：'full'、'point'、'pending' (只有 duration，可以是 0)，都不是回傳 ''
export function timeState(item) {
    if (!item || typeof item !== 'object') return '';
    if (isHM(item.start_time)) return isHM(item.end_time) ? 'full' : 'point';
    if (Number.isSafeInteger(item.duration) && item.duration >= 0) return 'pending';
    return '';
}

// 項目的行程時間 (分鐘)：完整的用相減算，還沒排時間的用 duration，只有時間點回傳 null
export function itemDuration(item) {
    const state = timeState(item);
    if (state === 'full') return durationBetween(item.start_time, item.end_time);
    if (state === 'pending') return item.duration;
    return null;
}

// 畫面上的時間文字：'09:00 - 11:00'、隔天 '23:30 - 06:00 +1'、時間點 '08:30'。還沒排時間回傳 ''
export function formatTimeText(item) {
    const state = timeState(item);
    if (state === 'full') {
        return `${item.start_time} - ${item.end_time}${crossesMidnight(item.start_time, item.end_time) ? ' +1' : ''}`;
    }
    if (state === 'point') return item.start_time;
    return '';
}

// 還沒排時間的文字：'120 分鐘' (一律用分鐘，不換算小時)
export function formatDurationText(minutes) {
    return `${minutes} 分鐘`;
}

/**
 * 拖曳或「移至天數」之後：清掉 start_time、end_time，只留 duration。
 * 完整 -> duration = 相減 (考慮隔天，開始等於結束就是 0)；只有時間點 -> 0；本來就只有 duration -> 不動。
 * 直接修改傳入的項目，其他欄位不動。
 */
export function unscheduleItem(item) {
    const state = timeState(item);
    if (state === 'pending' || state === '') return item;
    const duration = state === 'full' ? durationBetween(item.start_time, item.end_time) : 0;
    delete item.start_time;
    delete item.end_time;
    item.duration = duration;
    return item;
}

/**
 * 編輯視窗三個時間欄位的連動。state = { start, end, duration } (都是字串，空字串表示沒填)，
 * changed 是剛被改的欄位：'start'、'end'、'duration'。回傳新的 state。
 * 有開始時間：改結束 -> 算行程時間；改行程時間 -> 算結束；改開始 -> 保持行程時間、重算結束。
 * 沒有開始時間：只留行程時間，結束時間清空。
 */
export function linkTimes(state, changed) {
    const next = { start: state.start || '', end: state.end || '', duration: state.duration || '' };
    const hasDur = /^\d+$/.test(next.duration);
    if (!isHM(next.start)) {
        next.end = '';
        return next;
    }
    if (changed === 'end') {
        const d = isHM(next.end) ? durationBetween(next.start, next.end) : null;
        next.duration = d === null ? '' : String(d);
        return next;
    }
    if (hasDur) {
        const dur = Number(next.duration);
        // 改開始或改行程時間：結束時間跟著算 (行程時間 0 就是結束等於開始)
        next.end = endFromDuration(next.start, dur);
    }
    return next;
}

/**
 * 把編輯視窗的三個時間欄位 { start, end, duration } (字串) 寫回項目。
 * 有開始時間 -> 存 start_time (有結束時間且不等於開始時間再加 end_time；結束等於開始就是 0 分鐘，只存 start_time)，不存 duration；
 * 沒有開始時間 -> 只存 duration (欄位不合格就沿用原本的行程時間，再沒有就用預設值)。
 * 直接修改傳入的項目，其他欄位不動。
 */
export function applyTimeFields(item, fields) {
    const previous = itemDuration(item);
    delete item.start_time;
    delete item.end_time;
    delete item.duration;
    if (isHM(fields.start)) {
        item.start_time = fields.start;
        if (isHM(fields.end) && fields.end !== fields.start) item.end_time = fields.end;
    } else {
        const valid = /^\d+$/.test(fields.duration);
        item.duration = valid ? Number(fields.duration) : (previous !== null ? previous : DEFAULT_DURATION);
    }
    return item;
}

/**
 * 時間文字欄 (24 小時制) 離開欄位時的正規化。
 * 空白 -> { value: '', valid: true }；'930'、'0930'、'9:30'、'09:30' -> '09:30'；'9' 或 '09' -> '09:00'。
 * 其他 (例如 '25:00'、'abc'、'93') -> { value: 原文字去頭尾空白, valid: false }。
 */
export function normalizeTimeInput(raw) {
    const text = String(raw == null ? '' : raw).trim();
    if (text === '') return { value: '', valid: true };
    let h;
    let m;
    const colon = /^(\d{1,2}):(\d{2})$/.exec(text);
    if (colon) {
        h = Number(colon[1]);
        m = Number(colon[2]);
    } else if (/^\d{1,2}$/.test(text)) {
        h = Number(text);
        m = 0;
    } else if (/^\d{3,4}$/.test(text)) {
        h = Number(text.slice(0, -2));
        m = Number(text.slice(-2));
    } else {
        return { value: text, valid: false };
    }
    if (h > 23 || m > 59) return { value: text, valid: false };
    return { value: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`, valid: true };
}