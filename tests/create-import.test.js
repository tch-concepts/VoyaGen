// 新增行程視窗、匯入視窗、按鈕顯示規則 (假的瀏覽器)。
import assert from 'assert';
import fs from 'fs';

function setGlobal(name, value) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
function fakeEl(id, hidden = false) {
    const classes = new Set(hidden ? ['hidden'] : []);
    const el = {
        id, value: '', textContent: '', disabled: false, children: [], style: {}, className: '',
        classList: {
            add: (...c) => c.forEach(x => classes.add(x)), remove: (...c) => c.forEach(x => classes.delete(x)),
            toggle: (c, f) => { if (f === undefined ? !classes.has(c) : f) classes.add(c); else classes.delete(c); },
            contains: c => classes.has(c)
        },
        appendChild(child) { el.children.push(child); return child; },
        removeChild() {}, remove() {}, setAttribute() {}, removeAttribute() {}, select() {},
        querySelector: (sel) => (sel === 'span' ? el.children[1] || null : null), querySelectorAll: () => []
    };
    return el;
}
const els = {};
['create-trip-modal', 'import-modal'].forEach(id => { els[id] = fakeEl(id, true); });
['modal-create-title', 'modal-create-start-date', 'modal-create-days', 'modal-create-theme', 'modal-create-theme-swatch',
    'btn-create-trip-submit', 'modal-import-text', 'btn-import-submit', 'toast-container', 'local-file-input', 'modal-import-file-names', 'btn-import-clear-file'].forEach(id => { els[id] = fakeEl(id); });
els['dashboard-import-btn'] = fakeEl('dashboard-import-btn', true);
els['dashboard-create-btn'] = fakeEl('dashboard-create-btn', true);
els['modal-create-theme'].appendChild = function (child) { this.children.push(child); return child; };
Object.defineProperty(els['modal-create-theme'], 'textContent', { get() { return ''; }, set() { this.children = []; }, configurable: true });

const hrefHash = { hash: '' };
setGlobal('window', globalThis);
setGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
setGlobal('document', {
    getElementById: id => els[id] || null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {},
    createElement: () => fakeEl('new'), body: fakeEl('body'), documentElement: { style: { setProperty() {} } }, title: '',
    execCommand: () => true
});
setGlobal('location', { origin: 'http://localhost', pathname: '/index.html', search: '', get hash() { return hrefHash.hash; }, set hash(v) { hrefHash.hash = v; } });
setGlobal('addEventListener', () => {});
setGlobal('setInterval', () => 0);

const { voyaAuth } = await import('../src/services/auth.js');
const { voyaDrive } = await import('../src/services/drive.js');
const { voyaRender } = await import('../src/views/trip/trip.js');
const create = await import('../src/views/create.js');
const imp = await import('../src/views/import.js');
const { updateDashboardButtons } = await import('../src/views/library.js');
const { navigateTo } = await import('../src/router.js');
const { AI_PROMPT } = await import('../src/data/ai-prompt.js');

voyaAuth.isLoggedIn = () => true;
voyaAuth.toastLoginNeeded = () => {};

const toasts = () => els['toast-container'].children.map(t => t.children[1].textContent);
const clearToasts = () => { els['toast-container'].children = []; };
const isOpen = (id) => !els[id].classList.contains('hidden');
const flush = () => new Promise(r => setTimeout(r, 0));
let saved = [];
let opened = [];
let saveImpl = async (data) => { saved.push(data); return { fileId: 'NEW1', directUrl: 'https://docs.google.com/uc?export=download&id=NEW1' }; };
voyaDrive.saveItineraryToDrive = (data) => saveImpl(data);
voyaRender.openSavedItinerary = (url, options) => { opened.push([url, options]); };

console.log('🔍 測試新增行程與匯入視窗...\n');

let passed = 0;
let failed = 0;
async function test(name, fn) {
    try {
        saved = []; opened = []; clearToasts();
        saveImpl = async (data) => { saved.push(data); return { fileId: 'NEW1', directUrl: 'https://docs.google.com/uc?export=download&id=NEW1' }; };
        await fn();
        console.log(`✅ [PASS] ${name}`);
        passed++;
    } catch (e) {
        console.error(`❌ [FAIL] ${name}\n   ${e.message}\n`);
        failed++;
    }
}

await test('按鈕顯示規則：登入才顯示「匯入」與「新增行程」，沒登入都不顯示', () => {
    updateDashboardButtons(true);
    assert.ok(!els['dashboard-import-btn'].classList.contains('hidden') && !els['dashboard-create-btn'].classList.contains('hidden'));
    updateDashboardButtons(false);
    assert.ok(els['dashboard-import-btn'].classList.contains('hidden') && els['dashboard-create-btn'].classList.contains('hidden'));
});

await test('index.html：沒有 AI 旅遊規劃師、沒有 generator 按鈕；字句正確', () => {
    const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const lib = fs.readFileSync(new URL('../src/views/library.js', import.meta.url), 'utf8');
    assert.ok(!html.includes('AI 旅遊規劃師') && !html.includes('data-target="generator"') && !html.includes('開始 AI 行程規劃'));
    assert.ok(!lib.includes('建立第一個行程') && !lib.includes('data-target="generator"'));
    assert.ok(lib.includes('您在 Google Drive 的 VoyaGen_Itineraries 資料夾中尚無行程。'));
    assert.ok(html.includes('前往行程庫') && !html.includes('前往我的行程庫</button>') && !html.includes('匯入 YAML 行程'));
    for (const s of ['新增行程', '匯入行程', '複製給 AI 的說明', 'placeholder="將 AI 回覆的內容貼在這裡"', '貼上行程內容或', '選擇檔案',
        '請將說明複製給 AI，並附上您的行程文字，再將 AI 回覆的內容貼到下方。']) assert.ok(html.includes(s), s);
    assert.ok(/id="dashboard-create-btn" data-action="open-create-modal"/.test(html));
    assert.ok(/id="dashboard-import-btn" data-action="open-import-modal"/.test(html));
    assert.ok(!/ on[a-z]+="/.test(html.slice(html.indexOf('id="create-trip-modal"'), html.indexOf('id="day-edit-modal"'))));
});

await test('舊的 #generator 路由導向行程庫', () => {
    navigateTo('generator');
    assert.strictEqual(hrefHash.hash, 'dashboard');
});

await test('新增行程視窗：預設值 (標題空、3 天、經典)；六種主題', () => {
    create.openCreateModal();
    assert.ok(isOpen('create-trip-modal'));
    assert.strictEqual(els['modal-create-title'].value, '');
    assert.strictEqual(els['modal-create-days'].value, '3');
    assert.strictEqual(els['modal-create-theme'].value, 'classic');
    assert.strictEqual(els['modal-create-theme'].children.length, 6);
    assert.strictEqual(els['btn-create-trip-submit'].textContent, '建立');
});

await test('新增行程：標題空白也能建立，標題用「未命名行程」', async () => {
    create.openCreateModal();
    els['modal-create-title'].value = '   ';
    await create.saveCreateModal();
    assert.deepStrictEqual(toasts(), []);
    assert.strictEqual(saved.length, 1);
    assert.strictEqual(saved[0].meta.title, '未命名行程');
    assert.ok(!isOpen('create-trip-modal'));
});

await test('新增行程：天數不合 (0、61、空白、小數) 顯示「天數須介於 1 至 60 天」', async () => {
    for (const bad of ['0', '61', '', '2.5', 'abc']) {
        clearToasts();
        create.openCreateModal();
        els['modal-create-title'].value = '東京';
        els['modal-create-days'].value = bad;
        await create.saveCreateModal();
        assert.deepStrictEqual(toasts(), ['天數須介於 1 至 60 天'], bad);
    }
    assert.strictEqual(saved.length, 0);
});

await test('新增行程：天數邊界 1 與 60 可以建立', async () => {
    for (const ok of ['1', '60']) {
        create.openCreateModal();
        els['modal-create-title'].value = '東京';
        els['modal-create-days'].value = ok;
        await create.saveCreateModal();
    }
    assert.deepStrictEqual(saved.map(d => d.days.length), [1, 60]);
});

await test('新增行程：建立內容、打開新檔並進入編輯模式、關窗', async () => {
    create.openCreateModal();
    els['modal-create-title'].value = ' 東京之旅 ';
    els['modal-create-start-date'].value = '2027-03-20';
    els['modal-create-days'].value = '4';
    els['modal-create-theme'].value = 'food';
    await create.saveCreateModal();
    assert.strictEqual(saved.length, 1);
    assert.deepStrictEqual(saved[0], {
        version: 1,
        meta: { title: '東京之旅', start_date: '2027-03-20', theme: 'food' },
        days: Array.from({ length: 4 }, () => ({ day_title: '新的一天', timeline: [] }))
    });
    assert.deepStrictEqual(opened, [['https://docs.google.com/uc?export=download&id=NEW1', { edit: true }]]);
    assert.ok(!isOpen('create-trip-modal'));
    assert.strictEqual(els['btn-create-trip-submit'].disabled, false);
});

await test('新增行程：沒填出發日期就不寫 start_date；建立中按鈕顯示「儲存中」且不能重複送出', async () => {
    create.openCreateModal();
    els['modal-create-title'].value = 'T';
    let release;
    saveImpl = (data) => new Promise(resolve => { saved.push(data); release = () => resolve({ directUrl: 'u' }); });
    const p1 = create.saveCreateModal();
    assert.strictEqual(els['btn-create-trip-submit'].textContent, '儲存中');
    assert.strictEqual(els['btn-create-trip-submit'].disabled, true);
    await create.saveCreateModal(); // 第二次按：不做事
    assert.strictEqual(saved.length, 1);
    release();
    await p1;
    assert.ok(!('start_date' in saved[0].meta));
    assert.strictEqual(els['btn-create-trip-submit'].textContent, '建立');
});

await test('新增行程：建立失敗顯示錯誤，視窗不關，按鈕恢復', async () => {
    create.openCreateModal();
    els['modal-create-title'].value = 'T';
    saveImpl = async () => { throw new Error('儲存檔案失敗: 500'); };
    await create.saveCreateModal();
    assert.deepStrictEqual(toasts(), ['儲存檔案失敗: 500。']);
    assert.ok(isOpen('create-trip-modal'));
    assert.strictEqual(els['btn-create-trip-submit'].disabled, false);
    assert.strictEqual(opened.length, 0);
});

const GOOD = 'version: 1\nmeta:\n  title: "貼上的行程"\ndays:\n  - day_title: "第一天"\n    timeline:\n      - type: activity\n        title: "A"\n        duration: 60';

await test('匯入：複製給 AI 的說明，內容是全文，提示「已複製」', async () => {
    let written = null;
    setGlobal('navigator', { clipboard: { writeText: async (t) => { written = t; } } });
    assert.strictEqual(await imp.copyAiPrompt(), true);
    assert.strictEqual(written, AI_PROMPT);
    assert.deepStrictEqual(toasts(), ['已複製']);
});

await test('匯入：剪貼簿不能用時改用備用方式複製', async () => {
    setGlobal('navigator', { clipboard: { writeText: async () => { throw new Error('denied'); } } });
    assert.strictEqual(await imp.copyAiPrompt(), true);
    assert.deepStrictEqual(toasts(), ['已複製']);
});

await test('匯入：兩種複製方式都失敗：顯示「無法複製，請再試一次。」', async () => {
    setGlobal('navigator', { clipboard: { writeText: async () => { throw new Error('denied'); } } });
    const realExec = document.execCommand;
    document.execCommand = () => false;
    assert.strictEqual(await imp.copyAiPrompt(), false);
    document.execCommand = realExec;
    assert.deepStrictEqual(toasts(), ['無法複製，請再試一次。']);
});

await test('匯入：貼上前後有說明文字與 ``` 的內容，建立新檔並打開 (編輯模式)', async () => {
    imp.openImportModal();
    assert.ok(isOpen('import-modal'));
    els['modal-import-text'].value = `好的：\n\`\`\`yaml\n${GOOD}\n\`\`\`\n祝順利`;
    await imp.submitPastedText();
    assert.strictEqual(saved.length, 1);
    assert.strictEqual(saved[0].meta.title, '貼上的行程');
    assert.deepStrictEqual(opened[0][1], { edit: true });
    assert.ok(!isOpen('import-modal'));
});

await test('匯入：格式不正確顯示「內容格式不正確：第 N 行，欄位 X。」，不建立、不關窗', async () => {
    imp.openImportModal();
    els['modal-import-text'].value = GOOD.replace('duration: 60', 'duration: -5');
    await imp.submitPastedText();
    assert.deepStrictEqual(toasts(), ['內容格式不正確：第 9 行，欄位 days[0].timeline[0].duration。']);
    assert.strictEqual(saved.length, 0);
    assert.ok(isOpen('import-modal'));
});

// 假的檔案欄位：value 設成空字串就清掉選好的檔案 (和真的瀏覽器一樣)
const pick = (files) => {
    const input = els['local-file-input'];
    input.files = files;
    Object.defineProperty(input, 'value', { get: () => (input.files.length ? 'C:\\fakepath\\x' : ''), set: (v) => { if (v === '') input.files = []; }, configurable: true });
    return input;
};
const shown = (id) => !els[id].classList.contains('hidden');

await test('匯入視窗版面：說明 -> 複製給 AI 的說明 -> 「貼上行程內容或」+ 選擇檔案 -> 文字框 -> 取消、建立；沒有單獨一行的「或」', () => {
    const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const m = html.slice(html.indexOf('id="import-modal"'), html.indexOf('id="day-edit-modal"'));
    const order = ['請將說明複製給 AI', 'copy-ai-prompt', '貼上行程內容或', 'import-pick-file', 'modal-import-file-names', 'import-clear-file', 'modal-import-text', 'close-import-modal" class="px-4', 'btn-import-submit'].map(s => m.indexOf(s));
    assert.ok(order.every(i => i >= 0), order.join());
    assert.strictEqual(order.join(), [...order].sort((a, b) => a - b).join());
    assert.ok(!m.includes('>或</p>'));
});

await test('匯入：選好檔案後顯示檔名 (多個用「、」分開) 與 ✕，文字框停用；按 ✕ 取消選擇並恢復文字框', () => {
    imp.openImportModal();
    assert.ok(!shown('modal-import-file-names') && !shown('btn-import-clear-file') && els['modal-import-text'].disabled === false);
    pick([{ name: 'a.yaml' }, { name: 'b.json' }]);
    imp.refreshImportFiles();
    assert.strictEqual(els['modal-import-file-names'].textContent, 'a.yaml、b.json');
    assert.ok(shown('modal-import-file-names') && shown('btn-import-clear-file'));
    assert.strictEqual(els['modal-import-text'].disabled, true);
    imp.clearImportFiles();
    assert.ok(!shown('modal-import-file-names') && !shown('btn-import-clear-file'));
    assert.strictEqual(els['modal-import-text'].disabled, false);
    assert.strictEqual(els['local-file-input'].files.length, 0);
});

await test('匯入：按「建立」時有檔案就用檔案 (不看文字框)，建立後打開；沒有檔案就用文字框', async () => {
    imp.openImportModal();
    els['modal-import-text'].value = GOOD.replace('貼上的行程', '文字框的行程');
    pick([{ name: 'a.yaml', text: async () => GOOD }]);
    imp.refreshImportFiles();
    await imp.submitImport();
    assert.deepStrictEqual(saved.map(d => d.meta.title), ['貼上的行程']);
    assert.strictEqual(els['local-file-input'].files.length, 0);
    assert.strictEqual(els['modal-import-text'].disabled, false);
    saved = [];
    imp.openImportModal();
    els['modal-import-text'].value = GOOD.replace('貼上的行程', '文字框的行程');
    await imp.submitImport();
    assert.deepStrictEqual(saved.map(d => d.meta.title), ['文字框的行程']);
});

await test('匯入：多檔按「建立」：各建一個，錯的跳過，完成後回行程庫 (不逐一打開)', async () => {
    imp.openImportModal();
    const files = [{ name: 'a.yaml', text: async () => GOOD }, { name: 'bad.yaml', text: async () => 'meta:\n  title: T' }, { name: 'c.yaml', text: async () => GOOD.replace('貼上的行程', 'C') }];
    pick(files);
    imp.refreshImportFiles();
    await imp.submitImport();
    assert.deepStrictEqual(saved.map(d => d.meta.title), ['貼上的行程', 'C']);
    assert.strictEqual(opened.length, 0);
    assert.ok(toasts().some(t => t.startsWith('無法匯入 bad.yaml')), toasts().join('|'));
});

await test('匯入：上傳單一檔案走同一套檢查，建立後打開', async () => {
    const file = { name: 'a.yaml', text: async () => GOOD };
    const input = { files: [file], value: 'x' };
    await imp.uploadLocalJsonFile(input);
    assert.strictEqual(saved.length, 1);
    assert.strictEqual(opened.length, 1);
    assert.strictEqual(input.value, '');
});

await test('匯入：上傳的檔案格式不對：顯示原本的「無法匯入 檔名：…」加格式訊息，不建立', async () => {
    const file = { name: 'bad.yaml', text: async () => 'meta:\n  title: T' };
    await imp.uploadLocalJsonFile({ files: [file], value: '' });
    assert.strictEqual(saved.length, 0);
    assert.ok(toasts().some(t => t.startsWith('無法匯入 bad.yaml：內容格式不正確：第 ')), toasts().join('|'));
});

await test('匯入：上傳多個檔案：每個都建立新檔，不逐一打開；JSON 也可以', async () => {
    const json = JSON.stringify({ version: 1, meta: { title: 'J' }, days: [{ day_title: 'D', timeline: [] }] });
    const files = [{ name: 'a.yaml', text: async () => GOOD }, { name: 'b.json', text: async () => json }];
    await imp.uploadLocalJsonFile({ files, value: '' });
    assert.deepStrictEqual(saved.map(d => d.meta.title), ['貼上的行程', 'J']);
    assert.strictEqual(opened.length, 0);
});

if (failed > 0) {
    console.error(`\n❌ ${failed} 個測試案例未通過。`);
    process.exit(1);
} else {
    console.log(`\n🎉 通過所有 ${passed} 個單元測試！`);
    process.exit(0);
}