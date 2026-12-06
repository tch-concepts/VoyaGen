/**
 * VoyaGen 顯示安全工具
 * 行程檔、Drive 回傳值、AI 回覆都是不可信的資料。要放進 innerHTML 或屬性前，一律先經過這裡。
 * 只在顯示時過濾，不改動存檔內容。
 */

// 轉成可安全放進 HTML 文字或屬性值 (含雙引號與單引號) 的字串
function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// 只接受 https:// 網址。回傳正規化後的網址 (尚未跳脫，放進屬性前要再 escapeHtml)；不合格回傳 ''
function safeHttpsUrl(value) {
    if (typeof value !== 'string') return '';
    const trimmed = value.trim();
    if (!/^https:\/\//i.test(trimmed)) return '';
    try {
        const url = new URL(trimmed);
        return url.protocol === 'https:' ? url.href : '';
    } catch (e) {
        return '';
    }
}

// Font Awesome 圖示類名：每個類名必須是 fa / fa-solid / fa-regular / fa-brands，
// 或 fa- 開頭後面接小寫英數和連字號 (例如 "fa-solid fa-taxi")。其他一律用預設圖示。
const FA_STYLE_CLASSES = ['fa', 'fa-solid', 'fa-regular', 'fa-brands'];
function safeIconClass(value, fallback = 'fa-solid fa-lightbulb') {
    if (typeof value !== 'string') return fallback;
    const parts = value.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0 || parts.length > 6) return fallback;
    const ok = parts.every(c => FA_STYLE_CLASSES.includes(c) || /^fa-[a-z0-9]+(-[a-z0-9]+)*$/.test(c));
    return ok ? parts.join(' ') : fallback;
}
// 分流與備註的顏色主題：只收 schema.json 列出的值，其餘視為沒有指定
const ALLOWED_COLOR_THEMES = ['amber', 'emerald', 'sky', 'indigo', 'rose'];
function safeColorTheme(value) {
    if (typeof value !== 'string') return '';
    const name = value.trim().toLowerCase();
    return ALLOWED_COLOR_THEMES.includes(name) ? name : '';
}

// CSS 顏色：只收 #RGB、#RGBA、#RRGGBB、#RRGGBBAA，以及數值範圍正確的 rgb()/rgba()/hsl()/hsla()。
// 其餘 (含英文單字、url()、分號) 回傳 ''，呼叫端改用預設色。
function safeCssColor(value) {
    if (typeof value !== 'string') return '';
    const v = value.trim();
    if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(v)) return v;
    const m = v.match(/^(rgb|rgba|hsl|hsla)\(\s*([\d.]+%?)\s*,\s*([\d.]+%?)\s*,\s*([\d.]+%?)\s*(?:,\s*([\d.]+%?)\s*)?\)$/i);
    if (!m) return '';
    const fn = m[1].toLowerCase();
    const hasAlpha = m[5] !== undefined;
    if (hasAlpha !== fn.endsWith('a')) return '';
    const num = (s) => (/^\d+(\.\d+)?%?$/.test(s) ? parseFloat(s) : NaN);
    const pct = (s) => s.endsWith('%');
    const vals = [m[2], m[3], m[4]];
    if (vals.some(s => isNaN(num(s)))) return '';
    if (fn.startsWith('rgb')) {
        // 三個值要嘛全是百分比、要嘛全是數字 (瀏覽器不接受混用)
        if (!(vals.every(pct) || vals.every(s => !pct(s)))) return '';
        if (!vals.every(s => (pct(s) ? num(s) <= 100 : num(s) <= 255))) return '';
    } else {
        if (pct(m[2]) || num(m[2]) > 360) return '';
        if (!pct(m[3]) || !pct(m[4]) || num(m[3]) > 100 || num(m[4]) > 100) return '';
    }
    if (hasAlpha) {
        const a = m[5];
        if (isNaN(num(a)) || (pct(a) ? num(a) > 100 : num(a) > 1)) return '';
    }
    // 在瀏覽器裡再問一次：瀏覽器不接受的寫法一律拒絕
    if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && !CSS.supports('color', v)) return '';
    return v;
}
// 正整數 (數字型別或純數字字串都不接受字串)；不合格回傳 null
function toPositiveInt(value) {
    return (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) ? value : null;
}

// Google Drive 檔案 ID：只含英數、底線、連字號
function isValidDriveId(value) {
    return typeof value === 'string' && /^[A-Za-z0-9_-]{5,200}$/.test(value);
}

/**
 * 檢查行程檔的結構。回傳錯誤訊息 (指出是哪個欄位)；沒問題回傳 ''。
 * 開檔、匯入、列印、取代目前資料之前都要先呼叫。
 */
function validateItineraryData(data) {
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
            const itemErr = textErr(item, ['type', 'time', 'title', 'description', 'map_link', 'converge_note'], ip);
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
            if (item.type === 'split') {
                if (item.tracks !== undefined && item.tracks !== null && !Array.isArray(item.tracks)) return fail(`${ip}.tracks`, '必須是清單');
                const tracks = item.tracks || [];
                for (let k = 0; k < tracks.length; k++) {
                    const tp = `${ip}.tracks[${k}]`;
                    if (!isObj(tracks[k])) return fail(tp, '必須是物件');
                    const trackErr = textErr(tracks[k], ['track_name', 'color_theme', 'icon'], tp);
                    if (trackErr) return trackErr;
                    if (tracks[k].items !== undefined && tracks[k].items !== null && !Array.isArray(tracks[k].items)) return fail(`${tp}.items`, '必須是清單');
                    const err = checkItems(tracks[k].items || [], `${tp}.items`);
                    if (err) return err;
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

// 「前文：原因」這類訊息的句尾：原因已經以 。 . ！ ! ？ ? … (含 ...) 結尾就不加，否則補一個「。」。句子中間的標點不動
function endSentence(text) {
    const s = String(text);
    return /[。.！!？?…]$/.test(s) ? s : `${s}。`;
}

const voyaSafe = {
    escapeHtml,
    endSentence,
    safeHttpsUrl,
    safeIconClass,
    safeColorTheme,
    safeCssColor,
    toPositiveInt,
    isValidDriveId,
    validateItineraryData
};

if (typeof globalThis !== 'undefined') {
    globalThis.voyaSafe = voyaSafe;
}
if (typeof window !== 'undefined') {
    window.voyaSafe = voyaSafe;
}
