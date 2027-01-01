// 點哪裡開哪個：編輯模式點標題區、當日標題、項目卡片開對應視窗；非編輯模式不開；卡片內的按鈕只做自己的事。
// 用假的瀏覽器：記下 document 上註冊的 click 監聽器，再用假元素 (有 closest、getAttribute、contains) 觸發。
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
// 有狀態的視窗與輸入欄位
const els = {};
function field(id, hidden = false) {
    const classes = new Set(hidden ? ['hidden'] : []);
    return els[id] = {
        id, value: '', textContent: '',
        classList: {
            add: (...c) => c.forEach(x => classes.add(x)), remove: (...c) => c.forEach(x => classes.delete(x)),
            toggle: (c, f) => { if (f === undefined ? !classes.has(c) : f) classes.add(c); else classes.delete(c); },
            contains: c => classes.has(c)
        },
        querySelector: () => null, setAttribute() {}, removeAttribute() {}, appendChild() {}, innerHTML: '', style: {}
    };
}
['item-edit-modal', 'info-edit-modal', 'day-edit-modal'].forEach(id => field(id, true));
['modal-edit-title', 'modal-edit-start', 'modal-edit-end', 'modal-edit-duration', 'modal-edit-highlight', 'modal-edit-type', 'modal-edit-desc', 'modal-edit-maplink',
    'modal-edit-bullets-container', 'modal-edit-notes-container', 'modal-info-title', 'modal-info-subtitle', 'modal-info-route', 'modal-info-start-date', 'modal-info-theme',
    'modal-day-title', 'modal-day-heading'].forEach(id => field(id));
const listeners = {};
setGlobal('window', globalThis);
setGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
setGlobal('document', {
    getElementById: id => els[id] || stubEl(), querySelector: () => stubEl(), querySelectorAll: () => [],
    addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); },
    createElement: () => stubEl(), body: stubEl(), documentElement: { style: { setProperty() {} } }, title: ''
});
setGlobal('location', { origin: 'http://localhost', pathname: '/index.html', search: '', hash: '' });
setGlobal('addEventListener', () => {});
setGlobal('setInterval', () => 0);

const { voyaEditor } = await import('../src/views/trip/editor.js');
const { voyaAuth } = await import('../src/services/auth.js');
const { voyaDrive } = await import('../src/services/drive.js');
const { setItineraryData, setWritableFileId, getItineraryData, undoHistory } = await import('../src/services/store.js');
await import('../src/views/trip/timeline.js');

voyaAuth.isLoggedIn = () => true;
voyaAuth.getAccessToken = () => 'token';
voyaAuth.toastLoginNeeded = () => {};
voyaDrive.saveItineraryToDrive = async () => ({});
setWritableFileId('file-1');

// 假元素：只做測試用到的 closest / getAttribute / contains / parentElement
function node(tag, attrs = {}, parent = null) {
    const n = {
        tag, attrs, parentElement: parent, nodeType: 1,
        getAttribute: k => (k in attrs ? attrs[k] : null),
        closest(sel) {
            const tags = sel.split(',').map(s => s.trim());
            for (let e = this; e; e = e.parentElement) {
                if (tags.includes('[data-action]') && 'data-action' in e.attrs) return e;
                if (tags.includes(e.tag)) return e;
            }
            return null;
        },
        contains(other) { for (let e = other; e; e = e.parentElement) if (e === this) return true; return false; }
    };
    return n;
}
const click = (target) => { for (const fn of listeners.click || []) fn({ target, stopPropagation() {} }); };
const isOpen = (id) => !els[id].classList.contains('hidden');
const closeAll = () => { voyaEditor.closeItemEditModal(); voyaEditor.closeInfoModal(); voyaEditor.closeDayModal(); };

const fresh = (withDate = true) => {
    const data = { version: 1, meta: { title: 'T', ...(withDate ? { start_date: '2027-03-20' } : {}) },
        days: [{ day_title: 'D1', timeline: [{ type: 'activity', title: 'A', duration: 30 }] }, { day_title: 'D2', timeline: [] }] };
    setItineraryData(data);
    undoHistory.clear();
    undoHistory.setBaseline(data);
    return data;
};

console.log('測試點哪裡開哪個...\n');

let passed = 0;
let failed = 0;
async function test(name, fn) {
    try {
        closeAll();
        await fn();
        console.log(`✅ [PASS] ${name}`);
        passed++;
    } catch (e) {
        console.error(`❌ [FAIL] ${name}\n   ${e.message}\n`);
        failed++;
    }
}

const h1 = node('h1', { 'data-action': 'edit-header' });
const h1Inner = node('span', {}, h1);
const h2 = node('h2', { 'data-action': 'edit-day-title', 'data-day': '2' });
const card = node('div', { 'data-action': 'timeline-item', 'data-day': '1', 'data-index': '0', draggable: 'true' });
const cardText = node('h3', {}, card);
const cardButton = node('button', { 'data-action': 'open-item-edit', 'data-day': '1', 'data-index': '0' }, card);
const cardIcon = node('i', {}, cardButton);
const cardLink = node('a', {}, card);
const cardDelete = node('button', { 'data-action': 'delete-item', 'data-day': '1', 'data-index': '0' }, card);

await test('非編輯模式：點標題區、當日標題、項目卡片都不開視窗', () => {
    fresh();
    voyaEditor.toggleEditMode(false, false);
    click(h1Inner); click(h2); click(cardText);
    assert.ok(!isOpen('info-edit-modal') && !isOpen('day-edit-modal') && !isOpen('item-edit-modal'));
});

await test('編輯模式：點頂部標題區 (含裡面的文字) 開行程資訊視窗', () => {
    fresh();
    voyaEditor.toggleEditMode(true, false);
    click(h1Inner);
    assert.ok(isOpen('info-edit-modal'));
    assert.ok(!isOpen('day-edit-modal') && !isOpen('item-edit-modal'));
});

await test('編輯模式：點當日標題開當日視窗，標題用日期寫法，欄位帶入標題', () => {
    fresh();
    voyaEditor.toggleEditMode(true, false);
    click(h2);
    assert.ok(isOpen('day-edit-modal'));
    assert.strictEqual(els['modal-day-heading'].textContent, 'Day 2 — 3/21 (日)');
    assert.strictEqual(els['modal-day-title'].value, 'D2');
});

await test('沒有出發日：當日視窗標題只有 Day N', () => {
    fresh(false);
    voyaEditor.toggleEditMode(true, false);
    click(h2);
    assert.strictEqual(els['modal-day-heading'].textContent, 'Day 2');
});

await test('編輯模式：點項目卡片 (文字處) 開項目編輯視窗', () => {
    fresh();
    voyaEditor.toggleEditMode(true, false);
    click(cardText);
    assert.ok(isOpen('item-edit-modal'));
    assert.strictEqual(els['modal-edit-title'].value, 'A');
});

await test('點卡片內的按鈕：只做按鈕自己的事，卡片不另外開視窗 (刪除按鈕不開)', () => {
    fresh();
    voyaEditor.toggleEditMode(true, false);
    const realConfirm = globalThis.confirm;
    globalThis.confirm = () => false;
    click(cardDelete);
    click(cardLink);
    globalThis.confirm = realConfirm;
    assert.ok(!isOpen('item-edit-modal'));
    assert.strictEqual(getItineraryData().days[0].timeline.length, 1);
});

await test('點「編輯」按鈕：開項目視窗一次 (按鈕圖示也一樣)，不會和卡片重複處理', () => {
    fresh();
    voyaEditor.toggleEditMode(true, false);
    let opened = 0;
    const orig = els['item-edit-modal'].classList.remove;
    els['item-edit-modal'].classList.remove = (...c) => { opened++; orig(...c); };
    click(cardIcon);
    els['item-edit-modal'].classList.remove = orig;
    assert.ok(isOpen('item-edit-modal'));
    assert.strictEqual(opened, 1);
});

await test('拖曳中不開項目視窗', () => {
    fresh();
    voyaEditor.toggleEditMode(true, false);
    voyaEditor.handleDragStart({ dataTransfer: { setData() {} }, currentTarget: null }, 1, 0);
    click(cardText);
    assert.ok(!isOpen('item-edit-modal'));
    voyaEditor.handleDragEnd({ currentTarget: null });
    click(cardText);
    assert.ok(isOpen('item-edit-modal'));
});

await test('當日視窗：儲存標題 (trim) 寫回，關窗，多一步復原', () => {
    const data = fresh();
    voyaEditor.toggleEditMode(true, false);
    click(h2);
    els['modal-day-title'].value = '  新標題  ';
    click(node('button', { 'data-action': 'save-day-modal' }));
    assert.strictEqual(data.days[1].day_title, '新標題');
    assert.ok(!isOpen('day-edit-modal'));
    assert.strictEqual(data.days[0].day_title, 'D1');
    assert.ok(data.meta.last_updated);
    const previous = undoHistory.popPrevious();
    assert.strictEqual(previous.days[1].day_title, 'D2');
    assert.strictEqual(undoHistory.popPrevious(), null);
});

await test('當日視窗：標題空白不關窗、不改資料', () => {
    const data = fresh();
    voyaEditor.toggleEditMode(true, false);
    click(h2);
    els['modal-day-title'].value = '   ';
    click(node('button', { 'data-action': 'save-day-modal' }));
    assert.ok(isOpen('day-edit-modal'));
    assert.strictEqual(data.days[1].day_title, 'D2');
});

await test('當日視窗：取消不改資料', () => {
    const data = fresh();
    voyaEditor.toggleEditMode(true, false);
    click(h2);
    els['modal-day-title'].value = 'X';
    click(node('button', { 'data-action': 'close-day-modal' }));
    assert.ok(!isOpen('day-edit-modal'));
    assert.strictEqual(data.days[1].day_title, 'D2');
});

await test('唯讀行程 (沒有可寫檔案)：編輯模式關著，點了也不開', () => {
    fresh();
    voyaEditor.toggleEditMode(false, false);
    setWritableFileId(null);
    click(h1Inner); click(h2); click(cardText);
    setWritableFileId('file-1');
    assert.ok(!isOpen('info-edit-modal') && !isOpen('day-edit-modal') && !isOpen('item-edit-modal'));
});

if (failed > 0) {
    console.error(`\n❌ ${failed} 個測試案例未通過。`);
    process.exit(1);
} else {
    console.log(`\n🎉 通過所有 ${passed} 個單元測試！`);
    process.exit(0);
}
