// 備註圖示用選的：一排常用圖示按鈕 + 「其他圖示」欄 (假的瀏覽器)。
import assert from 'assert';

function setGlobal(name, value) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
const listeners = {};
let lastRow = null;
setGlobal('window', globalThis);
setGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
setGlobal('document', {
    getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
    addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); },
    // 只記下列的 HTML (真的解析 HTML 的部分由下面的假列負責)
    createElement: () => { lastRow = { className: '', dataset: {}, innerHTML: '' }; return lastRow; },
    body: {}, documentElement: { style: { setProperty() {} } }, title: ''
});
setGlobal('location', { origin: 'http://localhost', pathname: '/index.html', search: '', hash: '' });
setGlobal('addEventListener', () => {});
setGlobal('setInterval', () => 0);

const form = await import('../src/views/trip/item-form.js');

// 從 HTML 字串做出假的一列：圖示按鈕、隱藏欄位、「其他圖示」欄都是有狀態的假元素
function buildRow(icon) {
    const container = { appendChild() {} };
    form.addNoteInputRow(container, 't', 'c', icon, -1);
    const html = lastRow.innerHTML;
    const classesOf = (tag) => new Set((tag.match(/class="([^"]*)"/) || [, ''])[1].split(/\s+/).filter(Boolean));
    const mkEl = (tag, parent) => {
        const classes = classesOf(tag);
        const attrs = Object.fromEntries([...tag.matchAll(/([a-z-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));
        return {
            tag, attrs, parentElement: parent, nodeType: 1, classes,
            value: attrs.value || '',
            classList: {
                toggle: (c, f) => { if (f === undefined ? !classes.has(c) : f) classes.add(c); else classes.delete(c); },
                contains: c => classes.has(c), add: c => classes.add(c), remove: c => classes.delete(c)
            },
            getAttribute: k => (k in attrs ? attrs[k] : null)
        };
    };
    const row = mkEl('<div class="note-row">', null);
    row.closest = () => null;
    const buttons = [...html.matchAll(/<button [^>]*note-icon-btn[^>]*>/g)].map(m => mkEl(m[0], row));
    const hidden = mkEl(html.match(/<input type="hidden"[^>]*>/)[0], row);
    const custom = mkEl(html.match(/<input [^>]*note-icon-custom[^>]*>/)[0], row);
    row.querySelector = (sel) => (sel === '.note-icon-input' ? hidden : (sel === '.note-icon-custom' ? custom : null));
    row.querySelectorAll = (sel) => (sel === '.note-icon-btn' ? buttons : []);
    for (const el of [...buttons, hidden, custom]) el.closest = (sel) => (sel === '.note-row' ? row : (sel === '[data-action]' ? el : null));
    return { html, row, buttons, hidden, custom };
}
const selected = (r) => r.buttons.filter(b => b.classes.has('bg-indigo-100')).map(b => b.attrs['data-icon']);
const fire = (type, target) => { for (const fn of listeners[type] || []) fn({ target }); };

console.log('測試備註圖示選擇...\n');

let passed = 0;
let failed = 0;
function test(name, fn) {
    try {
        fn();
        console.log(`✅ [PASS] ${name}`);
        passed++;
    } catch (e) {
        console.error(`❌ [FAIL] ${name}\n   ${e.message}\n`);
        failed++;
    }
}

test('常用圖示清單：指定的六個都在，另外加的都是旅行用圖示，不重複', () => {
    for (const c of ['ticket', 'clock', 'triangle-exclamation', 'utensils', 'train', 'lightbulb']) assert.ok(form.NOTE_ICONS.includes(`fa-solid fa-${c}`), c);
    for (const c of ['bed', 'wallet', 'bag-shopping', 'umbrella']) assert.ok(form.NOTE_ICONS.includes(`fa-solid fa-${c}`), c);
    assert.strictEqual(new Set(form.NOTE_ICONS).size, form.NOTE_ICONS.length);
    assert.ok(form.NOTE_ICONS.length >= 9 && form.NOTE_ICONS.length <= 10);
});

test('新增的備註：一排圖示按鈕 (每個清單圖示一顆)，預設選中燈泡，「其他圖示」欄是空的', () => {
    const r = buildRow(undefined);
    assert.strictEqual(r.buttons.length, form.NOTE_ICONS.length);
    assert.deepStrictEqual(selected(r), ['fa-solid fa-lightbulb']);
    assert.strictEqual(r.custom.value, '');
    assert.strictEqual(r.custom.attrs.placeholder, '其他圖示');
    assert.ok(!r.html.includes('note-icon-input w-2/3'));
});

test('現有備註的圖示在清單裡：選中那一顆，其他圖示欄空白', () => {
    const r = buildRow('fa-solid fa-train');
    assert.deepStrictEqual(selected(r), ['fa-solid fa-train']);
    assert.strictEqual(r.custom.value, '');
    assert.strictEqual(form.noteRowIcon(r.row), 'fa-solid fa-train');
});

test('現有備註的圖示不在清單：帶進「其他圖示」欄，沒有按鈕被選中，存檔時維持原圖示', () => {
    const r = buildRow('fa-solid fa-taxi');
    assert.deepStrictEqual(selected(r), []);
    assert.strictEqual(r.custom.value, 'fa-solid fa-taxi');
    assert.strictEqual(form.noteRowIcon(r.row), 'fa-solid fa-taxi');
});

test('點圖示按鈕：選中它 (其他按鈕取消)、清掉其他圖示欄、存檔用它', () => {
    const r = buildRow('fa-solid fa-taxi');
    fire('click', r.buttons[0]);
    assert.deepStrictEqual(selected(r), [form.NOTE_ICONS[0]]);
    assert.strictEqual(r.custom.value, '');
    assert.strictEqual(form.noteRowIcon(r.row), form.NOTE_ICONS[0]);
    fire('click', r.buttons[3]);
    assert.deepStrictEqual(selected(r), [form.NOTE_ICONS[3]]);
    assert.strictEqual(form.noteRowIcon(r.row), form.NOTE_ICONS[3]);
});

test('填「其他圖示」：以它為準，按鈕都不亮；清空後回到原本選的按鈕', () => {
    const r = buildRow('fa-solid fa-train');
    r.custom.value = 'fa-solid fa-taxi';
    fire('input', r.custom);
    assert.deepStrictEqual(selected(r), []);
    assert.strictEqual(form.noteRowIcon(r.row), 'fa-solid fa-taxi');
    r.custom.value = '';
    fire('input', r.custom);
    assert.deepStrictEqual(selected(r), ['fa-solid fa-train']);
    assert.strictEqual(form.noteRowIcon(r.row), 'fa-solid fa-train');
});

test('「其他圖示」仍經 safeIconClass 檢查：不合格的文字改用預設圖示，不會帶屬性進去', () => {
    const r = buildRow(undefined);
    for (const bad of ['x" onclick="alert(1)', 'hidden', '<script>', 'a b c d e f g']) {
        r.custom.value = bad;
        assert.strictEqual(form.noteRowIcon(r.row), 'fa-solid fa-lightbulb', bad);
    }
    r.custom.value = '  fa-regular   fa-star ';
    assert.strictEqual(form.noteRowIcon(r.row), 'fa-regular fa-star');
});

test('現有備註的圖示含引號等字元：HTML 裡被跳脫，不能跳出屬性', () => {
    const r = buildRow('x" onfocus="alert(1)');
    assert.ok(!r.html.includes('value="x" onfocus') && r.html.includes('x&quot; onfocus=&quot;'), r.html);
});

if (failed > 0) {
    console.error(`\n❌ ${failed} 個測試案例未通過。`);
    process.exit(1);
} else {
    console.log(`\n🎉 通過所有 ${passed} 個單元測試！`);
    process.exit(0);
}
