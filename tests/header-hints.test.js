// 頂部標題區：編輯模式的鉛筆圖示，以及空副標題、空路線的提示 (假的瀏覽器)。
import assert from 'assert';
import fs from 'fs';

function setGlobal(name, value) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
function fakeEl(id, hidden = false) {
    const classes = new Set(hidden ? ['hidden'] : []);
    const el = {
        id, value: '', children: [], style: {}, className: '',
        classList: {
            add: (...c) => c.forEach(x => classes.add(x)), remove: (...c) => c.forEach(x => classes.delete(x)),
            toggle: (c, f) => { if (f === undefined ? !classes.has(c) : f) classes.add(c); else classes.delete(c); },
            contains: c => classes.has(c)
        },
        appendChild(child) { el.children.push(child); return child; },
        setAttribute() {}, removeAttribute() {}, querySelector: () => null, querySelectorAll: () => []
    };
    // 和真的瀏覽器一樣：重新指定文字或內容，裡面的子元素 (鉛筆圖示) 就清掉
    for (const key of ['textContent', 'innerText', 'innerHTML']) {
        let value = '';
        Object.defineProperty(el, key, { get: () => value, set: (v) => { value = v; el.children = []; }, enumerable: true });
    }
    return el;
}
const els = {};
for (const id of ['trip-title', 'trip-subtitle', 'trip-date', 'trip-update']) els[id] = fakeEl(id);
els['trip-route'] = fakeEl('trip-route', true);
els['trip-divider'] = fakeEl('trip-divider', true);
setGlobal('window', globalThis);
setGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
setGlobal('document', {
    getElementById: id => els[id] || null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {},
    createElement: () => fakeEl('new'), body: fakeEl('body'), documentElement: { style: { setProperty() {} } }, title: ''
});
setGlobal('location', { origin: 'http://localhost', pathname: '/index.html', search: '', hash: '' });
setGlobal('addEventListener', () => {});
setGlobal('setInterval', () => 0);

const { voyaEditor } = await import('../src/views/trip/editor.js');
const { renderItineraryData } = await import('../src/views/trip/trip.js');

let edit = false;
voyaEditor.isEditMode = () => edit;

const trip = (meta) => ({ version: 1, meta: { title: 'T', start_date: '2027-03-20', ...meta }, days: [{ day_title: 'D1', timeline: [] }] });
const pencils = (id) => els[id].children.filter(c => c.className.includes('fa-pen')).length;
const shown = (id) => !els[id].classList.contains('hidden');

console.log('測試標題區的鉛筆圖示與空欄位提示...\n');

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

test('檢視模式：沒有鉛筆圖示；副標題、路線空白時不顯示提示 (路線整塊隱藏)', () => {
    edit = false;
    const data = trip({});
    renderItineraryData(data);
    for (const id of ['trip-title', 'trip-subtitle', 'trip-date', 'trip-route']) assert.strictEqual(pencils(id), 0, id);
    assert.ok(!els['trip-subtitle'].textContent.includes('新增副標題'));
    assert.ok(!shown('trip-route') && !shown('trip-divider'));
    assert.ok(!('subtitle' in data.meta) && !('route' in data.meta));
});

test('檢視模式：有副標題與路線就照常顯示，沒有鉛筆圖示', () => {
    edit = false;
    renderItineraryData(trip({ subtitle: '櫻花季', route: '東京 → 京都' }));
    assert.strictEqual(els['trip-subtitle'].textContent, '✦ 櫻花季 ✦');
    assert.strictEqual(els['trip-route'].textContent, '東京 → 京都');
    assert.ok(shown('trip-route') && shown('trip-divider'));
    assert.strictEqual(pencils('trip-subtitle') + pencils('trip-route'), 0);
});

test('編輯模式：標題、副標題、日期、路線後面各有一個鉛筆圖示 (fa-solid fa-pen，淡色)', () => {
    edit = true;
    renderItineraryData(trip({ subtitle: '櫻花季', route: '東京 → 京都' }));
    for (const id of ['trip-title', 'trip-subtitle', 'trip-date', 'trip-route']) assert.strictEqual(pencils(id), 1, id);
    const cls = els['trip-title'].children[0].className;
    assert.ok(cls.includes('fa-solid fa-pen') && cls.includes('opacity-40'), cls);
});

test('編輯模式：副標題、路線空白時顯示「新增副標題」「新增路線」(淡色)，資料不變', () => {
    edit = true;
    const data = trip({});
    renderItineraryData(data);
    assert.strictEqual(els['trip-subtitle'].textContent, '新增副標題');
    assert.strictEqual(els['trip-route'].textContent, '新增路線');
    assert.ok(els['trip-subtitle'].classList.contains('opacity-60') && els['trip-route'].classList.contains('opacity-60'));
    assert.ok(shown('trip-route') && shown('trip-divider'));
    assert.strictEqual(pencils('trip-subtitle'), 1);
    assert.strictEqual(JSON.stringify(data.meta), JSON.stringify({ title: 'T', start_date: '2027-03-20' }));
});

test('編輯模式改回檢視模式：提示與鉛筆都消失', () => {
    edit = true;
    renderItineraryData(trip({}));
    edit = false;
    renderItineraryData(trip({}));
    assert.ok(!els['trip-subtitle'].textContent.includes('新增') && !els['trip-subtitle'].classList.contains('opacity-60'));
    assert.ok(!shown('trip-route'));
    assert.strictEqual(pencils('trip-subtitle'), 0);
});

test('沒有出發日期：日期整塊隱藏，不加鉛筆', () => {
    edit = true;
    renderItineraryData({ version: 1, meta: { title: 'T' }, days: [{ day_title: 'D1', timeline: [] }] });
    assert.ok(!shown('trip-date'));
    assert.strictEqual(pencils('trip-date'), 0);
});

test('當日標題：編輯模式才有鉛筆 (timeline.js 的版面)', () => {
    const src = fs.readFileSync(new URL('../src/views/trip/timeline.js', import.meta.url), 'utf8');
    assert.ok(/<h2\$\{dayTitleAttrs\}[^>]*>\$\{voyaSafe\.escapeHtml\(dayData\.day_title\)\}\$\{voyaEditor\.isEditMode\(\) \? EDIT_PENCIL_HTML : ''\}<\/h2>/.test(src));
    assert.ok(src.includes('fa-solid fa-pen'));
});

test('行程資訊視窗的輸入框提示：「輸入副標題」「輸入路線」', () => {
    const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    assert.ok(/id="modal-info-subtitle" placeholder="輸入副標題"/.test(html));
    assert.ok(/id="modal-info-route" placeholder="輸入路線"/.test(html));
});

if (failed > 0) {
    console.error(`\n❌ ${failed} 個測試案例未通過。`);
    process.exit(1);
} else {
    console.log(`\n🎉 通過所有 ${passed} 個單元測試！`);
    process.exit(0);
}
