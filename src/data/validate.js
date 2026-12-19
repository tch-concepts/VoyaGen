/**
 * 行程檔結構檢查 (純資料，不碰畫面)。原本在 src/sanitize.js (含 Drive 檔案 ID 與句尾標點的檢查)。
 */

// 正整數 (數字型別或純數字字串都不接受字串)；不合格回傳 null
export function toPositiveInt(value) {
    return (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) ? value : null;
}

/**
 * 檢查行程檔的結構。回傳錯誤訊息 (指出是哪個欄位)；沒問題回傳 ''。
 * 開檔、匯入、列印、取代目前資料之前都要先呼叫。
 */
export function validateItineraryData(data) {
    const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
    const fail = (field, why) => `行程檔的 ${field} ${why}，無法使用這個行程檔。`;
    // 顯示用的文字欄位：可以沒有；有的話必須是文字 (或數字)，物件、清單、true/false 都不行
    const isText = (v) => v === undefined || v === null || typeof v === 'string' || (typeof v === 'number' && isFinite(v));
    const textErr = (obj, keys, path) => {
        for (const key of keys) {
            if (!isText(obj[key])) return fail(`${path}.${key}`, '必須是文字');
        }
        return '';
    };

    if (!isObj(data)) return '行程檔的內容不是有效的行程資料。';
    if (!isObj(data.meta)) return fail('meta', '必須是物件');
    if (typeof data.meta.title !== 'string') return fail('meta.title', '必須是文字');
    let metaErr = textErr(data.meta, ['subtitle', 'route', 'date_range', 'last_updated'], 'meta');
    if (metaErr) return metaErr;
    const theme = data.meta.theme;
    if (theme !== undefined && theme !== null && typeof theme !== 'string' && !isObj(theme)) {
        return fail('meta.theme', '必須是文字或物件');
    }
    if (isObj(theme) && theme.primary !== undefined && theme.primary !== null && typeof theme.primary !== 'string') {
        return fail('meta.theme.primary', '必須是文字');
    }

    const days = data.days;
    if (!Array.isArray(days) || days.length === 0) return fail('days', '必須是至少有一天的清單');

    const checkItems = (items, path) => {
        for (let j = 0; j < items.length; j++) {
            const item = items[j];
            const ip = `${path}[${j}]`;
            if (!isObj(item)) return fail(ip, '必須是物件');
            const itemErr = textErr(item, ['type', 'time', 'title', 'description', 'map_link'], ip);
            if (itemErr) return itemErr;
            for (const key of ['bullets', 'notes']) {
                if (item[key] !== undefined && item[key] !== null && !Array.isArray(item[key])) return fail(`${ip}.${key}`, '必須是清單');
            }
            if (Array.isArray(item.bullets)) {
                for (let k = 0; k < item.bullets.length; k++) {
                    if (!isText(item.bullets[k])) return fail(`${ip}.bullets[${k}]`, '必須是文字');
                }
            }
            if (Array.isArray(item.notes)) {
                for (let k = 0; k < item.notes.length; k++) {
                    if (!isObj(item.notes[k])) return fail(`${ip}.notes[${k}]`, '必須是物件');
                    const noteErr = textErr(item.notes[k], ['title', 'content', 'icon'], `${ip}.notes[${k}]`);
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
        if (toPositiveInt(day.day_number) === null) return fail(`${dp}.day_number`, '必須是正整數');
        const dayErr = textErr(day, ['date_label', 'day_title'], dp);
        if (dayErr) return dayErr;
        const timeline = day.timeline !== undefined ? day.timeline : (day.items !== undefined ? day.items : day.activities);
        if (!Array.isArray(timeline)) return fail(`${dp}.timeline`, '必須是清單');
        const err = checkItems(timeline, `${dp}.timeline`);
        if (err) return err;
    }
    return '';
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
