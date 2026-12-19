/**
 * VoyaGen 登入狀態與畫面狀態的共用核對機制
 *
 * 規則：每個會等待的動作 (開檔、找資料夾、AI 產生、AI 聊天、存檔) 開始時呼叫 capture() 記下
 * 「登入狀態」和「畫面序號」；結果回來時用 isCurrent() / isSameLogin() 核對，不一樣就整個丟掉。
 *
 * 可寫的檔案 ID 綁在「確認可以編輯時的登入狀態」上：getWritableFileId() 讀取時，
 * 若登入狀態已經換了 (例如另一個分頁換了帳號)，就回傳 null，所有寫入入口因此一起擋住。
 */
let viewSeq = 0;          // 畫面上的行程或檔案每換一次就加一
let writable = null;      // { fileId, login }：Drive 確認可以編輯時的檔案與登入狀態

// 取得存取權杖的函式：由 auth.js 註冊 (session.js 不 import 任何檔案，才能最先被評估)
let tokenProvider = () => '';
export function setTokenProvider(fn) {
    tokenProvider = fn;
}

// 目前的登入狀態：用存取權杖代表 (登出、到期、換帳號都會讓它改變)
function currentLogin() {
    try {
        return tokenProvider() || '';
    } catch (e) {
        return '';
    }
}

function capture() {
    return { login: currentLogin(), view: viewSeq };
}

function isSameLogin(ctx) {
    return !!ctx && ctx.login === currentLogin();
}

function isCurrent(ctx) {
    return isSameLogin(ctx) && ctx.view === viewSeq;
}

// 畫面換成另一份行程 (或清空) 時呼叫；之前開始的動作都會因此作廢
function bumpView() {
    viewSeq++;
    return viewSeq;
}

function setWritable(fileId, login) {
    writable = (fileId && login) ? { fileId, login } : null;
}

export function getWritableFileId() {
    if (!writable) return null;
    return writable.login === currentLogin() ? writable.fileId : null;
}

// 有確認過可寫的檔案，但登入狀態已經和當時不同
function loginChangedSinceConfirm() {
    return !!writable && writable.login !== currentLogin();
}

export const voyaSession = { currentLogin, capture, isSameLogin, isCurrent, bumpView, setWritable, getWritableFileId, loginChangedSinceConfirm };

// 設定目前可寫的檔案 ID，並綁上當下的登入狀態 (null 表示沒有可寫的檔案)。
// 原本是 window.currentLoadedFileId 的 setter。
export function setWritableFileId(fileId) {
    setWritable(fileId, fileId ? currentLogin() : '');
}

// 行程資料與全域狀態
export let itineraryData = null;
export let currentLoadedKey = null; // 開檔暫存的鍵：`${資料網址}|${登入權杖}`
export let loadSeq = 0;             // 開檔請求的序號，只採用最後一個
export let detachedActive = false;  // 畫面上是一份沒有對應檔案的行程 (例如 AI 產生但存檔失敗)

// UndoStack (復原歷史紀錄佇列) - 限制最多 20 步以控管記憶體
const MAX_UNDO_STEPS = 20;
const undoStackInternal = [];
const redoStackInternal = [];

// 目前打開的檔：可否改分享設定、有沒有分享 (只有可寫的檔才有)。shared：true / false / null (無法確認)
export let currentShareInfo = null; // { fileId, canShare, shared }

// 頁面載入由 Router 來控制是否執行 initItineraryView，不再預設載入範本
export const getItineraryData = () => itineraryData;

// 行程狀態的寫入函式：其他檔案只能讀上面的變數，要改就呼叫這些 (行為和直接指定相同)
export function setItineraryData(value) { itineraryData = value; }
export function setCurrentLoadedKey(value) { currentLoadedKey = value; }
export function setDetachedActive(value) { detachedActive = value; }
export function setCurrentShareInfo(value) { currentShareInfo = value; }
// 開檔請求的序號加一，回傳新的序號
export function bumpLoadSeq() {
    loadSeq++;
    return loadSeq;
}

// 復原紀錄 (資料部分；執行復原的 voyaUndoStack.undo 在 views/trip/editor.js)
// 最多 MAX_UNDO_STEPS 步以控管記憶體。
export const undoHistory = {
    // baseline：畫面上這份行程「修改前」的樣子。每次修改時，先把它放進復原紀錄，再換成修改後的樣子。
    // (呼叫 push 時 data 已經是修改後的內容，所以不能把 data 本身當成復原點)
    baseline: null,
    setBaseline(data) {
        this.baseline = data ? JSON.parse(JSON.stringify(data)) : null;
    },
    push(data) {
        if (!data) return;
        if (this.baseline) undoStackInternal.push(this.baseline);
        this.baseline = JSON.parse(JSON.stringify(data));
        if (undoStackInternal.length > MAX_UNDO_STEPS) {
            undoStackInternal.shift();
        }
        redoStackInternal.length = 0; // 新的修改讓重做紀錄失效
        this.updateButtonState();
    },
    // 取出上一步；沒有可復原的步驟回傳 null
    popPrevious() {
        if (undoStackInternal.length === 0) return null;
        const previousState = undoStackInternal.pop();
        // 目前畫面上的狀態 (baseline) 放進重做紀錄，再還原上一步
        if (this.baseline) {
            redoStackInternal.push(this.baseline);
            if (redoStackInternal.length > MAX_UNDO_STEPS) redoStackInternal.shift();
        }
        this.baseline = JSON.parse(JSON.stringify(previousState));
        return previousState;
    },
    // 取出重做紀錄最上面那一份；沒有可重做的就回傳 null
    popNext() {
        if (redoStackInternal.length === 0) return null;
        const nextState = redoStackInternal.pop();
        // 目前畫面上的狀態放回復原紀錄
        if (this.baseline) {
            undoStackInternal.push(this.baseline);
            if (undoStackInternal.length > MAX_UNDO_STEPS) undoStackInternal.shift();
        }
        this.baseline = JSON.parse(JSON.stringify(nextState));
        return nextState;
    },
    updateButtonState() {
        const btn = document.getElementById('btn-undo-toolbar');
        if (btn) {
            btn.disabled = (undoStackInternal.length === 0);
        }
        const redoBtn = document.getElementById('btn-redo-toolbar');
        if (redoBtn) {
            redoBtn.disabled = (redoStackInternal.length === 0);
        }
    },
    clear() {
        undoStackInternal.length = 0;
        redoStackInternal.length = 0;
        this.baseline = null;
        this.updateButtonState();
    }
};
