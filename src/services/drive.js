/**
 * VoyaGen Google Drive API v3 整合與 Dashboard 模組
 * 處理資料夾建立、檔案讀寫、公開分享與儀表板卡片渲染
 */
import { getWritableFileId, voyaSession } from './store.js';
import { driveErrorReasons, isMissingScopeReasons } from '../data/drive-scope.js';
import { voyaAuth } from './auth.js';
import { isValidDriveId, validateItineraryData } from '../data/validate.js';
import { hookDashboard, hookToast } from './ui-hooks.js';
import { voyaYaml } from '../data/yaml.js';
import { saver } from './saver.js';
import { buildAppProperties, buildFileName, stemOf, uniqueFileName } from '../data/filename.js';
import { VOYA_CONFIG } from '../config.js';

const FOLDER_NAME = 'VoyaGen_Itineraries';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
let cachedFolderIds = null;        // 登入者自己擁有的應用資料夾 ID，最早建立的排第一
export let dashboardSeq = 0;              // 行程庫畫面的序號，只畫最後一次、而且還是同一個登入狀態的結果
let cachedFolderLogin = null;      // 暫存的資料夾 ID 屬於哪個登入狀態
let folderLookup = null;           // 進行中的「找或建立資料夾」：{ login, promise }，同一個登入狀態共用
const folderCleanupDone = new Set();    // 已確認清掉公開權限的資料夾 ID
const folderCleanupRunning = new Map(); // 資料夾 ID -> 進行中的清理 (避免同一個資料夾同時跑兩次)
let folderCleanupWarned = false;   // 這次登入已經提示過清理失敗

export const LOGIN_CHANGED_MSG = '登入狀態已變更，請重新載入頁面。';

// 登入、登出時呼叫：清掉資料夾 ID 的暫存，換帳號後重新找
function resetDriveSession() {
    cachedFolderIds = null;
    cachedFolderLogin = null;
    folderLookup = null;
    folderCleanupDone.clear();
    folderCleanupRunning.clear();
    folderCleanupWarned = false;
    fileInfoCache.clear();
    bumpDashboardSeq();
    dropSignedInControls();
}

// 登入失效 (到期、登出、換人) 時收掉還留著的操作：開著的分享選單、行程庫的勾選與批次列的計數
export function dropSignedInControls() {
    document.querySelectorAll('.voya-share-menu').forEach(m => m.remove());
    document.querySelectorAll('.dashboard-checkbox').forEach(cb => { cb.checked = false; });
    hookDashboard.onCheckboxChange();
}

// 等待之後核對登入狀態；換了就丟出錯誤，呼叫端什麼都不寫
export function assertSameLogin(ctx) {
    if (!voyaSession.isSameLogin(ctx)) throw new Error(voyaAuth.loginMsg(LOGIN_CHANGED_MSG));
}

/**
 * 1a. 取得登入者自己擁有的所有應用資料夾 (最早建立的排第一)，沒有就建立一個。
 * 同一個登入狀態下同時只跑一次：正在找的時候，後來的呼叫共用同一個結果，不會各自建立資料夾。
 * 舊版可能留下多個同名資料夾：全部列出、各自清理公開權限，但不搬動、合併或刪除。
 */
function getAppFolderIds() {
    const ctx = voyaSession.capture();
    const token = ctx.login;
    if (!token) return Promise.reject(new Error('尚未取得有效的 Google 登入 Token'));

    // 暫存只在同一個登入狀態下有效
    if (cachedFolderIds && cachedFolderLogin === token) {
        cachedFolderIds.forEach(id => ensureFolderNotPublic(id, ctx));
        return Promise.resolve(cachedFolderIds);
    }
    if (folderLookup && folderLookup.login === token) return folderLookup.promise;

    const promise = findOrCreateAppFolders(ctx).finally(() => {
        if (folderLookup && folderLookup.promise === promise) folderLookup = null;
    });
    folderLookup = { login: token, promise };
    return promise;
}

// 1b. 新檔一律存到最早建立的那個應用資料夾
async function getOrCreateAppFolder() {
    const ids = await getAppFolderIds();
    return ids[0];
}

async function findOrCreateAppFolders(ctx) {
    const token = ctx.login;

    // 搜尋是否已有該資料夾 (只找自己擁有的，依建立時間排序)
    const query = encodeURIComponent(`name='${FOLDER_NAME}' and mimeType='${FOLDER_MIME}' and 'me' in owners and trashed=false`);
    const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name,createdTime)&orderBy=createdTime`;

    const res = await fetch(searchUrl, {
        headers: { 'Authorization': `Bearer ${token}` }
    });
    assertSameLogin(ctx);

    if (!res.ok) throw await driveHttpError(res, `Google Drive API 錯誤: ${res.status}`);
    const data = await res.json();
    assertSameLogin(ctx);

    const found = (data.files || [])
        .filter(f => isValidDriveId(f.id))
        .sort((a, b) => String(a.createdTime || '').localeCompare(String(b.createdTime || '')));
    if (found.length > 0) {
        cachedFolderIds = found.map(f => f.id);
        cachedFolderLogin = token;
        // 以前的版本把資料夾設成公開；現在不再公開資料夾，找到時移除那一個公開權限 (不擋住操作)
        cachedFolderIds.forEach(id => ensureFolderNotPublic(id, ctx));
        return cachedFolderIds;
    }

    // 若無，則建立新資料夾 (不設公開)
    const createUrl = 'https://www.googleapis.com/drive/v3/files';
    const metadata = {
        name: FOLDER_NAME,
        mimeType: FOLDER_MIME
    };

    const createRes = await fetch(createUrl, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(metadata)
    });
    assertSameLogin(ctx);

    if (!createRes.ok) throw new Error(`建立資料夾失敗: ${createRes.status}`);
    const newFolder = await createRes.json();
    assertSameLogin(ctx);
    if (!newFolder || !isValidDriveId(newFolder.id)) throw new Error('建立資料夾失敗: Drive 沒有回傳有效的 ID');
    cachedFolderIds = [newFolder.id];
    cachedFolderLogin = token;
    folderCleanupDone.add(newFolder.id); // 新資料夾本來就沒有公開權限 (寫新檔前仍會讀一次確認)
    return cachedFolderIds;
}

const FOLDER_PUBLIC_MSG = '行程資料夾目前為公開，無法建立行程。請至 Google Drive 將 VoyaGen_Itineraries 改為「限制」。';
const FOLDER_UNKNOWN_MSG = '無法確認資料夾的共用設定，請稍後再試。';

// 權限清單看得懂：有 permissions 陣列，而且每一筆都是物件、type 是認得的種類。
// 只要有一筆看不懂 (null、不是物件、沒有 type、陌生的 type)，整份都算「無法確認」
// Drive 的權限種類只有這四種；空白、前後有空白、其他文字都算看不懂
const KNOWN_PERMISSION_TYPES = ['user', 'group', 'domain', 'anyone'];
function isReadablePermissionList(data) {
    if (!data || typeof data !== 'object' || !Array.isArray(data.permissions)) return false;
    return data.permissions.every(p => p && typeof p === 'object' && !Array.isArray(p) && KNOWN_PERMISSION_TYPES.includes(p.type));
}

/**
 * 寫新檔之前呼叫：等資料夾的清理做完，再讀一次資料夾的權限。
 * 還有任何 type=anyone (不管角色、能不能被搜尋)，或讀不到權限，就丟出錯誤，不建立新檔。
 * 每次寫新檔都重讀：使用者可能在 App 開著的時候去 Drive 把資料夾改成公開。
 */
async function assertFolderNotPublic(folderId, ctx) {
    await ensureFolderNotPublic(folderId, ctx);
    assertSameLogin(ctx);
    let res;
    try {
        res = await fetch(`https://www.googleapis.com/drive/v3/files/${folderId}/permissions?fields=permissions(id,type,role,allowFileDiscovery)`, {
            headers: { 'Authorization': `Bearer ${ctx.login}` }
        });
    } catch (e) {
        throw new Error(FOLDER_UNKNOWN_MSG);
    }
    assertSameLogin(ctx);
    if (!res.ok) throw new Error(FOLDER_UNKNOWN_MSG);
    // 本文讀不出來 (斷線、不是 JSON) 也是「無法確認」；登入狀態換了則照舊用登入的訊息
    let data;
    try {
        data = await res.json();
    } catch (e) {
        assertSameLogin(ctx);
        throw new Error(FOLDER_UNKNOWN_MSG);
    }
    assertSameLogin(ctx);
    if (!isReadablePermissionList(data)) throw new Error(FOLDER_UNKNOWN_MSG);
    if (data.permissions.some(p => p.type === 'anyone')) {
        // 資料夾又變公開了：下次取用資料夾時也要重新清理
        folderCleanupDone.delete(folderId);
        throw new Error(FOLDER_PUBLIC_MSG);
    }
}

// 在背景清理資料夾的公開權限；成功才記成做完，失敗下次取用資料夾時再試，並給一次不擋操作的提示。
// 清理期間登入狀態換了：結果丟掉，不記成做完也不提示。
function ensureFolderNotPublic(folderId, ctx) {
    if (folderCleanupDone.has(folderId)) return Promise.resolve(true);
    if (folderCleanupRunning.has(folderId)) return folderCleanupRunning.get(folderId);
    const run = removeFolderPublicPermission(folderId, ctx.login).then(ok => {
        if (folderCleanupRunning.get(folderId) === run) folderCleanupRunning.delete(folderId);
        if (!voyaSession.isSameLogin(ctx)) return false;
        if (ok) {
            if (cachedFolderIds && cachedFolderIds.includes(folderId)) folderCleanupDone.add(folderId);
        } else if (!folderCleanupWarned) {
            folderCleanupWarned = true;
            hookToast('無法移除資料夾的公開連結，稍後會再試。', 'info', 6000);
        }
        return ok;
    });
    folderCleanupRunning.set(folderId, run);
    return run;
}
// 移除資料夾上 App 自己加的那一種公開權限：type 是 anyone 而且 allowFileDiscovery 是 false。
// 可以被搜尋到的公開權限、個人、群組、網域都不碰。全部成功 (含本來就沒有) 回傳 true，否則 false。
export async function removeFolderPublicPermission(folderId, token) {
    if (!isValidDriveId(folderId) || !token) return false;
    try {
        const listUrl = `https://www.googleapis.com/drive/v3/files/${folderId}/permissions?fields=permissions(id,type,role,allowFileDiscovery)`;
        const listRes = await fetch(listUrl, { headers: { 'Authorization': `Bearer ${token}` } });
        if (!listRes.ok) {
            console.warn(`讀取資料夾權限失敗 (${folderId}) HTTP ${listRes.status}`);
            return false;
        }
        const listData = await listRes.json();
        // 缺少權限清單、或清單裡有看不懂的項目：無法確認有沒有公開連結，不能當成「本來就沒有」而記成清理完成
        if (!isReadablePermissionList(listData)) {
            console.warn(`讀取資料夾權限失敗 (${folderId})：權限清單缺少或無法辨認`);
            return false;
        }
        const linkPerms = listData.permissions.filter(p => p.type === 'anyone' && p.allowFileDiscovery === false);
        // 要移除的那一筆沒有 ID：刪不掉，不算清理完成
        if (linkPerms.some(p => typeof p.id !== 'string' || !p.id)) {
            console.warn(`移除資料夾公開權限失敗 (${folderId})：權限沒有 ID`);
            return false;
        }
        let allOk = true;
        for (const perm of linkPerms) {
            const delRes = await fetch(`https://www.googleapis.com/drive/v3/files/${folderId}/permissions/${encodeURIComponent(perm.id)}`, {
                method: 'DELETE',
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (!delRes.ok) {
                allOk = false;
                console.warn(`移除資料夾公開權限失敗 (${folderId}) HTTP ${delRes.status}`);
            } else {
                console.log(`✅ 已移除資料夾 ${folderId} 的公開連結權限`);
            }
        }
        return allOk;
    } catch (e) {
        console.warn(`移除資料夾公開權限例外 (${folderId}):`, e);
        return false;
    }
}
/**
 * 分享 (知道連結的人可檢視)
 *
 * 判斷「已分享」：檔案的 permissions[] 裡有 type 是 anyone 的權限 (不論能不能被搜尋，拿到連結的人都能看)。
 * permissions[] 只有在目前使用者能改分享設定時 Drive 才會回傳，所以同時看 capabilities.canShare。
 * App 自己加、也只會自己刪的是：type anyone、role reader、allowFileDiscovery false 的那一個。
 */
const SHARE_READ_FAIL_MSG = '無法讀取分享設定，請稍後再試。';
const SHARE_FIELDS = 'capabilities(canEdit,canShare),permissions(id,type,role,allowFileDiscovery)';

// 從 Drive 的檔案資料算出分享狀態。shared：true = 已分享，false = 私人 (最新、完整的權限清單裡沒有 anyone)，null = 無法確認
export function shareStateFromMeta(meta) {
    const canShare = !!(meta && meta.capabilities && meta.capabilities.canShare === true);
    const perms = (meta && Array.isArray(meta.permissions)) ? meta.permissions : null;
    return {
        canShare,
        canEdit: !!(meta && meta.capabilities && meta.capabilities.canEdit === true),
        shared: perms ? perms.some(p => p && p.type === 'anyone') : null,
        // 分享成功的條件：有一個 anyone、reader 的權限
        hasAnyoneReader: perms ? perms.some(p => p && p.type === 'anyone' && p.role === 'reader') : false
    };
}

const UNKNOWN_SHARE_STATE = { canShare: true, canEdit: false, shared: null, hasAnyoneReader: false };

// 重新讀一次分享狀態；讀不到就是「無法確認」 (不會當成私人)
export async function refreshShareState(fileId) {
    try {
        return await readShareState(fileId, voyaSession.capture());
    } catch (e) {
        console.warn('讀取分享狀態失敗:', e);
        return { ...UNKNOWN_SHARE_STATE };
    }
}

export function itineraryShareUrl(fileId) {
    const directUrl = `https://docs.google.com/uc?export=download&id=${fileId}`;
    return `${window.location.origin}${window.location.pathname}?data=${encodeURIComponent(directUrl)}`;
}

async function readShareState(fileId, ctx) {
    const res = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?fields=${encodeURIComponent(SHARE_FIELDS)}`, {
        headers: { 'Authorization': `Bearer ${ctx.login}` }
    });
    assertSameLogin(ctx);
    if (!res.ok) {
        console.warn(`讀取分享設定 HTTP ${res.status} (${fileId})`);
        throw new Error(SHARE_READ_FAIL_MSG);
    }
    const meta = await res.json();
    assertSameLogin(ctx);
    return shareStateFromMeta(meta);
}

// 複製連結：成功回傳 true。瀏覽器不讓寫剪貼簿時，把連結顯示出來讓人手動複製，回傳 false
export async function copyShareLink(fileId, okMsg = '已複製連結', failPrefix = '請手動複製連結：') {
    const url = itineraryShareUrl(fileId);
    try {
        await navigator.clipboard.writeText(url);
        hookToast(okMsg, 'success', 5000);
        return true;
    } catch (e) {
        hookToast(`${failPrefix}${url}`, 'info', 20000);
        return false;
    }
}

// 按「分享」：先說明並確認，再加上知道連結的人可檢視的權限，讀回確認後才複製連結。成功回傳新的狀態；取消回傳 null
export async function shareItinerary(fileId) {
    if (!isValidDriveId(fileId)) throw new Error('檔案 ID 格式不正確');
    const ctx = voyaSession.capture();
    if (!ctx.login) throw new Error(voyaAuth.loginMsg('請先登入 Google 帳號'));
    if (!confirm('分享後，持有連結者無需登入即可檢視此行程。確定分享？')) return false;
    assertSameLogin(ctx); // 確認視窗開著時換了登入狀態：不做

    const res = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}/permissions`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${ctx.login}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'reader', type: 'anyone', allowFileDiscovery: false })
    });
    assertSameLogin(ctx);
    if (!res.ok) {
        console.warn(`開啟分享 HTTP ${res.status} (${fileId})`);
        throw new Error('分享失敗，請稍後再試。');
    }

    const state = await readShareState(fileId, ctx);
    if (!state.hasAnyoneReader) throw new Error('分享未完成，請稍後再試。');
    await copyShareLink(fileId, '已分享，連結已複製。', '已分享。請手動複製連結：');
    return true;
}

const OTHER_PUBLIC_MSG = '此行程仍有其他公開設定，請至 Google Drive 關閉。';

// 按「停止分享」：只刪 anyone、reader、不能被搜尋的權限，其他權限不碰；讀回確認真的沒有公開了才算成功
export async function unshareItinerary(fileId) {
    if (!isValidDriveId(fileId)) throw new Error('檔案 ID 格式不正確');
    const ctx = voyaSession.capture();
    if (!ctx.login) throw new Error(voyaAuth.loginMsg('請先登入 Google 帳號'));
    if (!confirm('停止後連結將失效，已被複製的內容無法收回。確定停止分享？')) return false;
    assertSameLogin(ctx);

    const listRes = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}/permissions?fields=permissions(id,type,role,allowFileDiscovery)`, {
        headers: { 'Authorization': `Bearer ${ctx.login}` }
    });
    assertSameLogin(ctx);
    if (!listRes.ok) {
        console.warn(`讀取分享設定 HTTP ${listRes.status} (${fileId})`);
        throw new Error(SHARE_READ_FAIL_MSG);
    }
    const listData = await listRes.json();
    assertSameLogin(ctx);
    // 只刪 App 加的那一種：anyone、reader、不能被搜尋。可編輯的連結、可被搜尋的公開、其他權限都不碰
    const linkPerms = (listData.permissions || []).filter(p => p.type === 'anyone' && p.role === 'reader' && p.allowFileDiscovery === false);
    for (const perm of linkPerms) {
        const delRes = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}/permissions/${encodeURIComponent(perm.id)}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${ctx.login}` }
        });
        assertSameLogin(ctx);
        // 我的雲端硬碟分不出權限是直接設的還是從資料夾繼承的；繼承的權限 Drive 會拒絕在檔案上刪除
        if (!delRes.ok) throw new Error(OTHER_PUBLIC_MSG);
    }

    const state = await readShareState(fileId, ctx);
    if (state.shared === true) {
        // 例如可編輯的連結、可被搜尋的公開、從資料夾繼承來的：App 不刪
        hookToast(OTHER_PUBLIC_MSG, 'error', 12000);
        return true;
    }
    if (state.shared !== false) throw new Error('無法確認分享狀態，請稍後再試。');
    hookToast('已停止分享', 'success', 8000);
    return true;
}

// 只有這幾種副檔名、而且不是資料夾或 Google 文件的項目，才算行程檔
function isItineraryFile(file) {
    if (!file || !isValidDriveId(file.id) || typeof file.name !== 'string') return false;
    if (typeof file.mimeType !== 'string' || file.mimeType.startsWith('application/vnd.google-apps.')) return false;
    return /\.(ya?ml|json)$/i.test(file.name);
}

// 2. 讀取資料夾內的行程檔 (子資料夾和其他種類的檔案一律略過：不顯示、不設公開)
export async function listItineraries() {
    const ctx = voyaSession.capture();
    const token = ctx.login;
    if (!token) return [];

    // 列出所有自己擁有的應用資料夾裡的行程 (舊版可能留下多個同名資料夾)
    const folderIds = await getAppFolderIds();
    assertSameLogin(ctx);
    const parentsQuery = folderIds.map(id => `'${id}' in parents`).join(' or ');
    const query = encodeURIComponent(`(${parentsQuery}) and mimeType != '${FOLDER_MIME}' and trashed=false`);
    const listUrl = `https://www.googleapis.com/drive/v3/files?q=${query}&fields=${encodeURIComponent(`files(id,name,mimeType,createdTime,modifiedTime,appProperties,webViewLink,${SHARE_FIELDS})`)}&orderBy=modifiedTime desc`;

    let res = await fetch(listUrl, {
        headers: { 'Authorization': `Bearer ${token}` }
    });
    assertSameLogin(ctx);
    if (res.status === 400) {
        // 萬一 Drive 不接受在清單裡要權限欄位：改用不含權限的清單，分享狀態等按下按鈕時再查
        const basicUrl = `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name,mimeType,createdTime,modifiedTime,appProperties,webViewLink,capabilities(canShare))&orderBy=modifiedTime desc`;
        res = await fetch(basicUrl, { headers: { 'Authorization': `Bearer ${token}` } });
        assertSameLogin(ctx);
    }

    if (!res.ok) throw await driveHttpError(res, `撈取行程失敗: ${res.status}`);
    const data = await res.json();
    assertSameLogin(ctx);
    // 只列出，不改任何檔案的權限：檔案只有在使用者按「分享」時才會變成公開
    return (data.files || []).filter(isItineraryFile);
}

// 存檔用的檔案資訊暫存：檔案 ID -> { nameKey, createdTime, folderId }。nameKey 是上次存檔時「日期與名稱來源」的雜湊，
// 用來判斷這次存檔要不要改檔名。換帳號或登出時清掉 (resetDriveSession)
const fileInfoCache = new Map();

// Drive 查詢字串裡的文字：反斜線與單引號要跳脫
function queryText(text) {
    return String(text).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

// 同資料夾裡檔名含這段文字的檔案 (不含 excludeId 那個)。用來替新檔名加 (2)、(3)
async function namesInFolder(folderId, stem, token, ctx, excludeId = null) {
    const q = encodeURIComponent(`'${queryText(folderId)}' in parents and trashed=false and name contains '${queryText(stem)}'`);
    const res = await fetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=1000`, {
        headers: { 'Authorization': `Bearer ${token}` }
    });
    assertSameLogin(ctx);
    if (!res.ok) throw new Error(`儲存檔案失敗: ${res.status}`);
    const data = await res.json();
    assertSameLogin(ctx);
    return (data.files || []).filter(f => f && f.id !== excludeId && typeof f.name === 'string').map(f => f.name);
}

// 既有檔案的資訊：建立時間、所在資料夾、上次存檔的 nameKey (沒有就是空字串)
async function getFileInfo(fileId, token, ctx) {
    if (fileInfoCache.has(fileId)) return fileInfoCache.get(fileId);
    const res = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?fields=${encodeURIComponent('id,createdTime,parents,appProperties')}`, {
        headers: { 'Authorization': `Bearer ${token}` }
    });
    assertSameLogin(ctx);
    if (!res.ok) throw new Error(`儲存檔案失敗: ${res.status}`);
    const meta = await res.json();
    assertSameLogin(ctx);
    const info = {
        nameKey: (meta.appProperties && typeof meta.appProperties.nameKey === 'string') ? meta.appProperties.nameKey : '',
        createdTime: typeof meta.createdTime === 'string' ? meta.createdTime : '',
        folderId: Array.isArray(meta.parents) && meta.parents.length > 0 ? meta.parents[0] : ''
    };
    fileInfoCache.set(fileId, info);
    return info;
}

/**
 * 3. 將行程存到 Google Drive。
 * - 有 existingFileId：修改既有行程。只會更新這個 ID，而且它必須就是目前打開、Drive 已確認可編輯的檔案。
 *   只有出發日期、路線 (沒有路線時是標題) 改了才改檔名，其他存檔不送 name。
 * - 沒有 existingFileId：新建、匯入、複製。一律開新檔，不用檔名去找舊檔覆蓋。
 * 檔名規則在 data/filename.js：日期 + 空格 + 名稱 + .yaml，同資料夾有同名就加 (2)、(3)。
 * 標題另存在 appProperties.title (行程庫卡片顯示用)。
 */
export async function saveItineraryToDrive(itineraryData, existingFileId = null) {
    // 記下這次存檔開始時的登入狀態；等待之後換了就停止，不再寫入也不設公開
    const ctx = voyaSession.capture();
    const token = ctx.login;
    if (!token) throw new Error(voyaAuth.loginMsg('請先登入 Google 帳號才能儲存至雲端硬碟。'));

    const isUpdate = existingFileId !== null && existingFileId !== undefined;
    if (isUpdate) {
        if (voyaSession.loginChangedSinceConfirm()) throw new Error(voyaAuth.loginMsg(LOGIN_CHANGED_MSG));
        if (!isValidDriveId(existingFileId) || existingFileId !== getWritableFileId()) {
            throw new Error('這個檔案沒有確認可編輯，不能覆寫。');
        }
    }

    // 只收行程物件，存檔前檢查結構，不合格的資料不寫進 Drive
    const invalidMsg = validateItineraryData(itineraryData);
    if (invalidMsg) throw new Error(invalidMsg);

    const contentText = voyaYaml.dumpYaml(itineraryData);

    const boundary = '-------314159265358979323846';
    const delimiter = "\r\n--" + boundary + "\r\n";
    const close_delim = "\r\n--" + boundary + "--";

    const meta = itineraryData.meta;
    const appProperties = buildAppProperties(meta);
    const metadata = { mimeType: 'text/yaml', appProperties };
    if (!isUpdate) {
        const folderId = await getOrCreateAppFolder();
        assertSameLogin(ctx);
        // 新檔會繼承資料夾的權限：資料夾還公開 (或不確定) 就不建立
        await assertFolderNotPublic(folderId, ctx);
        const wanted = buildFileName(meta);
        metadata.name = uniqueFileName(wanted, await namesInFolder(folderId, stemOf(wanted), token, ctx));
        metadata.parents = [folderId];
    } else {
        const info = await getFileInfo(existingFileId, token, ctx);
        // 只有日期或名稱來源改了才改檔名 (上次沒有記錄時改一次，之後就照這個規則)
        if (info.nameKey !== appProperties.nameKey) {
            const wanted = buildFileName(meta, { createdTime: info.createdTime });
            const others = info.folderId ? await namesInFolder(info.folderId, stemOf(wanted), token, ctx, existingFileId) : [];
            metadata.name = uniqueFileName(wanted, others);
        }
    }

    const multipartRequestBody =
        delimiter +
        'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
        JSON.stringify(metadata) +
        delimiter +
        'Content-Type: text/yaml; charset=UTF-8\r\n\r\n' +
        contentText +
        close_delim;

    const uploadUrl = isUpdate
        ? `https://www.googleapis.com/upload/drive/v3/files/${existingFileId}?uploadType=multipart&fields=id,name,webViewLink`
        : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink';

    const uploadRes = await fetch(uploadUrl, {
        method: isUpdate ? 'PATCH' : 'POST',
        headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': `multipart/related; boundary="${boundary}"`
        },
        body: multipartRequestBody
    });

    if (!uploadRes.ok) throw new Error(`儲存檔案失敗: ${uploadRes.status}`);
    const file = await uploadRes.json();
    // 上傳用的是開始時的權杖，所以檔案在發起者自己的 Drive；但登入狀態已換就不再設公開，也不回報成功
    assertSameLogin(ctx);
    if (!file || !isValidDriveId(file.id)) throw new Error('Drive 沒有回傳有效的檔案 ID');
    if (isUpdate && file.id !== existingFileId) throw new Error('Drive 回傳的檔案和要更新的不一致');

    // 記下這次存檔的 nameKey；之後標題以外的內容改了，也不會再送 name
    const cached = fileInfoCache.get(file.id) || { createdTime: new Date().toISOString(), folderId: metadata.parents ? metadata.parents[0] : '' };
    fileInfoCache.set(file.id, { ...cached, nameKey: appProperties.nameKey });

    // 存檔不改任何權限：新檔預設私人；更新既有檔案時，原本的分享設定照舊

    // 直連下載/讀取網址
    const directUrl = `https://docs.google.com/uc?export=download&id=${file.id}`;
    return {
        fileId: file.id,
        fileName: file.name,
        directUrl: directUrl,
        shareUrl: `${window.location.origin}${window.location.pathname}?data=${encodeURIComponent(directUrl)}`
    };
}// 4. 刪除檔案 (移至垃圾桶，可從 Drive 垃圾桶還原；不使用 DELETE，那會永久刪除)
// 成功回傳 true；失敗丟出錯誤
export async function trashDriveFile(fileId, token) {
    if (!isValidDriveId(fileId)) throw new Error('檔案 ID 格式不正確');
    const res = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?fields=id,trashed`, {
        method: 'PATCH',
        headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({ trashed: true })
    });
    if (!res.ok) throw new Error(`移至垃圾桶失敗: ${res.status}`);
    const meta = await res.json();
    if (!meta || meta.trashed !== true) throw new Error('Drive 沒有回報已移至垃圾桶');
    return true;
}

export async function deleteItineraryFromDrive(fileId) {
    const token = voyaAuth.getAccessToken();
    if (!token) return;

    await trashDriveFile(fileId, token);
    hookToast('已移至垃圾桶，可到 Google Drive 垃圾桶還原。', 'success');
    await hookDashboard.render();
}

// 從 Drive 讀行程檔：先讀文字，再用和開檔同一個 YAML／JSON 解析器，並做同樣的結構檢查
export async function fetchItineraryFromDrive(fileId) {
    const token = voyaAuth.getAccessToken();
    if (!token) throw new Error(voyaAuth.loginMsg('請先登入 Google 帳號！'));
    if (!isValidDriveId(fileId)) throw new Error('檔案 ID 格式不正確');

    const res = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, {
        headers: { 'Authorization': `Bearer ${token}` }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rawText = await res.text();
    const data = voyaYaml.parseYamlOrJson(rawText);
    const invalidMsg = validateItineraryData(data);
    if (invalidMsg) throw new Error(invalidMsg);
    return data;
}

// 對外 API (行程庫與匯入畫面的函式已搬到 views/library.js、views/import.js)
export const voyaDrive = {
    refreshShareState,
    shareStateFromMeta,
    shareItinerary,
    unshareItinerary,
    resetDriveSession,
    dropSignedInControls,
    getOrCreateAppFolder,
    listItineraries,
    saveItineraryToDrive,
    deleteItineraryFromDrive
};

// 設定存檔排隊用的存檔函式；存檔當下的帳號 (電子郵件) 與行程網址一起記下：登出再登入後，只有同一個帳號、同一個行程才補存
saver.configure({
    save: (data, fileId) => voyaDrive.saveItineraryToDrive(data, fileId),
    getAccount: () => {
        const profile = voyaAuth.getUserProfile();
        return profile && typeof profile.email === 'string' ? profile.email : '';
    },
    getContext: () => new URLSearchParams(window.location.search).get('data') || ''
});

// 行程庫畫面的序號：每次登入狀態換了就加一，行程庫只畫最後一次的結果 (views/library.js 讀取)
export function bumpDashboardSeq() {
    dashboardSeq++;
    return dashboardSeq;
}

/**
 * 問 Drive 目前登入的帳號能不能編輯這個檔案。
 * 只有明確回報 canEdit === true 才算可寫；查不到、沒權限、網路錯誤一律當唯讀。
 */
async function checkDriveCanEdit(fileId, token) {
    const access = await checkDriveAccess(fileId, token);
    return access.canEdit;
}

/**
 * 問 Drive 目前登入的帳號對這個檔能做什麼：可否編輯、可否改分享設定、目前有沒有分享。
 * 查不到一律當成都不行。
 */
export async function checkDriveAccess(fileId, token) {
    const none = { canEdit: false, canShare: false, shared: null };
    if (!isValidDriveId(fileId) || !token) return none;
    try {
        const fields = encodeURIComponent('capabilities(canEdit,canShare),permissions(id,type,role,allowFileDiscovery)');
        const res = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?fields=${fields}&supportsAllDrives=true`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        if (!res.ok) {
            // 403/404 是朋友或私人檔案的正常情況，不打擾；其他狀態 (401、5xx) 提示可以重試
            if (res.status !== 403 && res.status !== 404) {
                console.warn(`查詢 Drive 編輯權限失敗 (HTTP ${res.status})，改為唯讀`);
                hookToast('無法確認編輯權限，已改為唯讀。', 'info', 5000);
            }
            return none;
        }
        const meta = await res.json();
        return shareStateFromMeta(meta);
    } catch (e) {
        console.warn('查詢 Drive 編輯權限失敗，改為唯讀:', e);
        hookToast('無法確認編輯權限，已改為唯讀。', 'info', 5000);
        return none;
    }
}

// 別人看不到這個行程時顯示的話
export const NOT_SHARED_MSG = '此行程未分享，或連結已失效。';
export const NOT_SHARED_LOGIN_HINT = '若為您的行程，請先登入。';
function notSharedError() {
    const err = new Error(NOT_SHARED_MSG);
    err.notShared = true;
    return err;
}

/**
 * 不帶任何憑證，透過 GAS 代理讀檔 (沒登入時，或登入後用自己的帳號讀不到時)。
 * 不用 API 金鑰直接下載：Drive 會擋外部的直接下載 (回 403 的阻擋頁，沒有跨站標頭)，2026-12-19 實測。
 * 代理回傳錯誤、或回傳的是網頁 (例如 Google 登入頁)，都表示這個檔沒有分享。
 */
export async function readViaProxy(fileId) {
    const gasProxyUrl = VOYA_CONFIG.GAS_PROXY_URL || localStorage.getItem('voyagen_gas_proxy_url') || '';
    if (!gasProxyUrl) throw notSharedError();
    const response = await fetch(`${gasProxyUrl}?id=${fileId}`);
    if (!response.ok) throw new Error(`HTTP 錯誤: ${response.status}`);
    const text = await response.text();
    if (text.trim().startsWith('<')) throw notSharedError();
    let parsed;
    try {
        parsed = voyaYaml.parseYamlOrJson(text);
    } catch (e) {
        throw notSharedError();
    }
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && parsed.error) throw notSharedError();
    return parsed;
}

// Drive 回 403 時讀錯誤原因：限流、額度類的原因不是「沒有權限」
const DRIVE_RATE_LIMIT_REASONS = ['userRateLimitExceeded', 'rateLimitExceeded', 'sharingRateLimitExceeded', 'dailyLimitExceeded', 'quotaExceeded'];
export async function isRateLimited403(response) {
    try {
        const body = await response.clone().json();
        const errors = (body && body.error && Array.isArray(body.error.errors)) ? body.error.errors : [];
        return errors.some(e => e && (DRIVE_RATE_LIMIT_REASONS.includes(e.reason) || e.domain === 'usageLimits'));
    } catch (e) {
        return false; // 讀不出原因的 403 當成沒有權限
    }
}

// 讀 Drive 失敗時的錯誤。403 會讀回應裡的原因寫進 console.warn；原因是缺權限 (沒有 drive.file) 時標 scopeMissing，
// 畫面顯示「尚未授權」而不是「已過期」。限流的 403 不算缺權限
async function driveHttpError(response, message) {
    const err = new Error(message);
    if (response.status !== 403) return err;
    let reasons = [];
    try { reasons = driveErrorReasons(await response.clone().json()); } catch (e) { /* 讀不出原因 */ }
    console.warn(`Drive 回 403，原因: ${reasons.join(', ') || '(讀不出原因)'}`);
    if (!(await isRateLimited403(response)) && isMissingScopeReasons(reasons)) err.scopeMissing = true;
    return err;
}
