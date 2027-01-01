import assert from 'assert';
import fs from 'fs';

// 假的瀏覽器環境：只做到編輯器會碰的元素 (四顆編輯按鈕、兩個視窗)，驗證收合／展開與快捷鍵。
function setGlobal(name, value) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
function fakeEl(hidden = true, initial = []) {
    const classes = new Set(hidden ? ['hidden', ...initial] : initial);
    const attrs = {};
    const icon = { className: '' };
    return {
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
    'viewer-toolbar': fakeEl(false, ['translate-x-full']),
    'viewer-toolbar-panel': fakeEl(false),
    'btn-toggle-edit-mode': fakeEl(true),
    'btn-undo-toolbar': fakeEl(),
    'btn-redo-toolbar': fakeEl(),
    'btn-trip-info-toolbar': fakeEl(),
    'item-edit-modal': fakeEl(),
    'info-edit-modal': fakeEl()
};
els['viewer-toolbar-panel'].setAttribute('inert', '');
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

const editIds = ['btn-toggle-edit-mode', 'btn-undo-toolbar', 'btn-redo-toolbar', 'btn-trip-info-toolbar'];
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

// index.html：面板內的按鈕只有圖示、沒有文字
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const tagOf = id => html.match(new RegExp('<[a-z]+ id="' + id + '"[^>]*>'))[0];
const panel = html.slice(html.indexOf('id="viewer-toolbar-panel"'), html.indexOf('</div>', html.indexOf('id="viewer-toolbar-panel"')));

test('面板內是三顆圖示按鈕，都只有圖示沒有文字 (另有存檔狀態文字)', () => {
    // 存檔狀態 (#save-status) 是文字按鈕，不算圖示按鈕
    const buttons = [...panel.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].filter(m => !m[0].includes('id="save-status"'));
    assert.strictEqual(buttons.length, 3);
    for (const [, inner] of buttons) assert.strictEqual(inner.replace(/<i [^>]*><\/i>/g, '').trim(), '');
    assert.ok(panel.includes('data-tooltip="重做 (Redo)"') && panel.includes('fa-rotate-right'));
});

test('側欄結構：固定在右緣、垂直置中、z-40、收起時移出畫面、有動畫與減少動態設定、面板預設 inert', () => {
    const bar = tagOf('viewer-toolbar');
    for (const c of ['fixed', 'right-0', 'top-1/2', '-translate-y-1/2', 'translate-x-full', 'z-40', 'transition-transform', 'duration-300', 'ease-in-out', 'motion-reduce:transition-none']) assert.ok(bar.includes(c), c);
    assert.ok(!bar.includes(':has('));
    assert.ok(/ inert[ >]/.test(tagOf('viewer-toolbar-panel')));
    const handle = tagOf('btn-toggle-edit-mode');
    // 把手一半疊在面板上 (-left-4，寬 w-8)，用主題按鈕色 (viewer-toolbar-handle)；面板按鈕比把手大
    for (const c of ['viewer-toolbar-handle', 'rounded-full', 'absolute', '-left-4', 'top-1/2', 'w-8', 'h-8', 'hidden']) assert.ok(handle.includes(c), c);
    assert.ok(html.includes('fa-chevron-left') && !/ (onclick|onchange)=/.test(html.slice(html.indexOf('id="viewer-toolbar"'), html.indexOf('id="viewer-toolbar"') + 3000)));
});

test('非可寫行程：沒有把手，按切換也打不開', () => {
    setItineraryData({ days: [] });
    setWritableFileId(null);
    voyaRender.checkPermissionsAndToggleUI();
    assert.ok(els['btn-toggle-edit-mode'].classList.contains('hidden'));
    voyaEditor.toggleEditMode(true, false);
    assert.ok(!voyaEditor.isEditMode());
    assert.ok(els['viewer-toolbar'].classList.contains('translate-x-full'));
});

test('可寫行程：有把手，圖示 chevron-left，面板 inert', () => {
    setItineraryData({ days: [] });
    setWritableFileId('file-1');
    voyaRender.checkPermissionsAndToggleUI();
    assert.ok(!els['btn-toggle-edit-mode'].classList.contains('hidden'));
    assert.ok(els['viewer-toolbar-panel'].hasAttribute('inert'));
});

test('收合時只有切換鈕', () => {
    assert.deepStrictEqual(visible(), ['btn-toggle-edit-mode']);
});

test('不是編輯模式：Ctrl+Z / Ctrl+Y 不作用、不攔截', () => {
    assert.strictEqual(key({ key: 'z' }, plain), false);
    assert.strictEqual(key({ key: 'y' }, plain), false);
    assert.deepStrictEqual(calls, []);
});

test('進入編輯模式：展開為四顆按鈕、提示為「離開編輯模式」', () => {
    voyaEditor.toggleEditMode(true, false);
    assert.deepStrictEqual(visible(), editIds);
    assert.strictEqual(els['btn-toggle-edit-mode'].getAttribute('data-tooltip'), '離開編輯模式');
    assert.ok(!els['viewer-toolbar'].classList.contains('translate-x-full'));
    assert.ok(!els['viewer-toolbar-panel'].hasAttribute('inert'));
    assert.strictEqual(els['btn-toggle-edit-mode'].icon.className, 'fa-solid fa-chevron-right');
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

test('離開編輯模式：收合回只有切換鈕，快捷鍵不作用', () => {
    voyaEditor.toggleEditMode(false, false);
    assert.deepStrictEqual(visible(), ['btn-toggle-edit-mode']);
    assert.ok(els['viewer-toolbar'].classList.contains('translate-x-full'));
    assert.ok(els['viewer-toolbar-panel'].hasAttribute('inert'));
    assert.strictEqual(els['btn-toggle-edit-mode'].icon.className, 'fa-solid fa-chevron-left');
    assert.strictEqual(els['btn-toggle-edit-mode'].getAttribute('data-tooltip'), '手動編輯模式');
    calls.length = 0;
    assert.strictEqual(key({ key: 'z' }, plain), false);
    assert.deepStrictEqual(calls, []);
});

console.log(`\n結果：${passed} 通過，${failed} 失敗`);
if (failed > 0) process.exit(1);
