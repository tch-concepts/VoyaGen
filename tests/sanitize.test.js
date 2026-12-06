import '../src/sanitize.js';
import '../src/templates.js';
import assert from 'assert';
import fs from 'fs';

const { voyaSafe, renderItemHtml, renderSplitHtml } = globalThis;

// templates.js 會讀 window.voyaEditor / window.getItineraryData，這裡模擬「編輯模式開啟」
globalThis.window = {
    voyaEditor: { isEditMode: () => true },
    getItineraryData: () => ({ days: [{ day_number: 1 }, { day_number: 2 }] })
};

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

const okTrip = () => ({ meta: { title: 'Trip' }, days: [{ day_number: 1, timeline: [] }] });

test('validateItineraryData：合格的行程通過 (含範本 itinerary.json)', () => {
    assert.strictEqual(voyaSafe.validateItineraryData(okTrip()), '');
    const tpl = JSON.parse(fs.readFileSync(new URL('../templates/itinerary.json', import.meta.url), 'utf-8'));
    assert.strictEqual(voyaSafe.validateItineraryData(tpl), '');
});

test('validateItineraryData：day_number 必須是正整數', () => {
    for (const bad of ['1', '1);alert(1)', 0, -2, 1.5, 9007199254740992, null, undefined]) {
        const t = okTrip(); t.days[0].day_number = bad;
        const msg = voyaSafe.validateItineraryData(t);
        assert.ok(msg.includes('days[0].day_number'), `應拒絕並指出欄位: ${String(bad)} -> ${msg}`);
    }
});

test('validateItineraryData：拒絕錯的結構並指出欄位', () => {
    const cases = [
        [(t) => { t.meta.title = { x: 1 }; }, 'meta.title'],
        [(t) => { delete t.meta.title; }, 'meta.title'],
        [(t) => { delete t.meta; }, 'meta'],
        [(t) => { t.meta.theme = 5; }, 'meta.theme'],
        [(t) => { delete t.days; }, 'days'],
        [(t) => { t.days = []; }, 'days'],
        [(t) => { t.days = 'x'; }, 'days'],
        [(t) => { t.days = [null]; }, 'days[0]'],
        [(t) => { delete t.days[0].timeline; }, 'days[0].timeline'],
        [(t) => { t.days[0].timeline = 'x'; }, 'days[0].timeline'],
        [(t) => { t.days[0].timeline = ['x']; }, 'days[0].timeline[0]'],
        [(t) => { t.days[0].timeline = [{ bullets: 'x' }]; }, 'days[0].timeline[0].bullets'],
        [(t) => { t.days[0].timeline = [{ notes: ['x'] }]; }, 'days[0].timeline[0].notes[0]'],
        [(t) => { t.days[0].timeline = [{ type: 'split', tracks: 'x' }]; }, 'days[0].timeline[0].tracks'],
        [(t) => { t.days[0].timeline = [{ type: 'split', tracks: [{ items: 'x' }] }]; }, 'days[0].timeline[0].tracks[0].items'],
        [(t) => { t.days[0].timeline = [{ type: 'split', tracks: [{ items: [{ bullets: 1 }] }] }]; }, 'days[0].timeline[0].tracks[0].items[0].bullets'],
        [(t) => { t.days[0].date_label = { x: 1 }; }, 'days[0].date_label'],
        [(t) => { t.days[0].day_title = ['x']; }, 'days[0].day_title'],
        [(t) => { t.meta.last_updated = new Date(); }, 'meta.last_updated'],
        [(t) => { t.meta.theme = { primary: 1 }; }, 'meta.theme.primary'],
        [(t) => { t.days[0].timeline = [{ title: { x: 1 } }]; }, 'days[0].timeline[0].title'],
        [(t) => { t.days[0].timeline = [{ time: true }]; }, 'days[0].timeline[0].time'],
        [(t) => { t.days[0].timeline = [{ bullets: [{}] }]; }, 'days[0].timeline[0].bullets[0]'],
        [(t) => { t.days[0].timeline = [{ notes: [{ content: [] }] }]; }, 'days[0].timeline[0].notes[0].content'],
        [(t) => { t.days[0].timeline = [{ type: 'split', tracks: [{ track_name: {} }] }]; }, 'days[0].timeline[0].tracks[0].track_name']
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
        time: XSS,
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

test('renderItemHtml / renderSplitHtml：非 Font Awesome 的圖示改用預設圖示', () => {
    const note = renderItemHtml({ title: 't', notes: [{ title: 'n', content: 'c', icon: 'hidden' }] });
    assert.ok(note.includes('<i class="fa-solid fa-lightbulb'), note);
    assert.ok(!/class="hidden/.test(note), note);
    const split = renderSplitHtml({ type: 'split', tracks: [{ track_name: 'A', icon: 'hidden', items: [] }] });
    assert.ok(split.includes('<i class="fa-solid fa-star mr-1.5"></i>'), split);
});

test('renderItemHtml：dayNum 不是整數時不產生編輯列 (不進事件程式)', () => {
    const html = renderItemHtml({ title: 't' }, '', '1);alert(1);//', 0);
    assert.ok(!html.includes('alert(1)'), html);
    assert.ok(!html.includes('voyaEditor'), html);
});

test('renderItemHtml：dayNum 是整數時才有編輯事件，且只含數字', () => {
    const html = renderItemHtml({ title: 't' }, '', 2, 1);
    assert.ok(html.includes('voyaEditor.openItemEditModal(2, 1)'));
});

test('renderItemHtml：color_theme 不合格時回到預設樣式', () => {
    const html = renderItemHtml({ title: 't' }, 'rose" onmouseover="x', 1, 0);
    assert.ok(!html.includes('onmouseover'), html);
    assert.ok(html.includes('timeline-item-theme'));
});

test('renderSplitHtml：路線名稱、圖示、顏色、說明都不會變成標籤', () => {
    const html = renderSplitHtml({
        type: 'split',
        time: XSS,
        title: XSS,
        converge_note: XSS,
        tracks: [{
            track_name: XSS,
            color_theme: 'rose" onmouseover="alert(1)',
            icon: 'x" onclick="alert(1)',
            items: [{ title: XSS, description: XSS, map_link: 'javascript:alert(1)' }]
        }]
    });
    assert.ok(!html.includes('<img'), html);
    assert.ok(!html.includes('onmouseover'), html);
    assert.ok(!html.includes('onclick="alert'), html);
    assert.ok(!html.includes('javascript:'), html);
});

if (failed > 0) {
    console.error(`\n❌ ${failed} 個測試案例未通過。`);
    process.exit(1);
} else {
    console.log(`\n🎉 通過所有 ${passed} 個單元測試！`);
    process.exit(0);
}
