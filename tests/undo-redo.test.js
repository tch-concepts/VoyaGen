import assert from 'assert';

// store.js 的 updateButtonState 會找復原、重做按鈕；用假的 document 記下 disabled 狀態。
const buttons = { 'btn-undo-toolbar': { disabled: null }, 'btn-redo-toolbar': { disabled: null } };
Object.defineProperty(globalThis, 'document', { value: { getElementById: id => buttons[id] || null }, configurable: true, writable: true });

const { undoHistory } = await import('../src/services/store.js');

console.log('測試復原／重做紀錄 (undoHistory)...\n');

let passed = 0;
let failed = 0;
function test(name, fn) {
    try {
        undoHistory.clear();
        fn();
        console.log(`✅ [PASS] ${name}`);
        passed++;
    } catch (e) {
        console.error(`❌ [FAIL] ${name}\n   ${e.message}\n`);
        failed++;
    }
}

// 模擬編輯器：開啟行程時 setBaseline；每次修改後 push 修改後的狀態
const state = n => ({ n });
function open(n = 0) { undoHistory.clear(); undoHistory.setBaseline(state(n)); }
function edit(n) { undoHistory.push(state(n)); }
const undo = () => { const s = undoHistory.popPrevious(); undoHistory.updateButtonState(); return s; };
const redo = () => { const s = undoHistory.popNext(); undoHistory.updateButtonState(); return s; };

test('改三次 -> 復原兩次 -> 重做一次：狀態正確', () => {
    open(0); edit(1); edit(2); edit(3);
    assert.deepStrictEqual(undo(), state(2));
    assert.deepStrictEqual(undo(), state(1));
    assert.deepStrictEqual(redo(), state(2));
    assert.deepStrictEqual(undoHistory.baseline, state(2));
    assert.deepStrictEqual(undo(), state(1));
    assert.deepStrictEqual(undo(), state(0));
    assert.strictEqual(undo(), null);
    assert.deepStrictEqual(redo(), state(1));
    assert.deepStrictEqual(redo(), state(2));
    assert.deepStrictEqual(redo(), state(3));
    assert.strictEqual(redo(), null);
});

test('復原後再改：重做紀錄清空', () => {
    open(0); edit(1); edit(2);
    undo();
    assert.strictEqual(buttons['btn-redo-toolbar'].disabled, false);
    edit(9);
    assert.strictEqual(buttons['btn-redo-toolbar'].disabled, true);
    assert.strictEqual(redo(), null);
    assert.deepStrictEqual(undo(), state(1));
});

test('clear 後復原與重做紀錄都空', () => {
    open(0); edit(1); edit(2);
    undo();
    undoHistory.clear();
    assert.strictEqual(undo(), null);
    assert.strictEqual(redo(), null);
    assert.strictEqual(undoHistory.baseline, null);
    assert.strictEqual(buttons['btn-undo-toolbar'].disabled, true);
    assert.strictEqual(buttons['btn-redo-toolbar'].disabled, true);
});

test('按鈕 disabled 狀態跟著紀錄走', () => {
    open(0);
    undoHistory.updateButtonState();
    assert.strictEqual(buttons['btn-undo-toolbar'].disabled, true);
    assert.strictEqual(buttons['btn-redo-toolbar'].disabled, true);
    edit(1);
    assert.strictEqual(buttons['btn-undo-toolbar'].disabled, false);
    undo();
    assert.strictEqual(buttons['btn-undo-toolbar'].disabled, true);
    assert.strictEqual(buttons['btn-redo-toolbar'].disabled, false);
    redo();
    assert.strictEqual(buttons['btn-undo-toolbar'].disabled, false);
    assert.strictEqual(buttons['btn-redo-toolbar'].disabled, true);
});

test('上限 20 步：復原與重做都只留最近 20 份', () => {
    open(0);
    for (let i = 1; i <= 25; i++) edit(i);
    let count = 0;
    let last = null;
    for (let s = undo(); s; s = undo()) { count++; last = s; }
    assert.strictEqual(count, 20);
    assert.deepStrictEqual(last, state(5));
    let redone = 0;
    for (let s = redo(); s; s = redo()) redone++;
    assert.strictEqual(redone, 20);
    assert.deepStrictEqual(undoHistory.baseline, state(25));
});

test('重做取出的狀態是獨立複本，改它不會動到紀錄', () => {
    open(0); edit({ list: [1] });
    const back = undo();
    const again = redo();
    again.n.list.push(2);
    assert.deepStrictEqual(undoHistory.baseline, { n: { list: [1] } });
    assert.deepStrictEqual(back, state(0));
});

console.log(`\n結果：${passed} 通過，${failed} 失敗`);
if (failed > 0) process.exit(1);
