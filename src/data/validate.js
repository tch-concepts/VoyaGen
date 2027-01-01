/**
 * 行程檔結構檢查 (純資料，不碰畫面)。原本在 src/sanitize.js (含 Drive 檔案 ID 與句尾標點的檢查)。
 * 欄位與型別的定義在 schema.json；這裡檢查同樣的欄位與型別，再加上 schema 寫不出來的跨欄位規則。
 * 不認得的欄位一律放行，不刪除。
 */
import { isRealDate } from './itinerary.js';
import { isHM } from './time.js';

// 程式認得的行程檔版本；檔案的 version 比它大就不顯示也不編輯
export const CURRENT_VERSION = 1;
export const THEME_NAMES = ['forest', 'island', 'city', 'heritage', 'food', 'classic'];
export const ITEM_TYPES = ['activity', 'transfer'];
export const VERSION_TOO_NEW_MSG = '此行程檔的版本較新，請更新後再開啟。';

// 正整數 (數字型別或純數字字串都不接受字串)；不合格回傳 null
export function toPositiveInt(value) {
    return (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) ? value : null;
}

/**
 * 檢查行程檔的結構。回傳錯誤訊息 (指出是哪個欄位)；沒問題回傳 ''。
 * 開檔、匯入、列印、取代目前資料之前都要先呼叫。
 */
export function validateItineraryData(data, onPath = () => {}) {
    const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
    const fail = (field, why) => { onPath(field); return `行程檔的 ${field} ${why}，無法使用這個行程檔。`; };
    // 選填的文字欄位：可以沒有；有的話必須是文字
    const textErr = (obj, keys, path) => {
        for (const key of keys) {
            if (obj[key] !== undefined && typeof obj[key] !== 'string') return fail(`${path}.${key}`, '必須是文字');
        }
        return '';
    };
    const requiredText = (obj, key, path) => (typeof obj[key] === 'string' ? '' : fail(`${path}.${key}`, '必須是文字'));

    if (!isObj(data)) return '行程檔的內容不是有效的行程資料。';

    // 版本先查：比較新的格式欄位可能不同，不用其他規則判斷
    if (toPositiveInt(data.version) === null) return fail('version', '必須是正整數');
    if (data.version > CURRENT_VERSION) { onPath('version'); return VERSION_TOO_NEW_MSG; }

    if (!isObj(data.meta)) return fail('meta', '必須是物件');
    let err = requiredText(data.meta, 'title', 'meta');
    if (err) return err;
    err = textErr(data.meta, ['subtitle', 'route', 'last_updated'], 'meta');
    if (err) return err;
    // start_date 選填：沒寫就不顯示日期；有寫必須是真實日期
    if (data.meta.start_date !== undefined && !isRealDate(data.meta.start_date)) return fail('meta.start_date', '必須是 YYYY-MM-DD 格式的有效日期');
    if (data.meta.theme !== undefined && !THEME_NAMES.includes(data.meta.theme)) {
        return fail('meta.theme', `必須是 ${THEME_NAMES.join('、')} 其中之一`);
    }

    const days = data.days;
    if (!Array.isArray(days) || days.length === 0) return fail('days', '必須是至少有一天的清單');

    const checkTimes = (item, ip) => {
        for (const key of ['start_time', 'end_time']) {
            if (item[key] === undefined) continue;
            if (!isHM(item[key])) return fail(`${ip}.${key}`, '必須是 HH:MM 格式 (00:00 到 23:59)');
        }
        if (item.duration !== undefined && !(Number.isSafeInteger(item.duration) && item.duration >= 0)) {
            return fail(`${ip}.duration`, '必須是 0 以上的整數 (分鐘)');
        }
        if (item.start_time !== undefined) {
            if (item.duration !== undefined) return fail(`${ip}.duration`, '有 start_time 時不能同時有 duration');
        } else {
            if (item.end_time !== undefined) return fail(`${ip}.end_time`, '必須和 start_time 一起出現');
            if (item.duration === undefined) return fail(ip, '必須有 start_time 或 duration');
        }
        return '';
    };

    const checkItems = (items, path) => {
        for (let j = 0; j < items.length; j++) {
            const item = items[j];
            const ip = `${path}[${j}]`;
            if (!isObj(item)) return fail(ip, '必須是物件');
            if (!ITEM_TYPES.includes(item.type)) return fail(`${ip}.type`, `必須是 ${ITEM_TYPES.join('、')} 其中之一`);
            const itemErr = requiredText(item, 'title', ip) || textErr(item, ['description', 'map_link'], ip);
            if (itemErr) return itemErr;
            if (item.highlight !== undefined && typeof item.highlight !== 'boolean') return fail(`${ip}.highlight`, '必須是 true 或 false');
            const timeErr = checkTimes(item, ip);
            if (timeErr) return timeErr;
            for (const key of ['bullets', 'notes']) {
                if (item[key] !== undefined && !Array.isArray(item[key])) return fail(`${ip}.${key}`, '必須是清單');
            }
            if (Array.isArray(item.bullets)) {
                for (let k = 0; k < item.bullets.length; k++) {
                    if (typeof item.bullets[k] !== 'string') return fail(`${ip}.bullets[${k}]`, '必須是文字');
                }
            }
            if (Array.isArray(item.notes)) {
                for (let k = 0; k < item.notes.length; k++) {
                    const note = item.notes[k];
                    if (!isObj(note)) return fail(`${ip}.notes[${k}]`, '必須是物件');
                    const noteErr = requiredText(note, 'title', `${ip}.notes[${k}]`)
                        || requiredText(note, 'content', `${ip}.notes[${k}]`)
                        || textErr(note, ['icon'], `${ip}.notes[${k}]`);
                    if (noteErr) return noteErr;
                }
            }
        }
        return '';
    };

    for (let i = 0; i < days.length; i++) {
        const day = days[i];
        const dp = `days[${i}]`;
        if (!isObj(day)) return fail(dp, '必須是物件');
        const dayErr = requiredText(day, 'day_title', dp);
        if (dayErr) return dayErr;
        if (!Array.isArray(day.timeline)) return fail(`${dp}.timeline`, '必須是清單');
        const itemsErr = checkItems(day.timeline, `${dp}.timeline`);
        if (itemsErr) return itemsErr;
    }
    return '';
}

/**
 * 同 validateItineraryData，但一併回傳出問題的欄位路徑 (例如 days[0].timeline[1].start_time)。沒問題回傳 null。
 * 不是物件這類整份檔案的問題，path 是空字串。
 */
export function findDataProblem(data) {
    let path = '';
    const message = validateItineraryData(data, (p) => { path = p; });
    return message ? { message, path } : null;
}

// Google Drive 檔案 ID：只含英數、底線、連字號
export function isValidDriveId(value) {
    return typeof value === 'string' && /^[A-Za-z0-9_-]{5,200}$/.test(value);
}

// 「前文：原因」這類訊息的句尾：原因已經以 。 . ！ ! ？ ? … (含 ...) 結尾就不加，否則補一個「。」。句子中間的標點不動
export function endSentence(text) {
    const s = String(text);
    return /[。.！!？?…]$/.test(s) ? s : `${s}。`;
}
