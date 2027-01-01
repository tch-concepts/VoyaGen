// 建檔前確認資料夾不是公開的設定，不能默默失敗。這支測試把「確認」的各種回應都試一遍，並顯示訊息。
// 先設好假的 window / document / localStorage / fetch，再動態 import src/drive.js (真的模組，連同 auth.js、session.js、sanitize.js)；
// 登入狀態 (voyaAuth) 的方法每個測試換成假的。drive.js 加查詢字串重新載入，讓每個測試有乾淨的模組狀態。
// 執行：node tests/folder-check.test.js
import assert from 'assert';

// 模組執行時會用到 console 記錄；這支測試只留自己的輸出
const out = console.log.bind(console);
const outErr = console.error.bind(console);
console.log = console.warn = console.error = console.info = () => {};

const UNKNOWN = '無法確認資料夾的共用設定，請稍後再試。';
const PUBLIC = '行程資料夾目前為公開，無法建立行程。請至 Google Drive 將 VoyaGen_Itineraries 改為「限制」。';
const LOGIN_CHANGED = '登入狀態已變更，請重新載入頁面。';
const EXPIRED = '登入已過期，請重新登入。';
const trip = { version: 1, meta: { title: 'T', start_date: '2027-03-20' }, days: [{ day_title: 'D1', timeline: [] }] };

function makeRes(status, bodyFn) {
    return { ok: status >= 200 && status < 300, status, json: async () => bodyFn() };
}

// 假的瀏覽器環境：只做一次。localStorage 指向目前這個測試的 store
function setGlobal(name, value) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
let store = {};
setGlobal('window', globalThis);
setGlobal('localStorage', { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } });
setGlobal('document', { getElementById: () => null, querySelectorAll: () => [], addEventListener() {}, createElement: () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} }, appendChild() {}, remove() {} }) });
setGlobal('location', { origin: 'http://localhost', pathname: '/index.html' });
setGlobal('addEventListener', () => {});
setGlobal('setInterval', () => 0); // auth.js 載入時會設定逾時檢查，測試不要被它擋住結束
setGlobal('confirm', () => true);
setGlobal('alert', () => {});

const { voyaAuth } = await import('../src/services/auth.js');
const { voyaSession } = await import('../src/services/store.js');

let loadCount = 0;
// perm: 第一次 (建檔前確認) 讀資料夾權限時的回應；第二次起 (背景清理) 一律回空清單
async function load({ perm, onPermRead }) {
    const calls = { uploads: 0, permReads: 0, deletes: 0 };
    store = { voyagen_access_token: 'tokA', voyagen_token_expiry: String(Date.now() + 3600e3) };
    let token = 'tokA';
    let expired = false;
    Object.assign(voyaAuth, {
        getAccessToken: () => token,
        isLoggedIn: () => !!token,
        loginMsg: (fallback) => (expired ? EXPIRED : fallback),
        toastLoginNeeded() {},
        isLoginExpired: () => expired,
    });
    voyaSession.setWritable(null);
    const fakeFetch = async (url, opt = {}) => {
        url = String(url);
        const method = (opt.method || 'GET').toUpperCase();
        if (url.includes('/drive/v3/files?q=')) return makeRes(200, () => ({ files: [{ id: 'FOLDER1', createdTime: '2026-01-01T00:00:00Z' }] }));
        if (url.includes('/FOLDER1/permissions?')) {
            calls.permReads++;
            if (calls.permReads === 1) return makeRes(200, () => ({ permissions: [] })); // 先清理
            if (onPermRead) onPermRead({ setToken: t => { token = t; }, expire: () => { token = null; expired = true; } });
            return perm();
        }
        if (url.includes('/FOLDER1/permissions/') && method === 'DELETE') { calls.deletes++; return makeRes(204, () => ({})); }
        if (url.includes('/upload/drive/v3/files')) { calls.uploads++; return makeRes(200, () => ({ id: 'NEWFILE1', name: 'T.yaml' })); }
        return makeRes(404, () => ({}));
    };
    setGlobal('fetch', fakeFetch);
    const drive = await import('../src/services/drive.js?x=' + (++loadCount));
    const ctx = {
        voyaDrive: drive.voyaDrive,
        removeFolderPublicPermission: drive.removeFolderPublicPermission,
        get fetch() { return globalThis.fetch; },
        set fetch(fn) { setGlobal('fetch', fn); },
    };
    return { ctx, calls };
}

async function save(opts) {
    const { ctx, calls } = await load(opts);
    let message = null;
    try {
        await ctx.voyaDrive.saveItineraryToDrive('T', trip);
    } catch (e) {
        message = e.message;
    }
    return { message, uploads: calls.uploads, calls };
}

let passed = 0, failed = 0;
async function test(name, fn) {
    try { await fn(); out(`✅ [PASS] ${name}`); passed++; }
    catch (e) { outErr(`❌ [FAIL] ${name}\n   ${e.message}`); failed++; }
}

const cases = [
    ['200 但讀取本文失敗 (斷線)', () => makeRes(200, () => { throw new TypeError('network error'); }), UNKNOWN, 0],
    ['200 但本文不是 JSON', () => makeRes(200, () => { throw new SyntaxError('Unexpected token < in JSON'); }), UNKNOWN, 0],
    ['200 但本文是 null', () => makeRes(200, () => null), UNKNOWN, 0],
    ['200 但缺少權限清單', () => makeRes(200, () => ({ kind: 'drive#permissionList' })), UNKNOWN, 0],
    ['200 但權限清單不是陣列', () => makeRes(200, () => ({ permissions: 'x' })), UNKNOWN, 0],
    ['500', () => makeRes(500, () => ({})), UNKNOWN, 0],
    ['發不出請求', () => { throw new TypeError('Failed to fetch'); }, UNKNOWN, 0],
    ['200 但清單是 [null]', () => makeRes(200, () => ({ permissions: [null] })), UNKNOWN, 0],
    ['200 但清單裡有 null 和正常的人', () => makeRes(200, () => ({ permissions: [null, { id: 'u', type: 'user', role: 'owner' }] })), UNKNOWN, 0],
    ['200 但清單裡有沒有 type 的物件', () => makeRes(200, () => ({ permissions: [{ id: 'x', role: 'reader' }] })), UNKNOWN, 0],
    ['200 但清單裡有字串', () => makeRes(200, () => ({ permissions: ['anyone'] })), UNKNOWN, 0],
    ['200 但清單裡有陣列', () => makeRes(200, () => ({ permissions: [[]] })), UNKNOWN, 0],
    ['200 但 type 是空字串', () => makeRes(200, () => ({ permissions: [{ id: 'x', type: '' }] })), UNKNOWN, 0],
    ['200 但 type 只有空白', () => makeRes(200, () => ({ permissions: [{ id: 'x', type: '  ' }] })), UNKNOWN, 0],
    ['200 但 type 前後有空白', () => makeRes(200, () => ({ permissions: [{ id: 'x', type: ' user ' }] })), UNKNOWN, 0],
    ['200 但 type 是陌生文字', () => makeRes(200, () => ({ permissions: [{ id: 'x', type: 'unrecognized' }] })), UNKNOWN, 0],
    ['200 但 type 是大寫', () => makeRes(200, () => ({ permissions: [{ id: 'x', type: 'USER' }] })), UNKNOWN, 0],
    ['200 但正常的人之外有一筆陌生 type', () => makeRes(200, () => ({ permissions: [{ id: 'u', type: 'user', role: 'owner' }, { id: 'x', type: 'unrecognized' }] })), UNKNOWN, 0],
    ['只有 type: user 也能建立', () => makeRes(200, () => ({ permissions: [{ type: 'user' }] })), null, 1],
    ['選填欄位不影響 (emailAddress、domain、permissionDetails)', () => makeRes(200, () => ({ permissions: [{ id: 'u', type: 'user', role: 'owner', emailAddress: 'a@x' }, { id: 'd', type: 'domain', role: 'reader', domain: 'x.com', permissionDetails: [] }] })), null, 1],
    ['指定的人、群組、網域 (不公開)', () => makeRes(200, () => ({ permissions: [{ id: 'u', type: 'user', role: 'owner' }, { id: 'g', type: 'group', role: 'reader' }, { id: 'd', type: 'domain', role: 'reader' }] })), null, 1],
    ['空清單 (不公開)', () => makeRes(200, () => ({ permissions: [] })), null, 1],
    ['確認仍公開', () => makeRes(200, () => ({ permissions: [{ id: 'anyoneWithLink', type: 'anyone', role: 'reader', allowFileDiscovery: false }] })), PUBLIC, 0],
    ['確認不公開', () => makeRes(200, () => ({ permissions: [{ id: 'owner', type: 'user', role: 'owner' }] })), null, 1],
];
for (const [name, perm, msg, uploads] of cases) {
    await test(`建檔前確認：${name} -> ${msg === null ? '照常建立' : '不建立：' + msg}`, async () => {
        const r = await save({ perm });
        assert.strictEqual(r.message, msg);
        assert.strictEqual(r.uploads, uploads);
    });
}

// 登入狀態換了或過期：原本的訊息不被蓋掉
await test('讀本文失敗前換了帳號 -> 登入狀態已變更，不建立', async () => {
    let hooks;
    const r = await save({
        onPermRead: h => { hooks = h; },
        perm: () => makeRes(200, () => { hooks.setToken('tokB'); throw new TypeError('network error'); }),
    });
    assert.strictEqual(r.message, LOGIN_CHANGED);
    assert.strictEqual(r.uploads, 0);
});
await test('讀本文失敗前登入過期 -> 登入已過期，不建立', async () => {
    let hooks;
    const r = await save({
        onPermRead: h => { hooks = h; },
        perm: () => makeRes(200, () => { hooks.expire(); throw new SyntaxError('bad json'); }),
    });
    assert.strictEqual(r.message, EXPIRED);
    assert.strictEqual(r.uploads, 0);
});
await test('讀本文成功後換了帳號 -> 登入狀態已變更，不建立', async () => {
    let hooks;
    const r = await save({
        onPermRead: h => { hooks = h; },
        perm: () => makeRes(200, () => { hooks.setToken('tokB'); return { permissions: [] }; }),
    });
    assert.strictEqual(r.message, LOGIN_CHANGED);
    assert.strictEqual(r.uploads, 0);
});

// 背景清理那一段：缺少權限清單時不能當成清理完成
// 記下每一次 DELETE 的目標 (cleanup.deleted)，讀權限的請求回 bodyFn，刪除回 204
async function cleanup(bodyFn, status = 200) {
    const { ctx } = await load({ perm: () => makeRes(200, () => ({ permissions: [] })) });
    cleanup.deleted = [];
    ctx.fetch = async (url, opt = {}) => {
        if ((opt.method || 'GET').toUpperCase() === 'DELETE') { cleanup.deleted.push(String(url).split('/permissions/')[1]); return makeRes(204, () => ({})); }
        return makeRes(status, bodyFn);
    };
    return ctx.removeFolderPublicPermission('FOLDER1', 'tokA');
}
await test('清理：200 但缺少權限清單 -> 不算清理完成', async () => { assert.strictEqual(await cleanup(() => ({})), false); });
await test('清理：200 但本文不是 JSON -> 不算清理完成', async () => { assert.strictEqual(await cleanup(() => { throw new SyntaxError('x'); }), false); });
await test('清理：清單裡有 null -> 不算清理完成，下次重試', async () => { assert.strictEqual(await cleanup(() => ({ permissions: [null, { type: 'user' }] })), false); });
await test('清理：清單是 [null] -> 不算清理完成', async () => { assert.strictEqual(await cleanup(() => ({ permissions: [null] })), false); });
await test('清理：清單裡有沒有 type 的物件 -> 不算清理完成', async () => { assert.strictEqual(await cleanup(() => ({ permissions: [{ id: 'x', role: 'reader' }] })), false); });
await test('清理：要移除的連結權限沒有 ID -> 不算清理完成', async () => { assert.strictEqual(await cleanup(() => ({ permissions: [{ type: 'anyone', role: 'reader', allowFileDiscovery: false }] })), false); });
await test('清理：指定的人、群組、網域、可搜尋的公開 -> 都不刪，算清理完成', async () => {
    assert.strictEqual(await cleanup(() => ({ permissions: [
        { id: 'u', type: 'user', role: 'owner' }, { id: 'g', type: 'group', role: 'reader' },
        { id: 'd', type: 'domain', role: 'reader' }, { id: 'a', type: 'anyone', role: 'reader', allowFileDiscovery: true },
    ] })), true);
    assert.deepStrictEqual(cleanup.deleted, []);
});
await test('清理：只刪不可搜尋的 anyone 連結那一筆，其他不刪', async () => {
    assert.strictEqual(await cleanup(() => ({ permissions: [
        { id: 'u', type: 'user', role: 'owner' }, { id: 'link1', type: 'anyone', role: 'reader', allowFileDiscovery: false },
        { id: 'd', type: 'domain', role: 'reader' },
    ] })), true);
    assert.deepStrictEqual(cleanup.deleted, ['link1']);
});
for (const [label, type] of [['只有空白', '  '], ['前後有空白', ' anyone '], ['陌生文字', 'unrecognized'], ['大寫', 'ANYONE'], ['數字', 1]]) {
    await test(`清理：type ${label} -> 不算清理完成，什麼都不刪`, async () => {
        assert.strictEqual(await cleanup(() => ({ permissions: [{ id: 'x', type, role: 'reader', allowFileDiscovery: false }] })), false);
        assert.deepStrictEqual(cleanup.deleted, []);
    });
}

// 清理遇到看不懂的清單：下次取用資料夾時會再清理一次 (沒有被記成已清理)
await test('清理沒完成時，下一次建檔會再清理一次', async () => {
    let reads = 0;
    const { ctx, calls } = await load({ perm: () => makeRes(200, () => ({ permissions: [] })) });
    const base = ctx.fetch;
    ctx.fetch = async (url, opt) => {
        if (String(url).includes('/FOLDER1/permissions?')) {
            reads++;
            if (reads === 1) return makeRes(200, () => ({ permissions: [null] }));    // 第一次清理：看不懂
            return makeRes(200, () => ({ permissions: [] }));
        }
        return base(url, opt);
    };
    let m1 = null, m2 = null;
    try { await ctx.voyaDrive.saveItineraryToDrive('T', trip); } catch (e) { m1 = e.message; }
    try { await ctx.voyaDrive.saveItineraryToDrive('T', trip); } catch (e) { m2 = e.message; }
    // 第 1 次：清理 (看不懂) + 建檔前確認 (空清單) -> 建立；第 2 次：再清理一次 + 確認 -> 建立
    assert.strictEqual(m1, null); assert.strictEqual(m2, null);
    assert.strictEqual(reads, 4, `讀權限 ${reads} 次`);
    assert.strictEqual(calls.uploads, 2);
});
await test('清理：沒有公開連結 -> 清理完成', async () => { assert.strictEqual(await cleanup(() => ({ permissions: [] })), true); });

out(failed === 0 ? `\n🎉 通過所有 ${passed} 個單元測試！` : `\n${failed} 個失敗`);
if (failed) process.exit(1);
