import assert from 'assert';
import fs from 'fs';

// 假的瀏覽器環境：只做到編輯器會碰的元素 (編輯開關、三顆編輯按鈕、兩個視窗)，驗證顯示規則與快捷鍵。
function setGlobal(name, value) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
function fakeEl(hidden = true, initial = []) {
    const classes = new Set(hidden ? ['hidden', ...initial] : initial);
    const attrs = {};
    const icon = { className: '' };
    return {
        checked: false,
        icon,
        querySelector: sel => (sel === 'i' ? icon : null),
        removeAttribute: k => { delete attrs[k]; },
        hasAttribute: k => k in attrs,
        classList: {
            add: (...c) => c.forEach(x => classes.add(x)),
            remove: (...c) => c.forEach(x => classes.delete(x)),
            toggle: (c, force) => { if (force === undefined ? !classes.has(c) : force) classes.add(c); else classes.delete(c); },
            contains: c => classes.has(c)
        },
        setAttribute: (k, v) => { attrs[k] = v; },
        getAttribute: k => attrs[k],
        disabled: true
    };
}
const els = {
    'btn-toggle-edit-mode': fakeEl(true),
    'edit-mode-toggle': fakeEl(false),
    'save-status': fakeEl(true),
    'btn-undo-toolbar': fakeEl(),
    'btn-redo-toolbar': fakeEl(),
    'btn-add-item-toolbar': fakeEl(),
    'item-edit-modal': fakeEl(),
    'info-edit-modal': fakeEl()
};
const listeners = {};
const stubDoc = {
    getElementById: id => els[id] || null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); },
    createElement: () => fakeEl(),
    body: fakeEl(),
    documentElement: fakeEl(),
    title: ''
};
const store = {};
setGlobal('window', globalThis);
setGlobal('localStorage', { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } });
setGlobal('document', stubDoc);
setGlobal('location', { origin: 'http://localhost', pathname: '/index.html', search: '', hash: '' });
setGlobal('addEventListener', () => {});
setGlobal('setInterval', () => 0);

const { voyaEditor, voyaUndoStack, handleEditShortcut } = await import('../src/views/trip/editor.js');
const { voyaAuth } = await import('../src/services/auth.js');
const { voyaRender } = await import('../src/views/trip/trip.js');
const { setItineraryData } = await import('../src/services/store.js');
const { setWritableFileId } = await import('../src/services/store.js');

console.log('測試編輯面板與快捷鍵...\n');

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

const editIds = ['btn-toggle-edit-mode', 'btn-undo-toolbar', 'btn-redo-toolbar', 'btn-add-item-toolbar'];
const visible = () => editIds.filter(id => !els[id].classList.contains('hidden'));

// 可寫、已登入 (編輯模式要有可寫的檔案才能開)
voyaAuth.isLoggedIn = () => true;
voyaAuth.getAccessToken = () => 'token';
voyaAuth.toastLoginNeeded = () => {};
setWritableFileId('file-1');

const calls = [];
voyaUndoStack.undo = () => calls.push('undo');
voyaUndoStack.redo = () => calls.push('redo');

function key(opts, target = {}) {
    let prevented = false;
    const e = { key: 'z', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, target, preventDefault() { prevented = true; }, ...opts };
    handleEditShortcut(e);
    return prevented;
}
const input = { closest: sel => (sel.includes('input') ? {} : null) };
const plain = { closest: () => null };

// index.html：頂部工具列
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const tagOf = id => html.match(new RegExp('<[a-z]+ [^>]*id="' + id + '"[^>]*>'))[0];
const barStart = html.indexOf('id="viewer-bar"');
const bar = html.slice(barStart, html.indexOf('<div id="day-content-area"'));

test('頂部工具列：在導覽列下方固定 (sticky top-16)，列印隱藏，比導覽列低一層', () => {
    const tag = tagOf('viewer-bar');
    for (const c of ['sticky', 'top-16', 'z-40', 'print:hidden']) assert.ok(tag.includes(c), c);
    assert.ok(html.includes('sticky top-0 z-50')); // 導覽列
});

test('頂部工具列：只留顯示交通、編輯開關、復原、重做、新增項目、存檔狀態；四顆動作鈕移到標題區', () => {
    for (const id of ['transfer-toggle', 'btn-toggle-edit-mode', 'edit-mode-toggle', 'btn-undo-toolbar', 'btn-redo-toolbar', 'btn-add-item-toolbar', 'save-status']) assert.ok(bar.includes(`id="${id}"`), id);
    const ids = ['btn-download-yaml-toolbar', 'btn-export-pdf-toolbar', 'btn-share-toolbar', 'btn-copy-to-drive-toolbar'];
    for (const id of ids) assert.ok(!bar.includes(`id="${id}"`), `${id} 不在工具列`);
    assert.ok(!/ (onclick|onchange)=/.test(bar));
    // 標題區：四顆都在 #trip-actions 裡，列印隱藏，外觀 32px (手機點擊範圍由 tap-area 擴到 44px)，不放在會開行程資訊視窗的元素 (edit-header) 裡面
    const hero = html.slice(html.indexOf('id="hero-section"'), html.indexOf('</header>'));
    const actions = hero.slice(hero.indexOf('id="trip-actions"'));
    assert.ok(/id="trip-actions" class="[^"]*print:hidden/.test(hero), 'trip-actions print:hidden');
    for (const id of ids) assert.ok(actions.includes(`id="${id}"`), `${id} 在標題區`);
    assert.ok((actions.match(/btn-hero-action tap-area w-8 h-8/g) || []).length === 4);
    for (const icon of ['fa-cloud-arrow-up', 'fa-download']) assert.ok(actions.includes(icon), icon);
    assert.ok(!/<(h1|p|span)[^>]*data-action="edit-header"[^>]*>[^<]*<button/.test(hero));
});

test('顯示交通：fa-route 圖示鈕 (不是拉桿)，只有圖示，aria-pressed 與 aria-label 預設為隱藏狀態', () => {
    const btn = tagOf('transfer-toggle');
    assert.ok(btn.startsWith('<button') && btn.includes('aria-pressed="false"') && btn.includes('aria-label="顯示交通"') && btn.includes('data-tooltip="顯示交通"') && btn.includes('tap-area w-6 h-6 rounded-full'));
    assert.ok(/id="transfer-toggle"[^>]*>\s*<i class="fa-solid fa-route"><\/i>\s*<\/button>/.test(html));
    const tl = fs.readFileSync(new URL('../src/views/trip/timeline.js', import.meta.url), 'utf8');
    assert.ok(tl.includes("on ? '隱藏交通' : '顯示交通'") && tl.includes("'aria-pressed'") && tl.includes("'aria-disabled'"));
});
test('編輯開關：左右滑動開關 (同「顯示交通」的樣式)，文字「編輯」，提示「進入編輯模式」，事件用 data-action', () => {
    const label = tagOf('btn-toggle-edit-mode');
    assert.ok(label.includes('data-tooltip="進入編輯模式"') && label.includes('hidden'));
    const input = tagOf('edit-mode-toggle');
    assert.ok(input.includes('type="checkbox"') && input.includes('data-action="toggle-edit-mode"'));
    const edit = bar.slice(bar.indexOf('id="btn-toggle-edit-mode"'), bar.indexOf('<!-- 編輯模式才顯示'));
    assert.ok(edit.includes('toggle-slider') && edit.includes('>編輯</span>'));
});

test('復原、重做、新增項目：圖示按鈕，只有圖示沒有文字', () => {
    for (const id of ['btn-undo-toolbar', 'btn-redo-toolbar', 'btn-add-item-toolbar']) {
        const m = bar.match(new RegExp('<button id="' + id + '"[^>]*>([\\s\\S]*?)</button>'));
        assert.ok(m, id);
        assert.strictEqual(m[1].replace(/<i [^>]*><\/i>/g, '').trim(), '', id);
    }
    assert.ok(bar.includes('data-tooltip="重做 (Redo)"') && bar.includes('fa-rotate-right'));
    assert.ok(/id="btn-undo-toolbar" data-action="undo" disabled/.test(bar) && /id="btn-redo-toolbar" data-action="redo" disabled/.test(bar));
});

test('工具列在當天內容那一欄裡 (行程項目那欄的最上方)，不再橫跨整頁；新增項目按鈕提示「新增項目」，動作是 add-item-current-day', () => {
    const col = html.indexOf('<div class="md:w-3/4 min-w-0">');
    assert.ok(col > 0 && col < barStart && barStart < html.indexOf('id="day-content-area"'));
    assert.ok(!html.includes('max-w-5xl mx-auto px-4 py-2 flex'));
    const tag = tagOf('btn-add-item-toolbar');
    assert.ok(tag.includes('data-action="add-item-current-day"') && tag.includes('data-tooltip="新增項目"') && tag.includes('hidden'));
    assert.ok(!html.includes('btn-trip-info-toolbar'));
});

test('右側浮動側欄與圓形把手已移除 (HTML、CSS、程式都沒有)', () => {
    assert.ok(!html.includes('id="viewer-toolbar"') && !html.includes('viewer-toolbar-panel') && !html.includes('viewer-toolbar-handle'));
    const css = fs.readFileSync(new URL('../assets/css/theme.css', import.meta.url), 'utf8');
    assert.ok(!css.includes('viewer-toolbar'));
    const editorSrc = fs.readFileSync(new URL('../src/views/trip/editor.js', import.meta.url), 'utf8');
    assert.ok(!editorSrc.includes('viewer-toolbar') && !editorSrc.includes('translate-x-full'));
});
test('非可寫行程：沒有編輯開關，硬要打開也打不開，開關彈回', () => {
    setItineraryData({ days: [] });
    setWritableFileId(null);
    voyaRender.checkPermissionsAndToggleUI();
    assert.ok(els['btn-toggle-edit-mode'].classList.contains('hidden'));
    els['edit-mode-toggle'].checked = true;
    voyaEditor.toggleEditMode(true, false);
    assert.ok(!voyaEditor.isEditMode());
    assert.strictEqual(els['edit-mode-toggle'].checked, false);
});

test('可寫行程：顯示編輯開關，提示「進入編輯模式」', () => {
    setItineraryData({ days: [] });
    setWritableFileId('file-1');
    voyaRender.checkPermissionsAndToggleUI();
    assert.ok(!els['btn-toggle-edit-mode'].classList.contains('hidden'));
    assert.strictEqual(els['btn-toggle-edit-mode'].getAttribute('data-tooltip'), undefined); // 尚未切換過：用 HTML 裡的原始提示
});

test('沒進入編輯模式時只有切換鈕', () => {
    assert.deepStrictEqual(visible(), ['btn-toggle-edit-mode']);
});

test('不是編輯模式：Ctrl+Z / Ctrl+Y 不作用、不攔截', () => {
    assert.strictEqual(key({ key: 'z' }, plain), false);
    assert.strictEqual(key({ key: 'y' }, plain), false);
    assert.deepStrictEqual(calls, []);
});

test('進入編輯模式：同一排多出復原、重做、新增項目，提示為「離開編輯模式」，開關打開', () => {
    voyaEditor.toggleEditMode(true, false);
    assert.deepStrictEqual(visible(), editIds);
    assert.strictEqual(els['btn-toggle-edit-mode'].getAttribute('data-tooltip'), '離開編輯模式');
    assert.strictEqual(els['edit-mode-toggle'].checked, true);
});

test('編輯模式：Ctrl+Z 復原、Ctrl+Y / Ctrl+Shift+Z 重做，並 preventDefault', () => {
    calls.length = 0;
    assert.strictEqual(key({ key: 'z' }, plain), true);
    assert.strictEqual(key({ key: 'y' }, plain), true);
    assert.strictEqual(key({ key: 'Z', shiftKey: true }, plain), true);
    assert.deepStrictEqual(calls, ['undo', 'redo', 'redo']);
});

test('Mac：Cmd+Z 復原、Cmd+Shift+Z 重做', () => {
    calls.length = 0;
    assert.strictEqual(key({ key: 'z', ctrlKey: false, metaKey: true }, plain), true);
    assert.strictEqual(key({ key: 'z', ctrlKey: false, metaKey: true, shiftKey: true }, plain), true);
    assert.deepStrictEqual(calls, ['undo', 'redo']);
});

test('沒按 Ctrl/Cmd 或是別的按鍵：不作用', () => {
    calls.length = 0;
    assert.strictEqual(key({ ctrlKey: false }, plain), false);
    assert.strictEqual(key({ key: 'x' }, plain), false);
    assert.strictEqual(key({ key: 'y', shiftKey: true }, plain), false);
    assert.deepStrictEqual(calls, []);
});

test('焦點在輸入框、文字區、下拉選單、可編輯元素：不攔截', () => {
    calls.length = 0;
    assert.strictEqual(key({ key: 'z' }, input), false);
    assert.strictEqual(key({ key: 'y' }, input), false);
    assert.strictEqual(key({ key: 'z' }, { closest: () => null, isContentEditable: true }), false);
    assert.deepStrictEqual(calls, []);
});

test('編輯視窗開著：不作用', () => {
    calls.length = 0;
    for (const id of ['item-edit-modal', 'info-edit-modal']) {
        els[id].classList.remove('hidden');
        assert.strictEqual(key({ key: 'z' }, plain), false);
        els[id].classList.add('hidden');
    }
    assert.deepStrictEqual(calls, []);
});

test('keydown 監聽器有註冊在 document 上', () => {
    assert.ok((listeners.keydown || []).includes(handleEditShortcut));
});

test('離開編輯模式：復原、重做、新增項目收起，提示回「進入編輯模式」，快捷鍵不作用', () => {
    voyaEditor.toggleEditMode(false, false);
    assert.deepStrictEqual(visible(), ['btn-toggle-edit-mode']);
    assert.strictEqual(els['edit-mode-toggle'].checked, false);
    assert.strictEqual(els['btn-toggle-edit-mode'].getAttribute('data-tooltip'), '進入編輯模式');
    calls.length = 0;
    assert.strictEqual(key({ key: 'z' }, plain), false);
    assert.deepStrictEqual(calls, []);
});

console.log(`\n結果：${passed} 通過，${failed} 失敗`);
if (failed > 0) process.exit(1);
