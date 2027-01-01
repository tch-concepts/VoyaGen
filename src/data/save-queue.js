/**
 * 存檔排隊 (純邏輯，不碰畫面與網路；實際存檔的函式由外面傳進來)。
 * - 同時只跑一個存檔。
 * - 存檔進行中又有修改：排隊，只留最新一份 (中間的不存)。
 * - 只有最新一份存成功才算「已儲存」。
 * - 失敗時留下那一份，retry() 重存最新的；失敗後又有更新的修改，就直接存更新的 (它已包含先前的修改)。
 * - clear() 清空排隊與狀態 (換行程、登出、換帳號)；進行中的那次結果作廢。
 * 狀態：'idle' (沒有存檔紀錄)、'saving'、'saved'、'failed'。
 */
export function createSaveQueue(initial = {}) {
    // save(data, fileId)：實際存檔；getAccount()：目前帳號；getContext()：目前行程網址。可以晚點用 configure 設定
    const hooks = { save: async () => { throw new Error('存檔函式還沒設定'); }, getAccount: () => '', getContext: () => '', waitLimitMs: 20000, ...initial };
    let state = 'idle';
    let error = null;
    let label = '';
    let generation = 0;   // clear 一次加一；舊的存檔結果回來時不再採用
    let running = false;
    let pending = null;   // 排隊中最新的一份 { data, fileId, label, account, context }
    let failed = null;    // 失敗留下的一份
    let inflightSave = null; // 已送出還沒回來的存檔請求 (不論世代)；新的請求要等它結束才送，舊的慢請求就不會蓋掉新內容
    let current = null;   // 正在存的那一份
    const listeners = new Set();

    // 訂閱者丟錯不能打斷排隊 (否則 running 會卡住，之後都不存)
    const emit = () => listeners.forEach(fn => { try { fn({ state, error, label }); } catch (e) { console.error(e); } });
    const setState = (next, err = null) => { state = next; error = err; emit(); };

    // 存檔當下的內容複製一份：之後畫面上再改，排隊的這份不會跟著變
    const snapshot = (data) => JSON.parse(JSON.stringify(data));

    async function run() {
        running = true;
        const myGeneration = generation;
        while (pending && myGeneration === generation) {
            // Drive 請求取消不了：clear/detach 之後舊請求可能還在路上，等它結束再送下一個，最後落地的一定是最新內容
            if (inflightSave) {
                label = pending.label;
                if (state !== 'saving') setState('saving');
                // shortcut: 卡住不回來的請求最多等 waitLimitMs 毫秒就不等了 (那時舊請求若剛好又成功，會蓋掉新內容)，之後若 Drive 請求能取消再改成取消
                let timer;
                await Promise.race([inflightSave, new Promise(r => { timer = setTimeout(r, hooks.waitLimitMs); })]);
                clearTimeout(timer);
                if (inflightSave && myGeneration === generation && pending) inflightSave = null; // 等太久：放棄等它，直接送最新一份
                continue;
            }
            const job = pending;
            pending = null;
            current = job;
            label = job.label;
            setState('saving');
            try {
                const request = (async () => hooks.save(job.data, job.fileId))();
                const settled = request.then(() => {}, () => {}).then(() => { if (inflightSave === settled) inflightSave = null; });
                inflightSave = settled;
                await request;
            } catch (err) {
                if (myGeneration !== generation) break;
                current = null;
                if (pending) continue; // 已有更新的修改：直接存更新的
                failed = job;
                running = false;
                setState('failed', err);
                return;
            }
            if (myGeneration !== generation) break;
            current = null;
            if (!pending) {
                failed = null;
                running = false;
                setState('saved');
                return;
            }
        }
        if (myGeneration === generation) running = false;
    }

    return {
        /** 設定存檔函式、帳號與網址的取得方式 */
        configure(next) { Object.assign(hooks, next); },
        /** 送出最新一份。回傳 void；結果由狀態通知 */
        submit(data, fileId, jobLabel = '修改') {
            pending = { data: snapshot(data), fileId, label: jobLabel, account: hooks.getAccount(), context: hooks.getContext() };
            failed = null;
            if (running) { label = jobLabel; setState('saving'); return; }
            run();
        },
        /** 失敗後重存最新的那一份 */
        retry() {
            if (state !== 'failed' || !failed || running) return false;
            pending = failed;
            failed = null;
            run();
            return true;
        },
        /** 清空排隊與狀態；進行中的結果作廢 */
        clear() {
            generation++;
            pending = null;
            failed = null;
            current = null;
            running = false;
            label = '';
            setState('idle');
        },
        /** 清空，並把還沒存好的最新一份交出去 (登出再登入時用)；沒有就回傳 null */
        detach() {
            const job = pending || current || failed || null;
            this.clear();
            return job;
        },
        /** 還有修改沒存好 (排隊中、儲存中或失敗) */
        hasUnsaved() { return state === 'saving' || state === 'failed' || !!pending; },
        getState() { return { state, error, label }; },
        subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
    };
}
