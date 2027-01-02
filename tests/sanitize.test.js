import assert from 'assert';
import fs from 'fs';

// templates.js 會讀 voyaEditor.isEditMode() 和 render.js 的 getItineraryData()。
// 先設好假的瀏覽器環境 (任何元素都收得下)，再動態 import 真的模組，然後模擬「編輯模式開啟」並放入兩天的行程。
function setGlobal(name, value) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
function stubEl() {
    const props = {};
    const fn = () => stubEl();
    return new Proxy(fn, {
        get(_, p) {
            if (p === Symbol.toPrimitive) return () => '';
            if (p in props) return props[p];
            if (p === 'querySelectorAll') return () => [];
            if (p === 'classList') return { add() {}, remove() {}, toggle() {}, contains: () => false };
            if (p === 'dataset') return {};
            return stubEl();
        },
        set(_, p, v) { props[p] = v; return true; }
    });
}
const store = {};
setGlobal('window', globalThis);
setGlobal('localStorage', { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } });
setGlobal('document', { getElementById: () => stubEl(), querySelector: () => stubEl(), querySelectorAll: () => [], addEventListener() {}, createElement: () => stubEl(), body: stubEl(), documentElement: stubEl(), title: '' });
setGlobal('location', { origin: 'http://localhost', pathname: '/index.html', search: '', hash: '' });
setGlobal('addEventListener', () => {});
setGlobal('setInterval', () => 0); // auth.js 載入時會設定逾時檢查，測試不要被它擋住結束

const { voyaSafe } = await import('../src/ui/html.js');
const { renderItemHtml } = await import('../src/views/trip/timeline.js');
const { voyaEditor } = await import('../src/views/trip/editor.js');
const { renderItineraryData } = await import('../src/views/trip/trip.js');
voyaEditor.isEditMode = () => true;
renderItineraryData({ version: 1, meta: { title: 'T', start_date: '2027-03-20' }, days: [1, 2].map(n => ({ day_title: 'D' + n, timeline: [] })) });

console.log('🔍 測試 sanitize.js 與 templates.js 的顯示安全...\n');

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

// 把跳脫過的文字還原，用來確認「正常文字照原樣顯示」
const unescapeHtml = (s) => s
    .replace(/&#39;/g, "'").replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

const XSS = '"><img src=x onerror=alert(1)>';

test('endSentence：原因已有句尾標點就不加，否則補一個「。」，句中標點不動', () => {
    for (const end of ['。', '.', '！', '!', '？', '?', '...', '…']) {
        assert.strictEqual(voyaSafe.endSentence(`複製失敗：原因${end}`), `複製失敗：原因${end}`);
    }
    assert.strictEqual(voyaSafe.endSentence('複製失敗：HTTP 500'), '複製失敗：HTTP 500。');
    assert.strictEqual(voyaSafe.endSentence('無法匯入 a.yaml：第 1 行，格式錯誤'), '無法匯入 a.yaml：第 1 行，格式錯誤。');
    assert.strictEqual(voyaSafe.endSentence('a。b'), 'a。b。');
});

test('escapeHtml 跳脫 & < > " \'，並處理 null/undefined', () => {
    assert.strictEqual(voyaSafe.escapeHtml(XSS), '&quot;&gt;&lt;img src=x onerror=alert(1)&gt;');
    assert.strictEqual(voyaSafe.escapeHtml("a'b"), 'a&#39;b');
    assert.strictEqual(voyaSafe.escapeHtml(null), '');
    assert.strictEqual(voyaSafe.escapeHtml(undefined), '');
    assert.strictEqual(voyaSafe.escapeHtml(0), '0');
});

test('含引號和角括號的正常文字，跳脫後還原等於原文', () => {
    const samples = ['5 < 6 && 7 > 3', 'He said "hi" & left', "It's 5月<1日>", 'A&amp;B'];
    for (const s of samples) {
        assert.strictEqual(unescapeHtml(voyaSafe.escapeHtml(s)), s);
    }
});

test('safeHttpsUrl 只收 https://', () => {
    assert.strictEqual(voyaSafe.safeHttpsUrl('https://maps.google.com/?q=a'), 'https://maps.google.com/?q=a');
    for (const bad of ['javascript:alert(1)', 'http://a.com', 'data:text/html,<script>', '//a.com', 'ftp://a.com', '', null, undefined, 123, 'https://']) {
        assert.strictEqual(voyaSafe.safeHttpsUrl(bad), '', `應拒絕: ${bad}`);
    }
});

test('safeHttpsUrl 值裡的引號不能跳出屬性', () => {
    const out = voyaSafe.safeHttpsUrl('https://a.com/x" onmouseover="alert(1)');
    assert.ok(!out.includes('"'), out);
    assert.ok(!/\s/.test(out), out);
});

test('safeIconClass 只收 Font Awesome 的類名', () => {
    for (const ok of ['fa-solid fa-taxi', 'fa fa-star', 'fa-regular fa-clock', 'fa-brands fa-github', 'fa-solid fa-money-bill-transfer', '  fa-solid   fa-ticket ']) {
        assert.strictEqual(voyaSafe.safeIconClass(ok), ok.trim().split(/\s+/).join(' '), ok);
    }
    for (const bad of ['hidden', 'fa-solid hidden', 'fa-solid fa-Taxi', 'fa-solid fa_taxi', 'fa-', 'fa-solid fa--x', 'x" onclick="alert(1)', '<svg>', '', '   ', null, undefined, 3]) {
        assert.strictEqual(voyaSafe.safeIconClass(bad, 'fa-solid fa-star'), 'fa-solid fa-star', `應拒絕: ${String(bad)}`);
    }
});

test('safeColorTheme 只收 schema.json 列出的值', () => {
    for (const ok of ['amber', 'emerald', 'sky', 'indigo', 'rose']) assert.strictEqual(voyaSafe.safeColorTheme(ok), ok);
    assert.strictEqual(voyaSafe.safeColorTheme('rose" onmouseover="x'), '');
    assert.strictEqual(voyaSafe.safeColorTheme(''), '');
    assert.strictEqual(voyaSafe.safeColorTheme({}), '');
});

test('safeCssColor 只收有效的顏色寫法', () => {
    for (const ok of ['#fff', '#ffff', '#0284c7', '#0284c7cc', 'rgba(225, 29, 72, 0.4)', 'rgb(1,2,3)', 'rgb(100%, 0%, 50%)', 'hsl(10, 50%, 50%)', 'hsla(200, 50%, 50%, 0.5)']) {
        assert.strictEqual(voyaSafe.safeCssColor(ok), ok);
    }
    for (const bad of ['#12345', '#1234567', '#ggg', 'red', 'hello', 'rgb(256, 0, 0)', 'rgb(100%, 2, 3)', 'rgba(1, 2%, 3, 0.5)', 'rgb(1,2,3,0.5)', 'rgba(1,2,3)', 'rgba(1,2,3,2)', 'hsl(10, 50, 50)', 'hsl(400, 50%, 50%)',
        'red; background:url(https://evil)', 'url(https://evil)', 'var(--x)', 'expression(alert(1))', '', null, 5]) {
        assert.strictEqual(voyaSafe.safeCssColor(bad), '', `應拒絕: ${bad}`);
    }
});

test('toPositiveInt 只收正整數 (字串不行)', () => {
    assert.strictEqual(voyaSafe.toPositiveInt(3), 3);
    for (const bad of ['3', '1);alert(1)', 0, -1, 1.5, NaN, Infinity, null, undefined, [], {}]) {
        assert.strictEqual(voyaSafe.toPositiveInt(bad), null, `應拒絕: ${String(bad)}`);
    }
});

test('isValidDriveId 拒絕路徑與參數', () => {
    assert.ok(voyaSafe.isValidDriveId('1ABC123xyz_456-789'));
    for (const bad of ['abc/../../oauth2/v3/userinfo', 'abc?x=1', 'abc&id=2', '', 'a b c d e', null]) {
        assert.ok(!voyaSafe.isValidDriveId(bad), `應拒絕: ${bad}`);
    }
});

const okTrip = () => ({ version: 1, meta: { title: 'Trip', start_date: '2027-03-20' }, days: [{ day_title: 'D', timeline: [] }] });
const okItem = () => ({ type: 'activity', title: 'I', start_time: '09:00', end_time: '10:00' });

test('validateItineraryData：合格的行程通過 (含範本 itinerary.json)', () => {
    assert.strictEqual(voyaSafe.validateItineraryData(okTrip()), '');
    const tpl = JSON.parse(fs.readFileSync(new URL('../public/templates/itinerary.json', import.meta.url), 'utf-8'));
    assert.strictEqual(voyaSafe.validateItineraryData(tpl), '');
});

test('validateItineraryData：拒絕錯的結構並指出欄位', () => {
    const withItem = (props) => (t) => { t.days[0].timeline = [{ ...okItem(), ...props }]; };
    const cases = [
        [(t) => { t.meta.title = { x: 1 }; }, 'meta.title'],
        [(t) => { delete t.meta.title; }, 'meta.title'],
        [(t) => { delete t.meta; }, 'meta'],
        [(t) => { t.meta.theme = 5; }, 'meta.theme'],
        [(t) => { t.meta.theme = { primary: 'city' }; }, 'meta.theme'],
        [(t) => { t.meta.theme = 'rose'; }, 'meta.theme'],
        [(t) => { delete t.days; }, 'days'],
        [(t) => { t.days = []; }, 'days'],
        [(t) => { t.days = 'x'; }, 'days'],
        [(t) => { t.days = [null]; }, 'days[0]'],
        [(t) => { delete t.days[0].timeline; }, 'days[0].timeline'],
        [(t) => { t.days[0].timeline = 'x'; }, 'days[0].timeline'],
        [(t) => { t.days[0].timeline = ['x']; }, 'days[0].timeline[0]'],
        [withItem({ bullets: 'x' }), 'days[0].timeline[0].bullets'],
        [withItem({ notes: ['x'] }), 'days[0].timeline[0].notes[0]'],
        [(t) => { delete t.days[0].day_title; }, 'days[0].day_title'],
        [(t) => { t.days[0].day_title = ['x']; }, 'days[0].day_title'],
        [(t) => { t.meta.last_updated = new Date(); }, 'meta.last_updated'],
        [withItem({ title: { x: 1 } }), 'days[0].timeline[0].title'],
        [withItem({ type: 'milestone' }), 'days[0].timeline[0].type'],
        [withItem({ highlight: 'yes' }), 'days[0].timeline[0].highlight'],
        [withItem({ bullets: [{}] }), 'days[0].timeline[0].bullets[0]'],
        [withItem({ notes: [{ title: 't', content: [] }] }), 'days[0].timeline[0].notes[0].content']
    ];
    for (const [mutate, field] of cases) {
        const t = okTrip(); mutate(t);
        const msg = voyaSafe.validateItineraryData(t);
        assert.ok(msg.includes(field), `應指出 ${field}，實際: ${msg}`);
    }
    assert.notStrictEqual(voyaSafe.validateItineraryData(null), '');
    assert.notStrictEqual(voyaSafe.validateItineraryData([]), '');
});
test('renderItemHtml：所有文字欄位都不會變成標籤', () => {
    const html = renderItemHtml({
        type: 'activity',
        start_time: XSS,
        end_time: XSS,
        title: XSS,
        description: XSS,
        bullets: [XSS, '<script>alert(1)</script>'],
        notes: [{ title: XSS, content: XSS, icon: 'fa-solid fa-star' }],
        map_link: 'https://maps.google.com/?q=1'
    }, '', 1, 0);
    assert.ok(!html.includes('<img'), html);
    assert.ok(!html.includes('<script'), html);
    assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
});

test('renderItemHtml：時間三種狀態的顯示', () => {
    const full = renderItemHtml({ type: 'activity', title: 't', start_time: '09:00', end_time: '11:00' });
    assert.ok(full.includes('>09:00 - 11:00<'), full);
    const nextDay = renderItemHtml({ type: 'activity', title: 't', start_time: '23:30', end_time: '06:00' });
    assert.ok(nextDay.includes('>23:30 - 06:00 +1<'), nextDay);
    const point = renderItemHtml({ type: 'activity', title: 't', start_time: '08:30' });
    assert.ok(point.includes('>08:30<') && !point.includes('時間待定'), point);
    const pending = renderItemHtml({ type: 'activity', title: 't', duration: 120 });
    assert.ok(pending.includes('fa-solid fa-hourglass-half') && pending.includes('120 分鐘') && pending.includes('時間待定'), pending);
    const zero = renderItemHtml({ type: 'activity', title: 't', duration: 0 });
    assert.ok(zero.includes('時間待定') && !zero.includes('hourglass') && !zero.includes('分鐘'), zero);
    assert.ok(!/\d\d:\d\d/.test(pending), pending);
});

test('renderItemHtml：三種樣式；highlight 一律用重點樣式，重點交通不會被交通開關隱藏', () => {
    const plain = renderItemHtml({ type: 'activity', title: 't', duration: 30 });
    assert.ok(!plain.includes('milestone-highlight') && !plain.includes('timeline-item-transfer'), plain);
    const transfer = renderItemHtml({ type: 'transfer', title: 't', duration: 30 });
    assert.ok(transfer.includes('timeline-item-transfer') && transfer.includes('timeline-dot-transfer'), transfer);
    assert.ok(transfer.includes('transfer-muted') && !plain.includes('transfer-muted'), transfer);
    const hiAct = renderItemHtml({ type: 'activity', title: 't', duration: 30, highlight: true });
    assert.ok(hiAct.includes('milestone-highlight'), hiAct);
    const hiTransfer = renderItemHtml({ type: 'transfer', title: 't', duration: 30, highlight: true });
    assert.ok(hiTransfer.includes('milestone-highlight') && !hiTransfer.includes('timeline-item-transfer') && !hiTransfer.includes('transfer-muted'), hiTransfer);
});
test('renderItemHtml：map_link 非 https 不產生連結，引號不能跳出屬性', () => {
    const js = renderItemHtml({ title: 't', map_link: 'javascript:alert(1)' });
    assert.ok(!js.includes('javascript:') && !js.includes('<a '), js);
    const quote = renderItemHtml({ title: 't', map_link: 'https://a.com/x" onmouseover="alert(1)' });
    assert.ok(!/\sonmouseover=/.test(quote), quote);
});

test('renderItemHtml：備註圖示不能帶屬性', () => {
    const html = renderItemHtml({ title: 't', notes: [{ title: 'n', content: 'c', icon: 'x" onclick="alert(1)' }] });
    assert.ok(!html.includes('onclick="alert'), html);
});

test('renderItemHtml：非 Font Awesome 的圖示改用預設圖示', () => {
    const note = renderItemHtml({ title: 't', notes: [{ title: 'n', content: 'c', icon: 'hidden' }] });
    assert.ok(note.includes('<i class="fa-solid fa-lightbulb'), note);
    assert.ok(!/class="hidden/.test(note), note);
});

test('renderItemHtml：dayNum 不是整數時不產生編輯列 (不進事件程式)', () => {
    const html = renderItemHtml({ title: 't' }, '', '1);alert(1);//', 0);
    assert.ok(!html.includes('alert(1)'), html);
    assert.ok(!html.includes('voyaEditor'), html);
});

test('renderItemHtml：dayNum 是整數時才有編輯事件，且只含數字', () => {
    const html = renderItemHtml({ title: 't' }, '', 2, 1);
    assert.ok(!html.includes('open-item-edit') && !html.includes('edit-action-bar'), html); // 沒有「編輯」按鈕與橫條，點卡片就開視窗
    assert.ok(html.includes('data-action="move-item" data-day="2" data-index="1" data-direction="-1"'), html);
    assert.ok(html.includes('data-action="move-item" data-day="2" data-index="1" data-direction="1"'), html);
    assert.ok(html.includes('data-action="delete-item" data-day="2" data-index="1"'), html);
    assert.ok(html.includes('data-action="move-item-to-day" data-day="2" data-index="1"'), html);
});

test('renderItemHtml：編輯模式的卡片按鈕：左邊拖曳把手，右上依序是上移、下移、移至天數、刪除 (刪除最右、與其他按鈕留距離)', () => {
    const html = renderItemHtml({ title: 't' }, '', 1, 0);
    assert.ok(html.includes('fa-grip-vertical') && html.includes('cursor-grab'), html);
    const order = ['title="上移"', 'title="下移"', 'title="移至天數"', 'title="刪除"'].map(s => html.indexOf(s));
    assert.ok(order.every(i => i > 0) && order.join() === [...order].sort((a, b) => a - b).join(), order.join());
    assert.ok(/md:absolute md:top-2 md:right-2/.test(html) && /opacity-50 hover:opacity-100/.test(html), html);
    assert.ok(/md:ml-3[^>]*title="刪除"/.test(html), html);
    // 移至天數：圖示按鈕上疊一個透明的原生選單；第 1 天 (目前這天) 不能選，另一天可以選
    assert.ok(html.includes('fa-calendar-day') && html.includes('opacity-0'), html);
    assert.ok(html.includes('<option value="1" disabled>Day 1</option>') && html.includes('<option value="2" >Day 2</option>'), html);
});

test('renderItemHtml：非編輯模式完全不出現這些按鈕', () => {
    voyaEditor.isEditMode = () => false;
    try {
        const html = renderItemHtml({ title: 't' }, '', 1, 0);
        for (const s of ['fa-grip-vertical', 'move-item', 'delete-item', 'data-action', 'draggable', 'pr-32', 'select']) assert.ok(!html.includes(s), s);
    } finally { voyaEditor.isEditMode = () => true; }
});

test('renderItemHtml：編輯模式的項目用 data-action 標記拖曳，沒有任何行內事件屬性', () => {
    const html = renderItemHtml({ title: 't' }, '', 3, 2);
    assert.ok(html.includes('draggable="true" data-action="timeline-item" data-day="3" data-index="2"'), html);
    assert.ok(!/(^|[\s"'])on[a-z]{3,}\s*=/.test(html), html);
});

test('renderItemHtml：color_theme 不合格時回到預設樣式', () => {
    const html = renderItemHtml({ title: 't' }, 'rose" onmouseover="x', 1, 0);
    assert.ok(!html.includes('onmouseover'), html);
    assert.ok(html.includes('timeline-item-theme'));
});

test('actionAttrs：惡意值放進 data-* 會被跳脫，不會形成新屬性或標籤', () => {
    const attrs = voyaSafe.actionAttrs('share', { fileId: XSS });
    assert.ok(!attrs.includes('<'), attrs);
    assert.ok(!/data-file-id="[^"]*"[^>]*\sonerror=/.test(attrs), attrs);
    // 整段放進標籤後，剖析出來只有 data-action 與 data-file-id 兩個屬性
    const tagAttrs = [...`<button${attrs}>`.matchAll(/\s([a-z-]+)="[^"]*"/g)].map(m => m[1]);
    assert.deepStrictEqual(tagAttrs, ['data-action', 'data-file-id']);
    assert.ok(attrs.includes('data-file-id="&quot;&gt;&lt;img src=x onerror=alert(1)&gt;"'), attrs);
});

test('actionAttrs：駝峰參數轉成 data-連字號；名稱與參數鍵格式不對就拒絕', () => {
    assert.strictEqual(voyaSafe.actionAttrs('move-item', { day: 2, index: 0 }), ' data-action="move-item" data-day="2" data-index="0"');
    assert.strictEqual(voyaSafe.actionAttrs('x', { fileId: 'a' }), ' data-action="x" data-file-id="a"');
    assert.throws(() => voyaSafe.actionAttrs('a" onclick="x'));
    assert.throws(() => voyaSafe.actionAttrs('ok', { 'a b': 1 }));
    assert.throws(() => voyaSafe.actionAttrs('ok', { action: 'other' }));
});

if (failed > 0) {
    console.error(`\n❌ ${failed} 個測試案例未通過。`);
    process.exit(1);
} else {
    console.log(`\n🎉 通過所有 ${passed} 個單元測試！`);
    process.exit(0);
}
