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

// 解析成 { url, host }；不是 Drive／GitHub 會用到的寫法就回傳 null (不丟錯)。
// - 只接受 https: 和 http:，轉換後一律是 https。ftp: 等其他協定不轉換。
// - 沒寫協定的網站名稱 (drive.google.com/file/d/...) 和雙斜線開頭 (//drive.google.com/...) 補上 https:。
//   單斜線開頭 (/DRIVE.Google.com/...) 是本站的路徑，不是網站名稱，照原樣向本站取檔。
// - 網站名稱結尾的一個點 (github.com.) 視為同一個網站；只去掉最後一個點。
// - 只認預設連接埠 (沒寫，或 https 的 443、http 的 80；URL 會把預設值清成空字串)。
// - 網址裡的帳號密碼不看、也不會出現在轉換後的網址 (轉換結果都是重新組出來的)。
//   判斷只看解析後的網站名稱，所以 drive.google.com@example.org 的網站是 example.org，不會被認成 Drive。
function parseKnownUrl(text) {
    if (typeof text !== 'string') return null;
    const trimmed = text.trim();
    if (!trimmed) return null;
    let candidate;
    if (/^[\\/]{2}/.test(trimmed)) {
        candidate = `https:${trimmed}`;               // //網站/路徑：瀏覽器也把它當成另一個網站
    } else if (/^[\\/]/.test(trimmed)) {
        return null;                                   // /路徑：本站
    } else if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) && !isBareUserinfo(trimmed)) {
        candidate = trimmed;
    } else {
        candidate = `https://${trimmed}`;
    }
    let url;
    try {
        url = new URL(candidate);
    } catch (e) {
        return null;
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (url.port !== '') return null;
    const host = url.hostname.endsWith('.') ? url.hostname.slice(0, -1) : url.hostname;
    if (candidate !== trimmed && !isKnownHost(host)) return null; // 補上協定的只採用已知網站
    return { url, host };
}

// 沒寫協定、但寫了 使用者:密碼@網站 的簡寫：冒號前的字不是協定。
// 判斷：冒號後不是 //，而且第一個 / ? # 之前有 @。
function isBareUserinfo(text) {
    const m = text.match(/^[^:]*:(?!\/\/)([^\/?#\\]*)/);
    return !!m && m[1].includes('@');
}

function isKnownHost(hostname) {
    return DRIVE_HOSTS.includes(hostname) || hostname === DRIVE_IMAGE_HOST || GITHUB_HOSTS.includes(hostname);
}

// 從 Drive 網址取出檔案 ID；不是 Drive 網址回傳 null。url-parser 和 render.js 共用這一份判斷。
// 路徑逐段比對，不刪空段：//file//d/ID 不算
function driveFileIdFromUrl(text) {
    const parsed = parseKnownUrl(text);
    if (!parsed) return null;
    const { url, host } = parsed;
    const parts = url.pathname.split('/'); // ['', 'file', 'd', ID, ...]
    if (parts.slice(1, -1).includes('')) return null;   // 路徑中間有空段 (/file/d/ID//view) 不轉換
    let candidate = null;
    if (DRIVE_HOSTS.includes(host)) {
        if (parts[1] === 'file' && parts[2] === 'd' && parts[3]) {
            candidate = parts[3];                                     // /file/d/ID/view
        } else if (url.pathname === '/open') {
            candidate = url.searchParams.get('id');                   // /open?id=ID
        } else if (url.pathname === '/uc' && url.searchParams.get('export') === 'download') {
            candidate = url.searchParams.get('id');                   // /uc?export=download&id=ID
        }
    } else if (host === DRIVE_IMAGE_HOST && parts[1] === 'd' && parts[2]) {
        candidate = parts[2];                                         // lh3.googleusercontent.com/d/ID
    }
    if (!candidate) return null;
    const m = candidate.match(DRIVE_ID_PREFIX);
    return m ? m[0] : null;
}

// GitHub 檔案頁 (github.com/使用者/倉庫/blob/分支/路徑) 轉成原始檔網址；不是的回傳 null
function githubRawUrl(text) {
    const parsed = parseKnownUrl(text);
    if (!parsed || !GITHUB_HOSTS.includes(parsed.host)) return null;
    const url = parsed.url;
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
