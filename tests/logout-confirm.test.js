// 登出確認：只有還有修改沒存好時才用 confirm 詢問；取消就不登出。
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
setGlobal('window', globalThis);
setGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
setGlobal('document', {
    getElementById: () => stubEl(), querySelector: () => stubEl(), querySelectorAll: () => [], addEventListener() {},
    createElement: () => stubEl(), body: stubEl(), documentElement: { style: { setProperty() {} } }, title: ''
});
setGlobal('location', { origin: 'http://localhost', pathname: '/index.html', search: '', hash: '' });
setGlobal('addEventListener', () => {});
setGlobal('setInterval', () => 0);

const { handleLogoutClick } = await import('../src/ui/account-menu.js');
const { voyaAuth } = await import('../src/services/auth.js');
const { voyaDrive } = await import('../src/services/drive.js');
const { saver } = await import('../src/services/saver.js');

console.log('🔍 測試登出確認...\n');

let passed = 0;
let failed = 0;
async function test(name, fn) {
    try {
        saver.clear();
        await fn();
        console.log(`✅ [PASS] ${name}`);
        passed++;
    } catch (e) {
        console.error(`❌ [FAIL] ${name}\n   ${e.message}\n`);
        failed++;
    }
}
let loggedOut = 0;
voyaAuth.logout = () => { loggedOut++; };
const flush = () => new Promise(r => setTimeout(r, 0));
const MSG = '還有修改尚未儲存，確定要登出嗎？';

await test('沒有未存的修改：不詢問，直接登出', () => {
    loggedOut = 0;
    let asked = 0;
    assert.strictEqual(handleLogoutClick(() => { asked++; return true; }), true);
    assert.strictEqual(asked, 0);
    assert.strictEqual(loggedOut, 1);
});

await test('儲存中：詢問；按取消不登出，按確定登出', async () => {
    let finish;
    voyaDrive.saveItineraryToDrive = () => new Promise(resolve => { finish = resolve; });
    saver.submit({ n: 1 }, 'F');
    loggedOut = 0;
    const seen = [];
    assert.strictEqual(handleLogoutClick((m) => { seen.push(m); return false; }), false);
    assert.strictEqual(loggedOut, 0);
    assert.deepStrictEqual(seen, [MSG]);
    assert.strictEqual(handleLogoutClick(() => true), true);
    assert.strictEqual(loggedOut, 1);
    finish(); // 送出的請求結束後，下一個測試才不用等它
    await flush();
});

await test('存檔失敗：也詢問', async () => {
    voyaDrive.saveItineraryToDrive = async () => { throw new Error('x'); };
    saver.submit({ n: 1 }, 'F');
    await flush();
    assert.strictEqual(saver.getState().state, 'failed');
    loggedOut = 0;
    assert.strictEqual(handleLogoutClick(() => false), false);
    assert.strictEqual(loggedOut, 0);
});

await test('已存好：不詢問', async () => {
    voyaDrive.saveItineraryToDrive = async () => ({});
    saver.submit({ n: 1 }, 'F');
    await flush();
    assert.strictEqual(saver.getState().state, 'saved');
    loggedOut = 0;
    let asked = 0;
    handleLogoutClick(() => { asked++; return false; });
    assert.strictEqual(asked, 0);
    assert.strictEqual(loggedOut, 1);
});

if (failed > 0) {
    console.error(`\n❌ ${failed} 個測試案例未通過。`);
    process.exit(1);
} else {
    console.log(`\n🎉 通過所有 ${passed} 個單元測試！`);
    process.exit(0);
}