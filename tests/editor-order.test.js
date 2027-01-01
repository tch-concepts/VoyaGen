// 項目順序改變 (上移、下移、同天拖曳、跨天拖曳、移至天數) 之後清掉時間、新增項目、編輯視窗存時間欄位。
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
const store = {};
setGlobal('window', globalThis);
setGlobal('localStorage', { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } });
setGlobal('document', { getElementById: () => stubEl(), querySelector: () => stubEl(), querySelectorAll: () => [], addEventListener() {}, createElement: () => stubEl(), body: stubEl(), documentElement: { style: { setProperty() {} } }, title: '' });
setGlobal('location', { origin: 'http://localhost', pathname: '/index.html', search: '', hash: '' });
setGlobal('addEventListener', () => {});
setGlobal('setInterval', () => 0);
setGlobal('confirm', () => true);

const { voyaEditor } = await import('../src/views/trip/editor.js');
const { voyaAuth } = await import('../src/services/auth.js');
const { voyaDrive } = await import('../src/services/drive.js');
const { setItineraryData, setWritableFileId, getItineraryData } = await import('../src/services/store.js');
const { applyTimeFields } = await import('../src/data/time.js');
const { collectNotes, unwrapItinerary } = await import('../src/data/itinerary.js');
const { undoHistory } = await import('../src/services/store.js');

voyaAuth.isLoggedIn = () => true;
voyaAuth.getAccessToken = () => 'token';
voyaAuth.toastLoginNeeded = () => {};
let saved = 0;
voyaDrive.saveItineraryToDrive = async () => { saved++; return {}; };
setWritableFileId('file-1');

console.log('測試項目順序改變後的時間處理...\n');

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

const flush = () => new Promise(r => setTimeout(r, 0));
const fresh = () => {
    const data = {
        version: 1,
        meta: { title: 'T', start_date: '2027-03-20' },
        days: [
            {
                day_title: 'D1',
                timeline: [
                    { type: 'activity', title: 'full', start_time: '09:00', end_time: '11:00', note_x: 1 },
                    { type: 'transfer', title: 'night', start_time: '23:30', end_time: '06:00' },
                    { type: 'activity', title: 'point', start_time: '08:30' },
                    { type: 'activity', title: 'pending', duration: 45 }
                ]
            },
            { day_title: 'D2', timeline: [{ type: 'activity', title: 'other', start_time: '12:00', end_time: '13:00' }] }
        ]
    };
    setItineraryData(data);
    return data;
};
const timesOf = (item) => ({ s: item.start_time, e: item.end_time, d: item.duration });

await test('下移 (同拖曳)：被移動的項目清時間並留下 duration，旁邊和其他項目不動', () => {
    const data = fresh();
    voyaEditor.moveItem(1, 0, 1); // full 下移，和 night 換位置
    const [a, b, c, d] = data.days[0].timeline;
    assert.strictEqual(a.title, 'night');
    assert.deepStrictEqual(timesOf(a), { s: '23:30', e: '06:00', d: undefined });
    assert.strictEqual(b.title, 'full');
    assert.deepStrictEqual(timesOf(b), { s: undefined, e: undefined, d: 120 });
    assert.strictEqual(b.note_x, 1);
    assert.deepStrictEqual(timesOf(c), { s: '08:30', e: undefined, d: undefined });
    assert.deepStrictEqual(timesOf(d), { s: undefined, e: undefined, d: 45 });
});

await test('同一天拖曳到別的位置：被拖的項目清時間 (完整 -> 相減)，其他項目不動', () => {
    const data = fresh();
    voyaEditor.handleDragStart({ dataTransfer: { setData() {} }, currentTarget: null }, 1, 0);
    voyaEditor.handleItemDropOnItem({ preventDefault() {}, stopPropagation() {}, currentTarget: null }, 1, 2);
    const tl = data.days[0].timeline;
    assert.deepStrictEqual(tl.map(i => i.title), ['night', 'point', 'full', 'pending']);
    assert.deepStrictEqual(timesOf(tl[2]), { s: undefined, e: undefined, d: 120 });
    assert.deepStrictEqual(timesOf(tl[0]), { s: '23:30', e: '06:00', d: undefined });
    assert.deepStrictEqual(timesOf(tl[1]), { s: '08:30', e: undefined, d: undefined });
});

await test('拖到別天：只有時間點變 0 分鐘；隔天的完整項目算出跨午夜的分鐘；原本只有 duration 不動', () => {
    const data = fresh();
    voyaEditor.handleDragStart({ dataTransfer: { setData() {} }, currentTarget: null }, 1, 2); // point
    voyaEditor.handleItemDropOnItem({ preventDefault() {}, stopPropagation() {}, currentTarget: null }, 2, 0);
    assert.strictEqual(data.days[1].timeline[0].title, 'point');
    assert.deepStrictEqual(timesOf(data.days[1].timeline[0]), { s: undefined, e: undefined, d: 0 });
    voyaEditor.moveItemToDay(1, 1, 2); // night
    const night = data.days[1].timeline.find(i => i.title === 'night');
    assert.deepStrictEqual(timesOf(night), { s: undefined, e: undefined, d: 390 });
    voyaEditor.moveItemToDay(1, 1, 2); // 原本第 3 個 (pending) 現在在 index 1
    const pending = data.days[1].timeline.find(i => i.title === 'pending');
    assert.deepStrictEqual(timesOf(pending), { s: undefined, e: undefined, d: 45 });
    assert.deepStrictEqual(timesOf(data.days[1].timeline.find(i => i.title === 'other')), { s: '12:00', e: '13:00', d: undefined });
});

await test('新增項目：還沒排時間，duration 預設 60，沒有 time 欄位', () => {
    const data = fresh();
    voyaEditor.addItem(2);
    const item = data.days[1].timeline[data.days[1].timeline.length - 1];
    assert.strictEqual(item.type, 'activity');
    assert.strictEqual(item.duration, 60);
    assert.ok(!('start_time' in item) && !('time' in item));
});

await test('新增、刪除、調換天：項目時間不動，日期由順序算出 (沒有 day_number、date_label)', () => {
    const data = fresh();
    voyaEditor.addDay();
    assert.strictEqual(data.days.length, 3);
    assert.deepStrictEqual(Object.keys(data.days[2]).sort(), ['day_title', 'timeline']);
    voyaEditor.moveDay(1, 1);
    assert.strictEqual(data.days[1].day_title, 'D1');
    assert.deepStrictEqual(timesOf(data.days[1].timeline[0]), { s: '09:00', e: '11:00', d: undefined });
    voyaEditor.deleteDay(3);
    assert.strictEqual(data.days.length, 2);
    assert.ok(data.days.every(d => !('day_number' in d) && !('date_label' in d)));
});

await test('存檔寫入最後更新日期，且有存到 Drive', async () => {
    await flush();
    const data = fresh();
    const before = saved;
    voyaEditor.moveItem(1, 0, 1);
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(getItineraryData().meta.last_updated));
    assert.ok(saved > before);
});

await test('編輯視窗存時間：有開始時間不留 duration；沒有開始時間只留 duration；其他欄位不動', () => {
    const item = { type: 'activity', title: 'x', duration: 90, cost: 5 };
    applyTimeFields(item, { start: '10:00', end: '11:30', duration: '90' });
    assert.deepStrictEqual(item, { type: 'activity', title: 'x', cost: 5, start_time: '10:00', end_time: '11:30' });
    applyTimeFields(item, { start: '10:00', end: '', duration: '' });
    assert.deepStrictEqual(item, { type: 'activity', title: 'x', cost: 5, start_time: '10:00' });
    applyTimeFields(item, { start: '', end: '', duration: '75' });
    assert.deepStrictEqual(item, { type: 'activity', title: 'x', cost: 5, duration: 75 });
    applyTimeFields(item, { start: '', end: '', duration: '' });
    assert.strictEqual(item.duration, 75);
    applyTimeFields(item, { start: '', end: '', duration: '0' });
    assert.strictEqual(item.duration, 0);
    applyTimeFields(item, { start: '10:00', end: '10:00', duration: '0' });
    assert.deepStrictEqual(item, { type: 'activity', title: 'x', cost: 5, start_time: '10:00' });
});

await test('拖曳清掉時間後復原：時間回到拖曳前，重做又清掉', () => {
    const data = fresh();
    undoHistory.clear();
    undoHistory.setBaseline(data);
    voyaEditor.moveItem(1, 0, 1); // full 下移：清時間，留 duration 120
    const restored = undoHistory.popPrevious();
    const full = restored.days[0].timeline.find(i => i.title === 'full');
    assert.deepStrictEqual(timesOf(full), { s: '09:00', e: '11:00', d: undefined });
    assert.strictEqual(restored.days[0].timeline[0].title, 'full');
    const redone = undoHistory.popNext();
    assert.deepStrictEqual(timesOf(redone.days[0].timeline.find(i => i.title === 'full')), { s: undefined, e: undefined, d: 120 });
    undoHistory.clear();
});

await test('編輯備註：每則不認得的欄位保留，刪除與調換順序後仍對得上原本那則，新增的沒有多餘欄位', () => {
    const old = [{ title: 'a', icon: 'i1', content: 'c1', extra: { k: 1 } }, { title: 'b', icon: 'i2', content: 'c2', tag: 'x' }];
    const out = collectNotes([
        { index: 1, title: 'b2', icon: 'i2', content: 'c2' },
        { index: -1, title: 'new', icon: 'i3', content: 'c3' },
        { index: 0, title: 'a', icon: 'i1', content: 'c1 改' }
    ], old);
    assert.deepStrictEqual(out, [
        { title: 'b2', icon: 'i2', content: 'c2', tag: 'x' },
        { title: 'new', icon: 'i3', content: 'c3' },
        { title: 'a', icon: 'i1', content: 'c1 改', extra: { k: 1 } }
    ]);
    assert.deepStrictEqual(collectNotes([{ index: 0, title: 't', icon: 'i', content: 'c' }], undefined), [{ title: 't', icon: 'i', content: 'c' }]);
});

await test('開檔拆包：外層不認得的欄位併到最上層保留；裡面同名的以裡面為準；一般檔案不動', () => {
    const inner = { version: 1, meta: { title: 'T' }, days: [{}], shared_tag: 'in' };
    const a = unwrapItinerary({ itinerary: inner, owner: 'me', shared_tag: 'out' });
    assert.deepStrictEqual(a, { owner: 'me', version: 1, meta: { title: 'T' }, days: [{}], shared_tag: 'in' });
    assert.ok(!('itinerary' in a));
    const b = unwrapItinerary({ data: inner, extra: [1] });
    assert.deepStrictEqual(b.extra, [1]);
    assert.strictEqual(b.days, inner.days);
    const plain = { version: 1, days: [{}], data: { days: [1] } };
    assert.strictEqual(unwrapItinerary(plain), plain);
    assert.strictEqual(unwrapItinerary(null), null);
});
if (failed > 0) {
    console.error(`\n❌ ${failed} 個測試案例未通過。`);
    process.exit(1);
} else {
    console.log(`\n🎉 通過所有 ${passed} 個單元測試！`);
    process.exit(0);
}
