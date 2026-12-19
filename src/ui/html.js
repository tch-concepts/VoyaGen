import { toPositiveInt, isValidDriveId, endSentence, validateItineraryData } from '../data/validate.js';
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
// 拼 HTML 時用：產生 ` data-action="名稱" data-參數="值"`。名稱與參數鍵只收小寫英數和連字號 (駝峰鍵轉成連字號)，
// 參數值一律跳脫。數字與檔案 ID 的格式檢查由呼叫端先做 (toPositiveInt、isValidDriveId)。
function actionAttrs(name, params = {}) {
    if (typeof name !== 'string' || !/^[a-z][a-z0-9-]*$/.test(name)) throw new Error('data-action 名稱格式不正確');
    let out = ` data-action="${name}"`;
    for (const [key, value] of Object.entries(params)) {
        if (!/^[a-z][A-Za-z0-9]*$/.test(key)) throw new Error('data-* 參數名稱格式不正確');
        const attr = key.replace(/[A-Z]/g, c => '-' + c.toLowerCase());
        if (attr === 'action') throw new Error('data-action 不能當參數名稱');
        out += ` data-${attr}="${escapeHtml(value)}"`;
    }
    return out;
}

export const voyaSafe = {
    escapeHtml,
    actionAttrs,
    endSentence,
    safeHttpsUrl,
    safeIconClass,
    safeColorTheme,
    safeCssColor,
    toPositiveInt,
    isValidDriveId,
    validateItineraryData
};
