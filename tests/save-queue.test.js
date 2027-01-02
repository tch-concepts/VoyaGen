// 存檔排隊 (data/save-queue.js)、存檔狀態顯示與關分頁詢問 (views/trip/save-status.js)。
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
// 存檔狀態按鈕：記下顯示的文字、隱藏與否、能不能點
const statusClasses = new Set(['hidden']);
const statusEl = {
    textContent: '', innerHTML: '', setAttribute() {}, disabled: true,
    classList: {
        toggle: (c, f) => { if (f === undefined ? !statusClasses.has(c) : f) statusClasses.add(c); else statusClasses.delete(c); },
        contains: c => statusClasses.has(c), add: c => statusClasses.add(c), remove: c => statusClasses.delete(c)
    }
};
const listeners = {};
setGlobal('window', globalThis);
setGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
setGlobal('document', {
    getElementById: id => (id === 'save-status' ? statusEl : stubEl()), querySelector: () => stubEl(), querySelectorAll: () => [],
    addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); },
    createElement: () => stubEl(), body: stubEl(), documentElement: { style: { setProperty() {} } }, title: ''
});
setGlobal('location', { origin: 'http://localhost', pathname: '/index.html', search: '?data=FILE-A', hash: '' });
setGlobal('addEventListener', () => {});
setGlobal('setInterval', () => 0);

const { createSaveQueue } = await import('../src/data/save-queue.js');
const flush = () => new Promise(r => setTimeout(r, 0));

console.log('🔍 測試存檔排隊與狀態...\n');

let passed = 0;
let failed = 0;
async function test(name, fn) {
    try {
        await fn();
        console.log(`✅ [PASS] ${name}`);
        passed++;
    } catch (e) {
        console.error(`❌ [FAIL] ${name}\n   ${e.message}\n`);
        failed++;
    }
}

// 可控制的假存檔：每次呼叫記下內容，由測試決定何時成功或失敗
function makeQueue(opts = {}) {
    const calls = [];
    const pendingCalls = [];
    const save = (data, fileId) => new Promise((resolve, reject) => {
        const call = { data, fileId, resolve, reject };
        calls.push(call);
        pendingCalls.push(call);
    });
    const states = [];
    const queue = createSaveQueue({ save, ...opts });
    queue.subscribe(s => states.push(s.state));
    return { queue, calls, pendingCalls, states };
}

await test('快速連改：第一份在存，後面排隊，只存最新一份 (中間的不存)', async () => {
    const { queue, calls } = makeQueue();
    queue.submit({ n: 1 }, 'F');
    queue.submit({ n: 2 }, 'F');
    queue.submit({ n: 3 }, 'F');
    queue.submit({ n: 4 }, 'F');
    assert.strictEqual(calls.length, 1, '同時只跑一個');
    assert.deepStrictEqual(calls[0].data, { n: 1 });
    calls[0].resolve();
    await flush();
    assert.strictEqual(calls.length, 2);
    assert.deepStrictEqual(calls[1].data, { n: 4 }, '只存最新那一份');
    assert.strictEqual(queue.getState().state, 'saving');
    calls[1].resolve();
    await flush();
    assert.strictEqual(queue.getState().state, 'saved');
    assert.strictEqual(calls.length, 2);
    assert.ok(!queue.hasUnsaved());
});

await test('排隊的是送出當下的內容：之後再改原物件，不影響已排隊的', async () => {
    const { queue, calls } = makeQueue();
    const data = { n: 1 };
    queue.submit(data, 'F');
    data.n = 2;
    queue.submit(data, 'F');
    data.n = 99;
    calls[0].resolve();
    await flush();
    assert.deepStrictEqual(calls[1].data, { n: 2 });
});

await test('只有最新一份存成功才顯示已儲存 (較早那份成功時還在儲存中)', async () => {
    const { queue, calls, states } = makeQueue();
    queue.submit({ n: 1 }, 'F');
    queue.submit({ n: 2 }, 'F');
    calls[0].resolve();
    await flush();
    assert.ok(!states.includes('saved'));
    assert.strictEqual(queue.getState().state, 'saving');
    calls[1].resolve();
    await flush();
    assert.deepStrictEqual(states.filter((s, i) => s !== states[i - 1]), ['saving', 'saved']);
});

await test('失敗：狀態 failed 並留下那一份，retry 重存最新一份，成功後已儲存', async () => {
    const { queue, calls } = makeQueue();
    queue.submit({ n: 1 }, 'F', '修改');
    calls[0].reject(new Error('boom'));
    await flush();
    assert.strictEqual(queue.getState().state, 'failed');
    assert.strictEqual(queue.getState().error.message, 'boom');
    assert.ok(queue.hasUnsaved());
    assert.ok(queue.retry());
    assert.strictEqual(calls.length, 2);
    assert.deepStrictEqual(calls[1].data, { n: 1 });
    calls[1].resolve();
    await flush();
    assert.strictEqual(queue.getState().state, 'saved');
    assert.ok(!queue.hasUnsaved());
    assert.strictEqual(queue.retry(), false, '沒有失敗時 retry 不做事');
});

await test('儲存中失敗、但已排了更新的修改：直接存更新的，成功就是已儲存', async () => {
    const { queue, calls } = makeQueue();
    queue.submit({ n: 1 }, 'F');
    queue.submit({ n: 2 }, 'F');
    calls[0].reject(new Error('x'));
    await flush();
    assert.strictEqual(calls.length, 2);
    assert.deepStrictEqual(calls[1].data, { n: 2 });
    calls[1].resolve();
    await flush();
    assert.strictEqual(queue.getState().state, 'saved');
});

await test('失敗後又有新的修改：改存新的，失敗狀態消失', async () => {
    const { queue, calls } = makeQueue();
    queue.submit({ n: 1 }, 'F');
    calls[0].reject(new Error('x'));
    await flush();
    queue.submit({ n: 2 }, 'F');
    assert.strictEqual(queue.getState().state, 'saving');
    assert.deepStrictEqual(calls[1].data, { n: 2 });
    assert.strictEqual(queue.retry(), false);
});

await test('換行程 (clear)：排隊與狀態清空，進行中的結果作廢，之後不補寫', async () => {
    const { queue, calls } = makeQueue();
    queue.submit({ n: 1 }, 'A');
    queue.submit({ n: 2 }, 'A');
    queue.clear();
    assert.strictEqual(queue.getState().state, 'idle');
    assert.ok(!queue.hasUnsaved());
    calls[0].resolve();
    await flush();
    assert.strictEqual(calls.length, 1, '排隊中的那份沒有被存');
    assert.strictEqual(queue.getState().state, 'idle', '舊結果不改狀態');
    queue.submit({ n: 3 }, 'B');
    assert.strictEqual(calls.length, 2, 'clear 之後可以再存');
    assert.strictEqual(calls[1].fileId, 'B');
});

await test('clear 之後舊的失敗不會變成失敗狀態', async () => {
    const { queue, calls } = makeQueue();
    queue.submit({ n: 1 }, 'A');
    queue.clear();
    calls[0].reject(new Error('late'));
    await flush();
    assert.strictEqual(queue.getState().state, 'idle');
});

await test('detach：交出還沒存好的最新一份 (儲存中、排隊中、失敗)，並清空；沒有就是 null', async () => {
    const a = makeQueue({ getAccount: () => 'me@x.com', getContext: () => 'FILE-A' });
    assert.strictEqual(a.queue.detach(), null);
    a.queue.submit({ n: 1 }, 'F');
    a.queue.submit({ n: 2 }, 'F');
    const job = a.queue.detach();
    assert.deepStrictEqual(job.data, { n: 2 });
    assert.strictEqual(job.account, 'me@x.com');
    assert.strictEqual(job.context, 'FILE-A');
    assert.strictEqual(job.fileId, 'F');
    assert.strictEqual(a.queue.getState().state, 'idle');
    const b = makeQueue();
    b.queue.submit({ n: 5 }, 'F');
    assert.deepStrictEqual(b.queue.detach().data, { n: 5 }, '儲存中也交出');
    const c = makeQueue();
    c.queue.submit({ n: 6 }, 'F');
    c.calls[0].reject(new Error('x'));
    await flush();
    assert.deepStrictEqual(c.queue.detach().data, { n: 6 }, '失敗的也交出');
    const d = makeQueue();
    d.queue.submit({ n: 7 }, 'F');
    d.calls[0].resolve();
    await flush();
    assert.strictEqual(d.queue.detach(), null, '已存好的不交');
});

await test('舊請求一直卡住：等到 waitLimitMs 就不等了，直接存最新一份', async () => {
    const { queue, calls } = makeQueue({ waitLimitMs: 20 });
    queue.submit({ n: 1 }, 'F');
    queue.clear();
    queue.submit({ n: 2 }, 'F');
    await new Promise(r => setTimeout(r, 60));
    assert.strictEqual(calls.length, 2);
    assert.deepStrictEqual(calls[1].data, { n: 2 });
    calls[1].resolve();
    await flush();
    assert.strictEqual(queue.getState().state, 'saved');
    calls[0].resolve(); // 舊請求很晚才回來
    await flush();
    assert.strictEqual(queue.getState().state, 'saved');
});
// ---------- 畫面：存檔狀態與 beforeunload ----------
const { saver } = await import('../src/services/saver.js');
const { voyaDrive } = await import('../src/services/drive.js');
const { voyaAuth } = await import('../src/services/auth.js');
const status = await import('../src/views/trip/save-status.js');
const toasts = [];

await test('真的存檔入口：用目前的帳號與網址記下，呼叫 saveItineraryToDrive (資料, 檔案 ID)', async () => {
    const calls = [];
    voyaDrive.saveItineraryToDrive = async (data, id) => { calls.push([data, id]); return {}; };
    voyaAuth.getUserProfile = () => ({ email: 'me@x.com' });
    saver.clear();
    saver.submit({ n: 1 }, 'FILE-A', '復原');
    await flush();
    assert.deepStrictEqual(calls, [[{ n: 1 }, 'FILE-A']]);
    assert.strictEqual(saver.getState().state, 'saved');
    saver.submit({ n: 2 }, 'FILE-A');
    const job = saver.detach();
    assert.strictEqual(job.account, 'me@x.com');
    assert.strictEqual(job.context, 'FILE-A');
    saver.clear();
    await flush(); // 讓剛送出的請求結束，不影響下一個測試
});

await test('beforeunload：有未存的修改 (儲存中、失敗) 才攔，存好或沒有就不攔', async () => {
    let release;
    voyaDrive.saveItineraryToDrive = () => new Promise((resolve, reject) => { release = { resolve, reject }; });
    const fire = () => { let prevented = false; const e = { preventDefault() { prevented = true; }, returnValue: undefined }; status.handleBeforeUnload(e); return { prevented, rv: e.returnValue }; };
    saver.clear();
    assert.strictEqual(fire().prevented, false, '沒有修改');
    saver.submit({ n: 1 }, 'F');
    assert.strictEqual(fire().prevented, true, '儲存中');
    release.resolve();
    await flush();
    assert.strictEqual(fire().prevented, false, '已儲存');
    saver.submit({ n: 2 }, 'F');
    release.reject(new Error('x'));
    await flush();
    assert.strictEqual(saver.getState().state, 'failed');
    assert.strictEqual(fire().prevented, true, '失敗也要攔');
    saver.clear();
    assert.strictEqual(fire().prevented, false, '清空後不攔');
});

await test('存檔狀態文字：編輯模式才顯示；儲存中、已儲存、未儲存，按一下重試 (只有失敗可以點)', async () => {
    let release;
    voyaDrive.saveItineraryToDrive = () => new Promise((resolve, reject) => { release = { resolve, reject }; });
    saver.clear();
    status.setSaveStatusVisible(false);
    saver.submit({ n: 1 }, 'F');
    assert.ok(statusEl.classList.contains('hidden'), '非編輯模式不顯示');
    status.setSaveStatusVisible(true);
    assert.ok(!statusEl.classList.contains('hidden'));
    assert.strictEqual(statusEl.innerHTML.includes('>儲存中</span>'), true);
    assert.strictEqual(statusEl.disabled, true);
    release.resolve();
    await flush();
    assert.strictEqual(statusEl.innerHTML.includes('>已儲存</span>'), true);
    saver.submit({ n: 2 }, 'F');
    release.reject(new Error('x'));
    await flush();
    assert.strictEqual(statusEl.innerHTML.includes('>未儲存，按一下重試</span>'), true);
    assert.strictEqual(statusEl.disabled, false);
    // 點了重試
    for (const fn of listeners.click || []) fn({ target: { nodeType: 1, closest: () => ({ getAttribute: () => 'retry-save', parentElement: null }), getAttribute: () => 'retry-save' }, stopPropagation() {} });
    assert.strictEqual(saver.getState().state, 'saving');
    release.resolve();
    await flush();
    assert.strictEqual(statusEl.innerHTML.includes('>已儲存</span>'), true);
    saver.clear();
    assert.ok(statusEl.classList.contains('hidden'), '清空後隱藏');
});

await test('clear 之後舊請求還沒回來：新內容要等舊請求結束才送，舊請求的結果不影響新狀態', async () => {
    const { queue, calls, states } = makeQueue();
    queue.submit({ n: 1 }, 'F');
    queue.clear();
    queue.submit({ n: 2 }, 'F');
    await flush();
    assert.strictEqual(calls.length, 1, '舊請求還在路上，新的先不送');
    assert.strictEqual(queue.getState().state, 'saving');
    calls[0].resolve();
    await flush();
    assert.strictEqual(calls.length, 2);
    assert.deepStrictEqual(calls[1].data, { n: 2 });
    assert.strictEqual(queue.getState().state, 'saving', '舊請求成功不算新內容已儲存');
    calls[1].resolve();
    await flush();
    assert.strictEqual(queue.getState().state, 'saved');
    assert.ok(!queue.hasUnsaved());
});

await test('clear 之後舊請求慢慢失敗：不變成失敗，新內容仍照常存', async () => {
    const { queue, calls } = makeQueue();
    queue.submit({ n: 1 }, 'F');
    queue.clear();
    queue.submit({ n: 2 }, 'F');
    calls[0].reject(new Error('late'));
    await flush();
    assert.strictEqual(queue.getState().state, 'saving');
    assert.deepStrictEqual(calls[1].data, { n: 2 });
    calls[1].resolve();
    await flush();
    assert.strictEqual(queue.getState().state, 'saved');
});

await test('detach 之後舊請求還在路上，再送新內容：同樣等舊請求結束；其間再改只存最新一份', async () => {
    const { queue, calls } = makeQueue();
    queue.submit({ n: 1 }, 'F');
    const job = queue.detach();
    assert.deepStrictEqual(job.data, { n: 1 });
    queue.submit(job.data, 'F');
    queue.submit({ n: 3 }, 'F');
    await flush();
    assert.strictEqual(calls.length, 1);
    calls[0].resolve();
    await flush();
    assert.strictEqual(calls.length, 2);
    assert.deepStrictEqual(calls[1].data, { n: 3 });
});

await test('訂閱者丟錯：排隊照常存檔，不會卡住', async () => {
    const { queue, calls } = makeQueue();
    queue.subscribe(() => { throw new Error('listener'); });
    const origError = console.error;
    console.error = () => {};
    try {
        queue.submit({ n: 1 }, 'F');
        assert.strictEqual(calls.length, 1);
        calls[0].resolve();
        await flush();
        assert.strictEqual(queue.getState().state, 'saved');
        queue.submit({ n: 2 }, 'F');
        assert.strictEqual(calls.length, 2, '沒卡在 running');
    } finally { console.error = origError; }
});
if (failed > 0) {
    console.error(`\n❌ ${failed} 個測試案例未通過。`);
    process.exit(1);
} else {
    console.log(`\n🎉 通過所有 ${passed} 個單元測試！`);
    process.exit(0);
}
