/**
 * 雲端硬碟檔名 (純函式，不碰畫面與網路)。
 * 檔名 = 日期 + 空格 + 名稱 + .yaml。
 * 日期：meta.start_date；沒有就用檔案建立日期 (本機日期)；新建時用今天。
 * 名稱：meta.route；沒有 route 就用 meta.title。
 */
import { isRealDate } from './itinerary.js';

export const FILE_EXTENSION = '.yaml';
// 名稱部分最多 80 個字 (日期與副檔名不算)，避免檔名長到 Drive 或系統放不下
export const MAX_NAME_LENGTH = 80;

// 名稱清理：emoji、符號、不能當檔名的字元 (/ \ ? : * " < > |) 換成 -；
// 連續的 - 與空白合併成一個 -；頭尾的 - 去掉。中文、英文、數字保留
export function sanitizeName(text) {
    const s = String(text === null || text === undefined ? '' : text)
        .replace(/[\uFE0E\uFE0F\u200D]/g, '-') // 變體選擇符與零寬連接符 (emoji 的一部分)
        .replace(/[^\p{L}\p{N}\p{M}\s]/gu, '-')
        .replace(/[\s-]+/g, '-')
        .replace(/^-+|-+$/g, '');
    return s;
}

// 日期字串 YYYY-MM-DD (本機時間)
function localDateText(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

// 建立時間 (ISO 字串，例如 Drive 的 createdTime) 的本機日期；不合法回傳 ''
export function localDateOf(isoText) {
    const d = new Date(isoText);
    return isNaN(d.getTime()) ? '' : localDateText(d);
}

// 名稱的來源：有 route 用 route，否則用 title
export function nameSource(meta) {
    const route = meta && typeof meta.route === 'string' ? meta.route.trim() : '';
    if (route) return route;
    return meta && typeof meta.title === 'string' ? meta.title : '';
}

/**
 * 產生檔名 (含 .yaml，還沒處理同名)。
 * createdTime：既有檔案的建立時間 (ISO)；新建時不給，沒有 start_date 就用 today。
 */
export function buildFileName(meta, { createdTime = '', today = localDateText(new Date()) } = {}) {
    const start = meta && isRealDate(meta.start_date) ? meta.start_date : '';
    const date = start || localDateOf(createdTime) || today;
    const name = [...sanitizeName(nameSource(meta))].slice(0, MAX_NAME_LENGTH).join('').replace(/-+$/, '');
    return name ? `${date} ${name}${FILE_EXTENSION}` : `${date}${FILE_EXTENSION}`;
}

// 檔名去掉副檔名
export function stemOf(fileName) {
    return String(fileName).replace(/\.(ya?ml|json)$/i, '');
}

/**
 * 同資料夾已有同名 (不含自己) 就加 ` (2)`、` (3)`... 直到不重複。
 * existingNames：同資料夾其他檔案的檔名。
 */
export function uniqueFileName(fileName, existingNames) {
    const taken = new Set(existingNames);
    if (!taken.has(fileName)) return fileName;
    const stem = stemOf(fileName);
    const ext = fileName.slice(stem.length);
    for (let n = 2; ; n++) {
        const candidate = `${stem} (${n})${ext}`;
        if (!taken.has(candidate)) return candidate;
    }
}

// 會決定檔名的內容：出發日期，以及名稱來源 (route，沒有就是 title)。兩者任一改變才需要改檔名
export function nameKeyOf(meta) {
    const start = meta && typeof meta.start_date === 'string' ? meta.start_date : '';
    return `${start}|${nameSource(meta)}`;
}

// 短雜湊 (FNV-1a 32 位元，8 個十六進位字元)：Drive 的 appProperties 每筆 (鍵 + 值) 上限 124 位元組，名稱可能很長
export function shortHash(text) {
    let h = 0x811c9dc5;
    const bytes = new TextEncoder().encode(String(text));
    for (const b of bytes) {
        h ^= b;
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
}

// 依 UTF-8 位元組數截短 (不切斷字元)；Drive appProperties 的 (鍵 + 值) 上限 124 位元組
export function truncateUtf8(text, maxBytes) {
    const encoder = new TextEncoder();
    let out = '';
    let used = 0;
    for (const ch of String(text)) {
        const size = encoder.encode(ch).length;
        if (used + size > maxBytes) break;
        out += ch;
        used += size;
    }
    return out;
}

// Drive 的 appProperties：標題 (截短到放得下) 與檔名來源的雜湊
export function buildAppProperties(meta) {
    return {
        title: truncateUtf8(meta && typeof meta.title === 'string' ? meta.title : '', 124 - 'title'.length),
        nameKey: shortHash(nameKeyOf(meta))
    };
}

// 行程庫卡片要顯示的標題：appProperties.title，沒有就退回檔名 (去掉副檔名)
export function displayTitleOf(file) {
    const fromProps = file && file.appProperties && typeof file.appProperties.title === 'string' ? file.appProperties.title.trim() : '';
    if (fromProps) return fromProps;
    return stemOf(file && typeof file.name === 'string' ? file.name : '');
}
