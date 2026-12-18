/**
 * VoyaGen Google Drive API v3 整合與 Dashboard 模組
 * 處理資料夾建立、檔案讀寫、公開分享與儀表板卡片渲染
 */

const FOLDER_NAME = 'VoyaGen_Itineraries';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
let cachedFolderIds = null;        // 登入者自己擁有的應用資料夾 ID，最早建立的排第一
let dashboardSeq = 0;              // 行程庫畫面的序號，只畫最後一次、而且還是同一個登入狀態的結果
let cachedFolderLogin = null;      // 暫存的資料夾 ID 屬於哪個登入狀態
let folderLookup = null;           // 進行中的「找或建立資料夾」：{ login, promise }，同一個登入狀態共用
const folderCleanupDone = new Set();    // 已確認清掉公開權限的資料夾 ID
const folderCleanupRunning = new Map(); // 資料夾 ID -> 進行中的清理 (避免同一個資料夾同時跑兩次)
let folderCleanupWarned = false;   // 這次登入已經提示過清理失敗

const LOGIN_CHANGED_MSG = '登入狀態已變更，請重新載入頁面。';

// 登入、登出時呼叫：清掉資料夾 ID 的暫存，換帳號後重新找
function resetDriveSession() {
    cachedFolderIds = null;
    cachedFolderLogin = null;
    folderLookup = null;
    folderCleanupDone.clear();
    folderCleanupRunning.clear();
    folderCleanupWarned = false;
    dashboardSeq++;
    dropSignedInControls();
}

// 登入失效 (到期、登出、換人) 時收掉還留著的操作：開著的分享選單、行程庫的勾選與批次列的計數
function dropSignedInControls() {
    document.querySelectorAll('.voya-share-menu').forEach(m => m.remove());
    document.querySelectorAll('.dashboard-checkbox').forEach(cb => { cb.checked = false; });
    onCheckboxChange();
}

// 等待之後核對登入狀態；換了就丟出錯誤，呼叫端什麼都不寫
function assertSameLogin(ctx) {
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

    if (!res.ok) throw new Error(`Google Drive API 錯誤: ${res.status}`);
    const data = await res.json();
    assertSameLogin(ctx);

    const found = (data.files || [])
        .filter(f => voyaSafe.isValidDriveId(f.id))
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
    if (!newFolder || !voyaSafe.isValidDriveId(newFolder.id)) throw new Error('建立資料夾失敗: Drive 沒有回傳有效的 ID');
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
            showToast('無法移除資料夾的公開連結，稍後會再試。', 'info', 6000);
        }
        return ok;
    });
    folderCleanupRunning.set(folderId, run);
    return run;
}
// 移除資料夾上 App 自己加的那一種公開權限：type 是 anyone 而且 allowFileDiscovery 是 false。
// 可以被搜尋到的公開權限、個人、群組、網域都不碰。全部成功 (含本來就沒有) 回傳 true，否則 false。
async function removeFolderPublicPermission(folderId, token) {
    if (!voyaSafe.isValidDriveId(folderId) || !token) return false;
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
function shareStateFromMeta(meta) {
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
async function refreshShareState(fileId) {
    try {
        return await readShareState(fileId, voyaSession.capture());
    } catch (e) {
        console.warn('讀取分享狀態失敗:', e);
        return { ...UNKNOWN_SHARE_STATE };
    }
}

function itineraryShareUrl(fileId) {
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
async function copyShareLink(fileId, okMsg = '連結已複製。', failPrefix = '請手動複製連結：') {
    const url = itineraryShareUrl(fileId);
    try {
        await navigator.clipboard.writeText(url);
        showToast(okMsg, 'success', 5000);
        return true;
    } catch (e) {
        showToast(`${failPrefix}${url}`, 'info', 20000);
        return false;
    }
}

// 按「分享」：先說明並確認，再加上知道連結的人可檢視的權限，讀回確認後才複製連結。成功回傳新的狀態；取消回傳 null
async function shareItinerary(fileId) {
    if (!voyaSafe.isValidDriveId(fileId)) throw new Error('檔案 ID 格式不正確');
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
async function unshareItinerary(fileId) {
    if (!voyaSafe.isValidDriveId(fileId)) throw new Error('檔案 ID 格式不正確');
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
        showToast(OTHER_PUBLIC_MSG, 'error', 12000);
        return true;
    }
    if (state.shared !== false) throw new Error('無法確認分享狀態，請稍後再試。');
    showToast('已停止分享。', 'success', 8000);
    return true;
}

// 已分享的行程：小選單讓人選「複製連結」或「停止分享」
function openSharedMenu(anchor, fileId, done) {
    document.querySelectorAll('.voya-share-menu').forEach(m => m.remove());
    const menu = document.createElement('div');
    menu.className = 'voya-share-menu fixed z-50 bg-white border border-slate-200 rounded-xl shadow-xl p-2 text-xs w-60';
    menu.innerHTML = `
        <button type="button" data-menu="copy" class="w-full text-left px-3 py-2 rounded-lg hover:bg-slate-100 font-bold text-slate-700"><i class="fa-solid fa-link mr-1.5"></i>複製連結</button>
        <button type="button" data-menu="stop" class="w-full text-left px-3 py-2 rounded-lg hover:bg-rose-50 font-bold text-rose-600"><i class="fa-solid fa-lock mr-1.5"></i>停止分享</button>
        <p class="px-3 pt-1 pb-1 text-[11px] text-slate-400 leading-snug">已被複製的內容無法收回。</p>
    `;
    const rect = anchor.getBoundingClientRect();
    menu.style.top = `${Math.round(rect.bottom + 6)}px`;
    menu.style.left = `${Math.round(Math.max(8, Math.min(rect.left, window.innerWidth - 250)))}px`;
    document.body.appendChild(menu);
    const close = () => { menu.remove(); document.removeEventListener('click', outside, true); };
    const outside = (e) => { if (!menu.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) close(); };
    setTimeout(() => document.addEventListener('click', outside, true), 0);
    menu.querySelector('[data-menu="copy"]').addEventListener('click', async () => { close(); await copyShareLink(fileId); });
    menu.querySelector('[data-menu="stop"]').addEventListener('click', async () => {
        close();
        let acted = false;
        try {
            acted = await unshareItinerary(fileId);
        } catch (err) {
            acted = true;
            console.error('停止分享失敗:', err);
            showToast(err.message, 'error', 6000);
        }
        if (acted) done(await refreshShareState(fileId)); // 不管成功或失敗，都顯示重新讀到的狀態
    });
    return menu;
}

// 分享按鈕被按：私人 -> 分享；已分享 -> 小選單。onChange 收到新的狀態
// 行程庫卡片和行程頁工具列共用。shared：true -> 小選單；false -> 分享；null (無法確認) -> 先重新查，還是不知道就停下。
// onChange(fresh)：分享或停止分享之後 (不管成功或失敗)，收到重新讀到的狀態
async function handleShareClick(anchor, fileId, shared, onChange) {
    const done = (state) => { if (onChange) onChange(state); };
    if (shared !== true && shared !== false) {
        const fresh = await refreshShareState(fileId);
        if (!fresh.canShare) { done(fresh); return; }
        if (fresh.shared === null) {
            showToast('無法確認分享狀態，請稍後再試。', 'error', 6000);
            done(fresh);
            return;
        }
        shared = fresh.shared;
        done(fresh);
    }
    if (shared === true) {
        openSharedMenu(anchor, fileId, done);
        return;
    }
    let acted = false;
    try {
        acted = await shareItinerary(fileId);
    } catch (err) {
        acted = true;
        console.error('開啟分享失敗:', err);
        showToast(err.message, 'error', 6000);
    }
    if (acted) done(await refreshShareState(fileId));
}
// 只有這幾種副檔名、而且不是資料夾或 Google 文件的項目，才算行程檔
function isItineraryFile(file) {
    if (!file || !voyaSafe.isValidDriveId(file.id) || typeof file.name !== 'string') return false;
    if (typeof file.mimeType !== 'string' || file.mimeType.startsWith('application/vnd.google-apps.')) return false;
    return /\.(ya?ml|json)$/i.test(file.name);
}

// 2. 讀取資料夾內的行程檔 (子資料夾和其他種類的檔案一律略過：不顯示、不設公開)
async function listItineraries() {
    const ctx = voyaSession.capture();
    const token = ctx.login;
    if (!token) return [];

    // 列出所有自己擁有的應用資料夾裡的行程 (舊版可能留下多個同名資料夾)
    const folderIds = await getAppFolderIds();
    assertSameLogin(ctx);
    const parentsQuery = folderIds.map(id => `'${id}' in parents`).join(' or ');
    const query = encodeURIComponent(`(${parentsQuery}) and mimeType != '${FOLDER_MIME}' and trashed=false`);
    const listUrl = `https://www.googleapis.com/drive/v3/files?q=${query}&fields=${encodeURIComponent(`files(id,name,mimeType,createdTime,modifiedTime,webViewLink,${SHARE_FIELDS})`)}&orderBy=modifiedTime desc`;

    let res = await fetch(listUrl, {
        headers: { 'Authorization': `Bearer ${token}` }
    });
    assertSameLogin(ctx);
    if (res.status === 400) {
        // 萬一 Drive 不接受在清單裡要權限欄位：改用不含權限的清單，分享狀態等按下按鈕時再查
        const basicUrl = `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name,mimeType,createdTime,modifiedTime,webViewLink,capabilities(canShare))&orderBy=modifiedTime desc`;
        res = await fetch(basicUrl, { headers: { 'Authorization': `Bearer ${token}` } });
        assertSameLogin(ctx);
    }

    if (!res.ok) throw new Error(`撈取行程失敗: ${res.status}`);
    const data = await res.json();
    assertSameLogin(ctx);
    // 只列出，不改任何檔案的權限：檔案只有在使用者按「分享」時才會變成公開
    return (data.files || []).filter(isItineraryFile);
}

/**
 * 3. 將行程存到 Google Drive。
 * - 有 existingFileId：修改既有行程。只會更新這個 ID，而且它必須就是目前打開、Drive 已確認可編輯的檔案。
 * - 沒有 existingFileId：新建、匯入、複製、AI 產生。一律開新檔，不用檔名去找舊檔覆蓋。
 */
async function saveItineraryToDrive(fileName, itineraryData, existingFileId = null) {
    // 記下這次存檔開始時的登入狀態；等待之後換了就停止，不再寫入也不設公開
    const ctx = voyaSession.capture();
    const token = ctx.login;
    if (!token) throw new Error(voyaAuth.loginMsg('請先登入 Google 帳號才能儲存至雲端硬碟'));

    fileName = (typeof fileName === 'string' && fileName.trim()) ? fileName.trim() : 'itinerary';

    const isUpdate = existingFileId !== null && existingFileId !== undefined;
    if (isUpdate) {
        if (voyaSession.loginChangedSinceConfirm()) throw new Error(voyaAuth.loginMsg(LOGIN_CHANGED_MSG));
        if (!voyaSafe.isValidDriveId(existingFileId) || existingFileId !== window.currentLoadedFileId) {
            throw new Error('這個檔案沒有確認可編輯，不能覆寫。');
        }
    }

    // 只收行程物件，存檔前檢查結構，不合格的資料不寫進 Drive
    const invalidMsg = voyaSafe.validateItineraryData(itineraryData);
    if (invalidMsg) throw new Error(invalidMsg);

    const safeFileName = /\.(ya?ml|json)$/i.test(fileName) ? fileName : `${fileName}.yaml`;

    const isYaml = /\.ya?ml$/i.test(safeFileName);
    const contentText = (isYaml && window.voyaYaml) ? window.voyaYaml.dumpYaml(itineraryData) : JSON.stringify(itineraryData, null, 2);

    const boundary = '-------314159265358979323846';
    const delimiter = "\r\n--" + boundary + "\r\n";
    const close_delim = "\r\n--" + boundary + "--";

    const metadata = {
        name: safeFileName,
        mimeType: isYaml ? 'text/yaml' : 'application/json'
    };
    if (!isUpdate) {
        const folderId = await getOrCreateAppFolder();
        assertSameLogin(ctx);
        // 新檔會繼承資料夾的權限：資料夾還公開 (或不確定) 就不建立
        await assertFolderNotPublic(folderId, ctx);
        metadata.parents = [folderId];
    }

    const multipartRequestBody =
        delimiter +
        'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
        JSON.stringify(metadata) +
        delimiter +
        `Content-Type: ${isYaml ? 'text/yaml' : 'application/json'}; charset=UTF-8\r\n\r\n` +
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
    if (!file || !voyaSafe.isValidDriveId(file.id)) throw new Error('Drive 沒有回傳有效的檔案 ID');
    if (isUpdate && file.id !== existingFileId) throw new Error('Drive 回傳的檔案和要更新的不一致');

    // 存檔不改任何權限：新檔預設私人；更新既有檔案時，原本的分享設定照舊

    // 直連下載/讀取網址
    const directUrl = `https://docs.google.com/uc?export=download&id=${file.id}`;
    return {
        fileId: file.id,
        fileName: file.name,
        directUrl: directUrl,
        shareUrl: `${window.location.origin}${window.location.pathname}?data=${encodeURIComponent(directUrl)}`
    };
}
// 4. 刪除檔案 (移至垃圾桶，可從 Drive 垃圾桶還原；不使用 DELETE，那會永久刪除)
// 成功回傳 true；失敗丟出錯誤
async function trashDriveFile(fileId, token) {
    if (!voyaSafe.isValidDriveId(fileId)) throw new Error('檔案 ID 格式不正確');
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

async function deleteItineraryFromDrive(fileId) {
    const token = voyaAuth.getAccessToken();
    if (!token) return;

    await trashDriveFile(fileId, token);
    showToast('已移至垃圾桶，可到 Google Drive 垃圾桶還原。', 'success');
    await renderDashboard();
}

// 5. 渲染 Dashboard 儀表板
// 行程庫上方一次性的說明，關掉後記在 localStorage，不再出現
const PRIVATE_NOTICE_KEY = 'voyagen_private_notice_dismissed';
function privateNoticeHtml() {
    if (localStorage.getItem(PRIVATE_NOTICE_KEY) === '1') return '';
    return `
        <div id="private-notice" class="col-span-full p-4 rounded-xl bg-sky-50 border border-sky-200 text-sm text-sky-900 flex items-start gap-3">
            <i class="fa-solid fa-lock mt-0.5"></i>
            <p class="flex-1 leading-relaxed">行程預設為私人。如需分享，請點選「分享」。</p>
            <button type="button" id="private-notice-close" class="text-sky-700 hover:text-sky-900 text-xs font-bold px-2 py-1 rounded-lg hover:bg-sky-100" aria-label="關閉說明">關閉</button>
        </div>
    `;
}
function bindPrivateNotice(container) {
    const btn = container.querySelector('#private-notice-close');
    if (!btn) return;
    btn.addEventListener('click', () => {
        localStorage.setItem(PRIVATE_NOTICE_KEY, '1');
        const box = container.querySelector('#private-notice');
        if (box) box.remove();
    });
}

async function renderDashboard() {
    const container = document.getElementById('dashboard-list');
    if (!container) return;

    // 只畫最後一次、而且登入狀態沒變的結果，舊帳號的清單不會出現在新帳號的畫面
    const mySeq = ++dashboardSeq;
    const dashCtx = voyaSession.capture();
    const isStale = () => mySeq !== dashboardSeq || !voyaSession.isSameLogin(dashCtx);

    // 沒登入時沒有可以勾選的行程：批次列收起；登入後才顯示
    const batchBar = document.getElementById('dashboard-batch-bar');
    const loggedIn = voyaAuth.isLoggedIn();
    if (batchBar) batchBar.classList.toggle('hidden', !loggedIn);

    if (!loggedIn) {
        container.innerHTML = `
            <div class="border-2 border-dashed border-slate-200 rounded-3xl p-8 md:p-10 text-center bg-white/50 col-span-full">
                <div class="w-14 h-14 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center mx-auto mb-4 text-xl">
                    <i class="fa-solid fa-cloud-arrow-up"></i>
                </div>
                <h3 class="font-black text-slate-900 text-2xl mb-2">${voyaSafe.escapeHtml(voyaAuth.loginMsg('尚未連結 Google Drive 帳號'))}</h3>
                <p class="text-sm text-slate-500 max-w-md mx-auto mb-6">登入 Google 帳號授權後，系統將為您建立專屬行程雲端資料夾，並列出所有行程。</p>
                
                <!-- Warning Banner -->
                <div class="mb-6 p-4 rounded-xl bg-amber-50 border border-amber-200 text-left text-xs text-amber-800 space-y-1.5 leading-relaxed max-w-md mx-auto">
                    <div class="font-bold flex items-center gap-1.5 text-amber-900 text-sm">
                        <i class="fa-solid fa-triangle-exclamation"></i>
                        <span>安全性說明與提示</span>
                    </div>
                    <p>
                        ⚠️ <strong>未經過 Google 驗證提示</strong>：本應用程式目前未向 Google 提交正式審核（受限於 Google 針對 Google Drive 存取權限的複雜驗證門檻）。
                    </p>
                    <p>
                        當您點擊下方登入時，Google 會顯示「此應用程式未經 Google 驗證」的安全警示畫面。<strong>如果您有任何疑慮，請勿登入授權。</strong>如欲繼續使用，請點選該畫面左下角的「<strong>進階 (Advanced)</strong>」，並選擇「<strong>前往 VoyaGen (不安全)</strong>」以完成授權。
                    </p>
                </div>

                <button onclick="voyaAuth.login()" class="bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold px-6 py-3 rounded-xl transition-all shadow-md">
                    立即登入 Google 帳號
                </button>
            </div>
        `;
        dropSignedInControls(); // 卡片已經拿掉：勾選計數歸零、批次鍵停用、分享選單關掉
        return;
    }

    container.innerHTML = `
        <div class="col-span-full py-12 text-center text-slate-400">
            <i class="fa-solid fa-circle-notch fa-spin text-2xl mb-2 block text-indigo-600"></i>
            <span class="text-xs font-medium">讀取 Google Drive 行程庫中...</span>
        </div>
    `;

    try {
        const files = await listItineraries();
        if (isStale()) return;

        if (files.length === 0) {
            container.innerHTML = privateNoticeHtml() + `
                <div class="border border-slate-200 rounded-2xl p-8 text-center bg-white col-span-full">
                    <div class="w-12 h-12 rounded-full bg-amber-50 text-amber-500 flex items-center justify-center mx-auto mb-3 text-lg">
                        <i class="fa-solid fa-folder-open"></i>
                    </div>
                    <h3 class="font-bold text-slate-800 text-base mb-1">雲端資料夾空空如也</h3>
                    <p class="text-xs text-slate-500 max-w-md mx-auto mb-4">您在 Google Drive 的 VoyaGen_Itineraries 資料夾中尚無行程。立即點擊下方按鈕開始生成第一個 AI 行程吧！</p>
                    <button onclick="navigateTo('generator')" class="hidden bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold px-5 py-2.5 rounded-xl transition-all inline-flex items-center gap-2">
                        <i class="fa-solid fa-wand-magic-sparkles"></i> 建立第一個行程
                    </button>
                </div>
            `;
            bindPrivateNotice(container);
            return;
        }

        // 只列出 ID 格式正確的檔案；檔名、ID 都來自 Drive，一律跳脫後才放進 HTML，
        // 按鈕事件改用 addEventListener (不把檔名或 ID 拼進 onclick)
        const safeFiles = files.filter(file => voyaSafe.isValidDriveId(file.id));
        const filesById = new Map(safeFiles.map(file => [file.id, file]));
        const esc = voyaSafe.escapeHtml;

        container.innerHTML = privateNoticeHtml() + safeFiles.map(file => {
            const shareUrl = itineraryShareUrl(file.id);
            const share = shareStateFromMeta(file);
            // 分享狀態與按鈕：只有能改這個檔分享設定的人看得到
            const shareBadge = !share.canShare ? '' : (share.shared === true
                ? '<span class="share-badge inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-2 py-0.5 ml-2"><i class="fa-solid fa-globe"></i>已分享</span>'
                : (share.shared === false
                    ? '<span class="share-badge inline-flex items-center gap-1 text-[10px] font-bold text-slate-500 bg-slate-50 border border-slate-200 rounded-full px-2 py-0.5 ml-2"><i class="fa-solid fa-lock"></i>私人</span>'
                    : '<span class="share-badge inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-full px-2 py-0.5 ml-2"><i class="fa-solid fa-circle-question"></i>無法確認</span>'));
            const shareBtn = !share.canShare ? '' : `
                        <button type="button" data-action="share" data-file-id="${esc(file.id)}" class="bg-indigo-50 hover:bg-indigo-100 text-indigo-600 border border-indigo-200/80 h-8 px-2.5 rounded-xl transition-all flex items-center justify-center gap-1 text-xs font-bold shadow-sm" data-tooltip="${share.shared === true ? '管理分享' : (share.shared === false ? '分享' : '重試')}">
                            <i class="fa-solid ${share.shared === true ? 'fa-link' : (share.shared === false ? 'fa-share-nodes' : 'fa-rotate')}"></i><span>${share.shared === true ? '連結' : (share.shared === false ? '分享' : '重試')}</span>
                        </button>`;
            const modifiedDate = new Date(file.modifiedTime).toLocaleDateString('zh-TW', { year: 'numeric', month: '2-digit', day: '2-digit' });
            const displayName = esc(String(file.name || '').replace(/\.(json|yaml|yml)$/i, ''));

            return `
                <div class="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm hover:shadow-md transition-all flex flex-col justify-between">
                    <div>
                        <div class="flex items-center justify-between gap-2 mb-2">
                            <div class="flex items-center gap-2.5 min-w-0">
                                <input type="checkbox" class="dashboard-checkbox rounded border-slate-300 text-sky-600 focus:ring-sky-500 w-4 h-4 cursor-pointer shrink-0" data-file-id="${esc(file.id)}" onchange="voyaDrive.onCheckboxChange()">
                                <h3 class="font-bold text-slate-800 text-base truncate" title="${displayName}">
                                    <a href="${esc(shareUrl)}" class="hover:text-blue-600 transition-colors cursor-pointer">${displayName}</a>
                                </h3>
                            </div>
                        </div>
                        <p class="text-xs text-slate-400 mb-4 flex items-center gap-1 pl-6">
                            <i class="fa-regular fa-clock"></i>
                            最後更新：${esc(modifiedDate)}
                            ${shareBadge}
                        </p>
                    </div>

                    <div class="flex items-center justify-between pt-3 border-t border-slate-100 gap-1.5 flex-wrap">
                        <a href="${esc(shareUrl)}" class="flex-grow bg-blue-50 hover:bg-blue-100 text-blue-600 border border-blue-200/80 text-xs font-extrabold px-2.5 py-2 rounded-xl text-center transition-all flex items-center justify-center gap-1.5 shadow-sm h-8">
                            <i class="fa-solid fa-folder-open text-xs"></i>
                            <span>開啟行程</span>
                        </a>
                        <button type="button" data-action="download" data-file-id="${esc(file.id)}" class="bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200/80 w-8 h-8 rounded-xl transition-all flex items-center justify-center text-xs shadow-sm animate-fade-in" data-tooltip="下載 YAML">
                            <i class="fa-solid fa-file-code"></i>
                        </button>
                        <button type="button" data-action="pdf" data-file-id="${esc(file.id)}" class="bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200/80 w-8 h-8 rounded-xl transition-all flex items-center justify-center text-xs shadow-sm animate-fade-in" data-tooltip="匯出 PDF">
                            <i class="fa-solid fa-file-pdf"></i>
                        </button>
                        ${shareBtn}
                        <button type="button" data-action="trash" data-file-id="${esc(file.id)}" class="bg-slate-50 hover:bg-rose-50 text-slate-400 hover:text-rose-600 border border-slate-200/80 w-8 h-8 rounded-xl transition-all flex items-center justify-center text-xs shadow-sm" data-tooltip="移至垃圾桶">
                            <i class="fa-solid fa-trash-can"></i>
                        </button>
                    </div>
                </div>
            `;
        }).join('');

        container.querySelectorAll('button[data-action]').forEach(btn => {
            const file = filesById.get(btn.getAttribute('data-file-id'));
            if (!file) return;
            const action = btn.getAttribute('data-action');
            btn.addEventListener('click', async () => {
                if (action === 'download') {
                    downloadJsonFromDashboard(file.id, file.name);
                } else if (action === 'pdf') {
                    exportPdfFromDashboard(file.id);
                } else if (action === 'share') {
                    const shared = shareStateFromMeta(file).shared;
                    await handleShareClick(btn, file.id, shared, (fresh) => {
                        // 行程頁如果開著同一個行程，也換成重新讀到的狀態
                        if (window.voyaRender && typeof window.voyaRender.updateShareInfo === 'function') window.voyaRender.updateShareInfo(file.id, fresh);
                        renderDashboard();
                    });
                } else if (action === 'trash') {
                    if (!confirm('確定要將此行程移至垃圾桶嗎？可從 Google Drive 垃圾桶還原。')) return;
                    try {
                        await deleteItineraryFromDrive(file.id);
                    } catch (err) {
                        console.error('移至垃圾桶失敗:', err);
                        showToast(`移至垃圾桶失敗: ${err.message}`, 'error', 5000);
                    }
                }
            });
        });
        bindPrivateNotice(container);
        // 初始化批次列狀態
        onCheckboxChange();

    } catch (err) {
        if (isStale()) return;
        console.error('載入儀表板失敗:', err);
        const isAuthError = err.message.includes('401') || err.message.includes('403');
        container.innerHTML = `
            <div class="border-2 border-dashed ${isAuthError ? 'border-rose-200 bg-rose-50/50' : 'border-slate-200 bg-white'} rounded-2xl p-8 text-center col-span-full">
                <div class="w-12 h-12 rounded-full ${isAuthError ? 'bg-rose-100 text-rose-600' : 'bg-slate-100 text-slate-500'} flex items-center justify-center mx-auto mb-3 text-lg">
                    <i class="fa-solid ${isAuthError ? 'fa-lock' : 'fa-circle-exclamation'}"></i>
                </div>
                <h3 class="font-bold text-slate-800 text-base mb-1">${isAuthError ? 'Google Drive 授權已過期或失效' : '讀取雲端資料夾失敗'}</h3>
                <p class="text-xs text-slate-500 max-w-md mx-auto mb-2">${isAuthError ? '請點擊下方按鈕重新完成 Google 帳號授權連線。' : voyaSafe.escapeHtml(err.message)}</p>
                <p class="text-[10px] text-amber-600 max-w-md mx-auto mb-4 leading-normal">⚠️ 本專案為開源工具，目前未提交 Google 官方審核。登入時會跳出安全警告。如有疑慮請勿登入；如欲繼續使用，可於警告頁面點選「進階 ➡️ 前往 VoyaGen (不安全)」進行授權。</p>
                <button onclick="voyaAuth.login()" class="bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold px-5 py-2.5 rounded-xl transition-all shadow-sm">
                    <svg class="w-4 h-4 inline-block mr-1.5" viewBox="0 0 24 24"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/></svg>
                    重新連結 Google 帳號
                </button>
            </div>
        `;
    }
}

/**
 * 批次勾選與動作控制
 */
function onCheckboxChange() {
    const checkboxes = Array.from(document.querySelectorAll('.dashboard-checkbox'));
    const checkedCount = checkboxes.filter(cb => cb.checked).length;
    const countLabel = document.getElementById('selected-count-label');
    const selectAllCb = document.getElementById('select-all-checkbox');
    
    const btns = [
        document.getElementById('batch-download-btn'),
        document.getElementById('batch-export-btn'),
        document.getElementById('batch-delete-btn')
    ];

    if (checkedCount > 0) {
        if (countLabel) {
            countLabel.innerText = `已選擇 ${checkedCount} 個行程`;
            countLabel.classList.remove('text-slate-500');
            countLabel.classList.add('text-slate-800');
        }
        btns.forEach(btn => {
            if (btn) {
                btn.removeAttribute('disabled');
                btn.classList.remove('opacity-50', 'pointer-events-none', 'cursor-not-allowed');
            }
        });
    } else {
        if (countLabel) {
            countLabel.innerText = `請勾選行程進行批次操作`;
            countLabel.classList.remove('text-slate-800');
            countLabel.classList.add('text-slate-500');
        }
        btns.forEach(btn => {
            if (btn) {
                btn.setAttribute('disabled', 'true');
                btn.classList.add('opacity-50', 'pointer-events-none', 'cursor-not-allowed');
            }
        });
    }

    if (selectAllCb) {
        selectAllCb.checked = (checkboxes.length > 0 && checkedCount === checkboxes.length);
    }
}

function toggleSelectAll(isChecked) {
    const checkboxes = document.querySelectorAll('.dashboard-checkbox');
    checkboxes.forEach(cb => {
        cb.checked = isChecked;
    });
    onCheckboxChange();
}

async function deleteSelectedItineraries() {
    const checkedBoxes = Array.from(document.querySelectorAll('.dashboard-checkbox:checked'));
    if (checkedBoxes.length === 0) return;

    if (!confirm(`確定要將選取的 ${checkedBoxes.length} 個行程移至垃圾桶嗎？`)) return;

    const ctx = voyaSession.capture();
    const token = ctx.login;
    if (!token) return;

    showToast(`正在將 ${checkedBoxes.length} 個行程移至垃圾桶...`, 'info', 5000);

    // 逐筆檢查回應，分開計算成功與失敗的筆數
    let trashedCount = 0;
    let failedCount = 0;
    for (const cb of checkedBoxes) {
        const fileId = cb.getAttribute('data-file-id');
        try {
            assertSameLogin(ctx); // 途中換了登入狀態：剩下的不處理，算成沒成功

            await trashDriveFile(fileId, token);
            trashedCount++;
        } catch (err) {
            failedCount++;
            console.warn(`移至垃圾桶失敗 ${fileId}:`, err);
        }
    }

    // 固定顯示兩個數字；沒成功的可能是失敗，也可能是伺服器已處理但沒回應，所以請使用者重新整理確認
    const summary = `移至垃圾桶：成功 ${trashedCount} 個，沒成功 ${failedCount} 個。`;
    if (failedCount === 0) {
        showToast(`🎉 ${summary}可從 Google Drive 垃圾桶還原。`, 'success', 5000);
    } else {
        showToast(`${summary}請重新整理行程庫確認。`, 'error', 8000);
    }
    await renderDashboard();
}

// 顯示非阻塞式 Toast 提示與進度 Notify
function showToast(message, type = 'info', duration = 3000) {
    const container = document.getElementById('toast-container');
    if (!container) return null;

    const toast = document.createElement('div');
    const bgClass = type === 'success' ? 'bg-slate-900 text-emerald-400 border-emerald-500/30'
        : type === 'error' ? 'bg-rose-900 text-rose-200 border-rose-500/30'
        : 'bg-slate-900 text-indigo-300 border-indigo-500/30';
    const icon = type === 'success' ? 'fa-circle-check text-emerald-400'
        : type === 'error' ? 'fa-circle-exclamation text-rose-400'
        : 'fa-circle-info text-indigo-400';

    toast.className = `${bgClass} border px-4 py-3 rounded-xl shadow-xl backdrop-blur-md flex items-center gap-3 text-sm font-bold animate-fade-in transition-all z-50`;
    // 訊息可能含行程檔、Drive 或 AI 回傳的文字，不能當 HTML。
    // 保留 <span>：上傳和批次匯出會用 progressToast.querySelector('span') 更新進度文字。
    const iconEl = document.createElement('i');
    iconEl.className = `fa-solid ${icon}`;
    const textEl = document.createElement('span');
    textEl.textContent = String(message);
    toast.appendChild(iconEl);
    toast.appendChild(textEl);

    container.appendChild(toast);

    if (duration > 0) {
        setTimeout(() => {
            toast.style.opacity = '0';
            setTimeout(() => toast.remove(), 300);
        }, duration);
    }
    return toast;
}

// 6. 選擇並批次上傳多個本地 YAML / JSON 檔案至 Google Drive
async function uploadLocalJsonFile(fileInput) {
    if (!fileInput.files || fileInput.files.length === 0) return;
    const files = Array.from(fileInput.files);
    const total = files.length;
    let successCount = 0;

    const ctx = voyaSession.capture();
    // 開始前登入就已經到期：整批不做，只提示一次 (沒登入過的人照舊逐檔顯示原本的句子)
    if (!ctx.login && voyaAuth.isLoginExpired()) {
        voyaAuth.toastLoginNeeded(voyaAuth.EXPIRED_MSG, 'error', 6000);
        fileInput.value = '';
        return;
    }

    const progressToast = showToast(`正在準備上傳 ${total} 個行程...`, 'info', 0);

    for (let i = 0; i < total; i++) {
        // 匯入途中換了登入狀態：剩下的檔案不上傳到新帳號
        if (!voyaSession.isSameLogin(ctx)) {
            voyaAuth.toastLoginNeeded(LOGIN_CHANGED_MSG, 'error', 6000);
            break;
        }
        const file = files[i];
        const fileName = (file.name.endsWith('.yaml') || file.name.endsWith('.yml') || file.name.endsWith('.json')) 
            ? file.name 
            : `${file.name}.yaml`;

        if (progressToast) {
            progressToast.querySelector('span').innerText = `[${i + 1}/${total}] 上傳中：${fileName}...`;
        }

        try {
            const text = await file.text();
            // 讀檔期間換了登入狀態：這個檔和剩下的都不存
            if (!voyaSession.isSameLogin(ctx)) {
                voyaAuth.toastLoginNeeded(LOGIN_CHANGED_MSG, 'error', 6000);
                break;
            }
            const data = window.voyaYaml ? window.voyaYaml.parseYamlOrJson(text) : JSON.parse(text);
            const invalidMsg = voyaSafe.validateItineraryData(data);
            if (invalidMsg) throw new Error(invalidMsg);
            await saveItineraryToDrive(fileName, data);
            successCount++;
        } catch (err) {
            console.error(`上傳 ${fileName} 失敗:`, err);
            showToast(voyaSafe.endSentence(`無法匯入 ${fileName}：${err.message}`), 'error', 4000);
        }
    }

    if (progressToast) progressToast.remove();

    if (successCount > 0) {
        showToast(`🎉 成功完成 ${successCount}/${total} 個行程上傳！`, 'success', 3500);
        await renderDashboard();
    }

    fileInput.value = ''; // 清空 input 方便重複選擇
}

// 從 Drive 讀行程檔：先讀文字，再用和開檔同一個 YAML／JSON 解析器，並做同樣的結構檢查
async function fetchItineraryFromDrive(fileId) {
    const token = voyaAuth.getAccessToken();
    if (!token) throw new Error(voyaAuth.loginMsg('請先登入 Google 帳號！'));
    if (!voyaSafe.isValidDriveId(fileId)) throw new Error('檔案 ID 格式不正確');

    const res = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, {
        headers: { 'Authorization': `Bearer ${token}` }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rawText = await res.text();
    const data = window.voyaYaml ? window.voyaYaml.parseYamlOrJson(rawText) : JSON.parse(rawText);
    const invalidMsg = voyaSafe.validateItineraryData(data);
    if (invalidMsg) throw new Error(invalidMsg);
    return data;
}

// 觸發瀏覽器下載一份 YAML (副檔名和內容一致)
function triggerYamlDownload(data, name) {
    const yamlStr = window.voyaYaml ? window.voyaYaml.dumpYaml(data) : JSON.stringify(data, null, 2);
    const isYaml = !!window.voyaYaml;
    const blob = new Blob([yamlStr], { type: isYaml ? 'text/yaml;charset=utf-8;' : 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const cleanName = String(name || 'itinerary').replace(/\.(json|yaml|yml)$/i, '').replace(/[/\\?%*:|"<>]/g, '_') || 'itinerary';
    a.download = `${cleanName}.${isYaml ? 'yaml' : 'json'}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

// 取得勾選卡片上的行程名稱 (顯示用的檔名，已去掉副檔名)
function getCardName(cb, fallback) {
    const card = cb.closest('.bg-white');
    const titleEl = card ? card.querySelector('h3') : null;
    return (titleEl && titleEl.textContent.trim()) || fallback;
}

// 下載單個行程檔案至本地 (匯出 YAML)
async function downloadJsonFromDashboard(fileId, fileName) {
    const toast = showToast('正在下載行程 YAML 檔案...', 'info', 0);
    try {
        const data = await fetchItineraryFromDrive(fileId);
        triggerYamlDownload(data, fileName);
        toast.remove();
        showToast('🎉 行程 YAML 檔案下載成功！', 'success');
    } catch (err) {
        toast.remove();
        console.error(err);
        showToast(`下載失敗: ${err.message}`, 'error');
    }
}

// 匯出單個 PDF
async function exportPdfFromDashboard(fileId) {
    const toast = showToast('正在下載行程內容以準備列印...', 'info', 0);
    try {
        const data = await fetchItineraryFromDrive(fileId);
        toast.remove();
        if (typeof window.exportItineraryToPdf === 'function') {
            await window.exportItineraryToPdf(data);
        } else {
            throw new Error('PDF 匯出模組尚未載入完成');
        }
    } catch (err) {
        toast.remove();
        console.error(err);
        showToast(`PDF 匯出失敗: ${err.message}`, 'error');
    }
}

// 批次下載所選行程 (YAML)
async function downloadSelectedJson() {
    const checkboxes = Array.from(document.querySelectorAll('.dashboard-checkbox:checked'));
    if (checkboxes.length === 0) return;

    const total = checkboxes.length;
    const progressToast = showToast(`正在準備批次下載 ${total} 個行程...`, 'info', 0);

    let successCount = 0;
    for (let i = 0; i < total; i++) {
        const cb = checkboxes[i];
        const fileId = cb.getAttribute('data-file-id');
        const name = getCardName(cb, `itinerary-${i + 1}`);

        if (progressToast) {
            progressToast.querySelector('span').innerText = `[${i + 1}/${total}] 下載中：${name}...`;
        }

        try {
            const data = await fetchItineraryFromDrive(fileId);
            triggerYamlDownload(data, name);
            successCount++;
            await new Promise(r => setTimeout(r, 300));
        } catch (err) {
            console.error(`下載 ${name} 失敗:`, err);
            showToast(`下載 ${name} 失敗: ${err.message}`, 'error', 4000);
        }
    }

    if (progressToast) progressToast.remove();
    showToast(`批次下載：成功 ${successCount} 個，沒成功 ${total - successCount} 個。`, successCount === total ? 'success' : 'error');
}

// 批次匯出所選 PDF (每個行程彈出獨立 PDF 視窗)
async function exportSelectedPdf() {
    const checkboxes = Array.from(document.querySelectorAll('.dashboard-checkbox:checked'));
    if (checkboxes.length === 0) return;

    const total = checkboxes.length;
    const progressToast = showToast(`正在準備批次匯出 ${total} 個行程 PDF...`, 'info', 0);

    const itineraries = [];
    
    // 1. 批次下載所有檔案的內容
    for (let i = 0; i < total; i++) {
        const cb = checkboxes[i];
        const fileId = cb.getAttribute('data-file-id');
        const rawName = getCardName(cb, `itinerary-${i + 1}`);

        if (progressToast) {
            progressToast.querySelector('span').innerText = `[${i + 1}/${total}] 載入行程資料：${rawName}...`;
        }

        try {
            itineraries.push(await fetchItineraryFromDrive(fileId));
        } catch (err) {
            console.error(`載入 ${rawName} 失敗:`, err);
            showToast(`載入 ${rawName} 失敗: ${err.message}`, 'error', 4000);
        }
    }
    if (progressToast) progressToast.remove();

    if (itineraries.length === 0) {
        showToast('沒有成功載入任何行程，無法列印', 'error');
        return;
    }

    // 2. 呼叫核心列印 (每個行程獨立彈出)
    if (typeof window.exportItineraryToPdf === 'function') {
        await window.exportItineraryToPdf(itineraries);
    } else {
        showToast('PDF 匯出模組尚未載入完成', 'error');
    }
}

// 暴露全域 API
window.voyaDrive = {
    refreshShareState,
    shareStateFromMeta,
    handleShareClick,
    shareItinerary,
    unshareItinerary,
    resetDriveSession,
    dropSignedInControls,
    getOrCreateAppFolder,
    listItineraries,
    saveItineraryToDrive,
    deleteItineraryFromDrive,
    deleteSelectedItineraries,
    onCheckboxChange,
    toggleSelectAll,
    uploadLocalJsonFile,
    renderDashboard,
    showToast,
    downloadJsonFromDashboard,
    exportPdfFromDashboard,
    downloadSelectedJson,
    exportSelectedPdf
};
