/**
 * URL 解析與轉換工具
 * 負責將 Google Drive 分享連結、GitHub Blob 連結等轉換為標準 Raw JSON URL
 *
 * 判斷一律先解析網址，只看解析後的網站名稱 (hostname) 和路徑，不在整串文字裡找字樣：
 * 其他網站的網址就算在路徑或查詢參數裡夾帶 Drive、GitHub 的連結，也照原樣向那個網址取檔。
 */

const DRIVE_HOSTS = ['drive.google.com', 'docs.google.com'];
const DRIVE_IMAGE_HOST = 'lh3.googleusercontent.com';
const GITHUB_HOSTS = ['github.com', 'www.github.com'];
const DRIVE_ID_PREFIX = /^[a-zA-Z0-9_-]+/;

// 解析成 URL 物件；只接受 https: 和 http: (舊版也接受 http 的 Drive／GitHub 連結，轉換後一律是 https)。
// 沒寫 http(s):// 的 (例如 drive.google.com/file/d/...)：補上 https:// 再解析，但只在網站名稱是 Drive／GitHub 時採用。
// 解析不了回傳 null，不丟錯。
function parseKnownUrl(text) {
    if (typeof text !== 'string') return null;
    const trimmed = text.trim();
    if (!trimmed) return null;
    const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed);
    let url;
    try {
        url = new URL(hasScheme ? trimmed : `https://${trimmed}`);
    } catch (e) {
        return null;
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    // 帳號密碼欄位 (例如 https://drive.google.com@example.com/) 一律不當成已知網站
    if (url.username || url.password) return null;
    if (!hasScheme && !isKnownHost(url.hostname)) return null;
    return url;
}

function isKnownHost(hostname) {
    return DRIVE_HOSTS.includes(hostname) || hostname === DRIVE_IMAGE_HOST || GITHUB_HOSTS.includes(hostname);
}

// 從 Drive 網址取出檔案 ID；不是 Drive 網址回傳 null。url-parser 和 render.js 共用這一份判斷。
function driveFileIdFromUrl(text) {
    const url = parseKnownUrl(text);
    if (!url) return null;
    const host = url.hostname;
    const parts = url.pathname.split('/').filter(Boolean);
    let candidate = null;
    if (DRIVE_HOSTS.includes(host)) {
        if (parts[0] === 'file' && parts[1] === 'd' && parts[2]) {
            candidate = parts[2];                                     // /file/d/ID/view
        } else if (parts.length === 1 && parts[0] === 'open') {
            candidate = url.searchParams.get('id');                   // /open?id=ID
        } else if (parts.length === 1 && parts[0] === 'uc' && url.searchParams.get('export') === 'download') {
            candidate = url.searchParams.get('id');                   // /uc?export=download&id=ID
        }
    } else if (host === DRIVE_IMAGE_HOST && parts[0] === 'd' && parts[1]) {
        candidate = parts[1];                                         // lh3.googleusercontent.com/d/ID
    }
    if (!candidate) return null;
    const m = candidate.match(DRIVE_ID_PREFIX);
    return m ? m[0] : null;
}

// GitHub 檔案頁 (github.com/使用者/倉庫/blob/分支/路徑) 轉成原始檔網址；不是的回傳 null
function githubRawUrl(text) {
    const url = parseKnownUrl(text);
    if (!url || !GITHUB_HOSTS.includes(url.hostname)) return null;
    const parts = url.pathname.split('/');
    // ['', user, repo, 'blob', branch, ...path]
    if (parts.length < 6 || !parts[1] || !parts[2] || parts[3] !== 'blob' || !parts[4]) return null;
    const filePath = parts.slice(5).join('/');
    if (!filePath) return null;
    return `https://raw.githubusercontent.com/${parts[1]}/${parts[2]}/${parts[4]}/${filePath}${url.search}${url.hash}`;
}

function normalizeDataUrl(url) {
    if (!url || typeof url !== 'string') return url;

    const trimmedUrl = url.trim();

    // 1. Google Drive 網址 (file/d/, open?id=, uc?export=download&id=, lh3) 統一成直連下載網址
    const driveId = driveFileIdFromUrl(trimmedUrl);
    if (driveId) {
        return `https://docs.google.com/uc?export=download&id=${driveId}`;
    }

    // 2. GitHub 檔案頁轉成原始檔網址
    const raw = githubRawUrl(trimmedUrl);
    if (raw) return raw;

    // 其他網址 (含相對路徑) 照原樣，由瀏覽器直接向那個網址取檔
    return trimmedUrl;
}

const voyaUrl = { normalizeDataUrl, driveFileIdFromUrl, githubRawUrl };

if (typeof globalThis !== 'undefined') {
    globalThis.normalizeDataUrl = normalizeDataUrl;
    globalThis.voyaUrl = voyaUrl;
}
if (typeof window !== 'undefined') {
    window.normalizeDataUrl = normalizeDataUrl;
    window.voyaUrl = voyaUrl;
}
