/**
 * VoyaGen 登入狀態與畫面狀態的共用核對機制
 *
 * 規則：每個會等待的動作 (開檔、找資料夾、AI 產生、AI 聊天、存檔) 開始時呼叫 capture() 記下
 * 「登入狀態」和「畫面序號」；結果回來時用 isCurrent() / isSameLogin() 核對，不一樣就整個丟掉。
 *
 * 可寫的檔案 ID 綁在「確認可以編輯時的登入狀態」上：window.currentLoadedFileId 讀取時，
 * 若登入狀態已經換了 (例如另一個分頁換了帳號)，就回傳 null，所有寫入入口因此一起擋住。
 */
(function () {
    let viewSeq = 0;          // 畫面上的行程或檔案每換一次就加一
    let writable = null;      // { fileId, login }：Drive 確認可以編輯時的檔案與登入狀態

    // 目前的登入狀態：用存取權杖代表 (登出、到期、換帳號都會讓它改變)
    function currentLogin() {
        try {
            return (window.voyaAuth && typeof voyaAuth.getAccessToken === 'function' && voyaAuth.getAccessToken()) || '';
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

    function getWritableFileId() {
        if (!writable) return null;
        return writable.login === currentLogin() ? writable.fileId : null;
    }

    // 有確認過可寫的檔案，但登入狀態已經和當時不同
    function loginChangedSinceConfirm() {
        return !!writable && writable.login !== currentLogin();
    }

    window.voyaSession = { currentLogin, capture, isSameLogin, isCurrent, bumpView, setWritable, getWritableFileId, loginChangedSinceConfirm };

    // window.currentLoadedFileId 保留原本的名字給其他程式讀；設定時綁上當下的登入狀態
    Object.defineProperty(window, 'currentLoadedFileId', {
        configurable: true,
        get() { return getWritableFileId(); },
        set(fileId) { setWritable(fileId, fileId ? currentLogin() : ''); }
    });
})();
