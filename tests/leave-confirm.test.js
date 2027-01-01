// 離開確認：別的分頁換了登入 (storage 事件)、離開行程頁、換到別的行程時，還有修改沒存好就先詢問；取消就保留。
import assert from 'assert';

function setGlobal(name, value) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
function stubEl() {
    const props = { classList: { add() {}, remove() {}, toggle() {}, contains: () => false } };
    return new Proxy(function () {}, {
        get: (_, p) => (p in props ? props[p] : (p === 'querySelector' ? () => null : (p === 'querySelectorAll' ? () => [] : () => stubEl()))),
        set(_, p, v) { props[p] = v; return true; },
        apply: () => stubEl()
    });
}
const winListeners = {};
// 和瀏覽器一樣：設定 hash 時自動補上 #
let hashValue = '#viewer';
const loc = { origin: 'http://localhost', pathname: '/index.html', search: '' };
Object.defineProperty(loc, 'hash', { get: () => hashValue, set: (v) => { hashValue = String(v).startsWith('#') ? String(v) : '#' + v; } });
setGlobal('window', globalThis);
setGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
setGlobal('document', {
    getElementById: () => stubEl(), querySelector: () => stubEl(), querySelectorAll: () => [], addEventListener() {},
    createElement: () => stubEl(), body: stubEl(), documentElement: { style: { setProperty() {} } }, title: ''
});
setGlobal('location', loc);
const replaced = [];
setGlobal('history', { pushState() {}, replaceState(_s, _t, url) { replaced.push(url); } });
setGlobal('addEventListener', (type, fn) => { (winListeners[type] = winListeners[type] || []).push(fn); });
setGlobal('setInterval', () => 0);
setGlobal('fetch', async () => { throw new Error('offline'); });
let asked = [];
let answer = false;
setGlobal('confirm', (msg) => { asked.push(msg); return answer; });

const { saver, confirmLeaveIfUnsaved, LEAVE_UNSAVED_MSG } = await import('../src/services/saver.js');
const { voyaDrive } = await import('../src/services/drive.js');
await import('../src/services/auth.js');
const { navigateTo } = await import('../src/router.js');
const { init } = await import('../src/views/trip/trip.js');

console.log('🔍 測試離開確認...\n');

let passed = 0;
let failed = 0;
async function test(name, fn) {
    try {
        saver.clear();
        asked = [];
        loc.hash = '#viewer';
        await fn();
        console.log(`✅ [PASS] ${name}`);
        passed++;
    } catch (e) {
        console.error(`❌ [FAIL] ${name}\n   ${e.message}\n`);
        failed++;
    }
}
const flush = () => new Promise(r => setTimeout(r, 0));
const MSG = '還有修改尚未儲存，確定要離開嗎？';
let resets = 0;
voyaDrive.resetDriveSession = () => { resets++; };
const storage = (key = 'voyagen_access_token', newValue = 'tok') => winListeners.storage.forEach(fn => fn({ key, newValue }));
let finish;
const hangSave = () => { voyaDrive.saveItineraryToDrive = () => new Promise(resolve => { finish = resolve; }); };

await test('confirmLeaveIfUnsaved：沒有未存的修改不詢問；有就詢問，確定才回傳 true', async () => {
    assert.strictEqual(LEAVE_UNSAVED_MSG, MSG);
    assert.strictEqual(confirmLeaveIfUnsaved(() => { throw new Error('不該詢問'); }), true);
    hangSave();
    saver.submit({ n: 1 }, 'F');
    const seen = [];
    assert.strictEqual(confirmLeaveIfUnsaved((m) => { seen.push(m); return false; }), false);
    assert.strictEqual(confirmLeaveIfUnsaved(() => true), true);
    assert.deepStrictEqual(seen, [MSG]);
    finish(); await flush();
});

await test('別的分頁換登入：沒有未存的修改，不詢問，照舊重設', async () => {
    resets = 0;
    storage();
    assert.deepStrictEqual(asked, []);
    assert.strictEqual(resets, 1);
});

await test('別的分頁換登入：有未存的修改，按取消不重設、未存內容仍在；按確定才重設', async () => {
    hangSave();
    saver.submit({ n: 1 }, 'F');
    resets = 0; answer = false;
    storage();
    assert.deepStrictEqual(asked, [MSG]);
    assert.strictEqual(resets, 0);
    assert.ok(saver.hasUnsaved(), '本分頁未存的內容還在');
    answer = true;
    storage(null, null);
    assert.strictEqual(resets, 1);
    finish(); await flush();
});

await test('離開行程頁 (站內導覽)：有未存的修改，取消就留在行程頁、網址換回；確定才離開', async () => {
    navigateTo('viewer'); // 記下目前在行程頁
    await flush();
    hangSave();
    saver.submit({ n: 1 }, 'F');
    answer = false;
    loc.hash = '#dashboard';
    navigateTo('dashboard');
    assert.deepStrictEqual(asked, [MSG]);
    assert.strictEqual(loc.hash, '#viewer');
    assert.ok(saver.hasUnsaved());
    answer = true;
    navigateTo('about');
    assert.strictEqual(asked.length, 2);
    assert.strictEqual(loc.hash, '#about');
    finish(); await flush();
});

await test('離開行程頁：沒有未存的修改不詢問', async () => {
    navigateTo('viewer');
    await flush();
    navigateTo('dashboard');
    assert.deepStrictEqual(asked, []);
    assert.strictEqual(loc.hash, '#dashboard');
});

await test('換到別的行程：有未存的修改，取消就不換、網址換回原行程的；確定才換 (清掉舊的)', async () => {
    const trip = JSON.stringify({ version: 1, meta: { title: 'A' }, days: [{ day_title: 'D1', timeline: [] }] });
    const okFetch = async () => ({ ok: true, status: 200, text: async () => trip });
    const oldFetch = globalThis.fetch;
    setGlobal('fetch', okFetch);
    try {
        const urlA = '?data=' + encodeURIComponent('https://example.com/a.json');
        loc.search = urlA;
        await init(); // 載入 A，trip.js 記下 A 的網址
        const keyA = (await import('../src/services/store.js')).currentLoadedKey;
        assert.ok(keyA, 'A 載入成功');
        hangSave();
        saver.submit({ n: 1 }, 'F');
        loc.search = '?data=' + encodeURIComponent('https://example.com/b.json');
        replaced.length = 0; answer = false;
        await init();
        assert.deepStrictEqual(asked, [MSG]);
        assert.deepStrictEqual(replaced, ['/index.html' + urlA + '#viewer'], '網址換回 A 的');
        assert.ok(saver.hasUnsaved(), '未存內容還在');
        assert.strictEqual((await import('../src/services/store.js')).currentLoadedKey, keyA, '沒有換行程');
        answer = true;
        await init();
        assert.strictEqual(asked.length, 2);
        assert.notStrictEqual((await import('../src/services/store.js')).currentLoadedKey, keyA, '確定後換成 B');
        finish(); await flush();
    } finally {
        setGlobal('fetch', oldFetch);
        loc.search = '';
    }
});
if (failed > 0) {
    console.error(`\n❌ ${failed} 個測試案例未通過。`);
    process.exit(1);
} else {
    console.log(`\n🎉 通過所有 ${passed} 個單元測試！`);
    process.exit(0);
}