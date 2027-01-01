// 新版行程檔格式 (version 1)：時間、日期、檢查規則、schema.json 與 validate.js 的一致性。
import assert from 'assert';
import fs from 'fs';
import Ajv from 'ajv';

const T = await import('../src/data/time.js');
const D = await import('../src/data/itinerary.js');
const { voyaYaml } = await import('../src/data/yaml.js');
const { validateItineraryData, VERSION_TOO_NEW_MSG, CURRENT_VERSION } = await import('../src/data/validate.js');

console.log('🔍 測試新版行程檔格式 (時間、日期、檢查規則)...\n');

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

// ---------- 日期 ----------
test('第 N 天日期 = start_date + (N-1) 天 (含跨月、跨年、閏年)', () => {
    assert.strictEqual(D.dayDateText('2027-03-20', 0), '2027-03-20');
    assert.strictEqual(D.dayDateText('2027-03-30', 3), '2027-04-02');
    assert.strictEqual(D.dayDateText('2026-12-30', 3), '2027-01-02');
    assert.strictEqual(D.dayDateText('2028-02-28', 1), '2028-02-29');
    assert.strictEqual(D.dayDateText('2028-02-28', 2), '2028-03-01');
    assert.strictEqual(D.dayDateText('2027-02-28', 1), '2027-03-01');
    assert.strictEqual(D.dayDateText('bad', 1), '');
});

test('每天的日期顯示：Day N — 月/日 (週)', () => {
    assert.strictEqual(D.formatDayLabel('2026-03-20', 0), 'Day 1 — 3/20 (五)');
    assert.strictEqual(D.formatDayLabel('2026-03-20', 1), 'Day 2 — 3/21 (六)');
    assert.strictEqual(D.formatDayLabel('2026-03-20', 2), 'Day 3 — 3/22 (日)');
    assert.strictEqual(D.formatDayLabel('2026-12-31', 1), 'Day 2 — 1/1 (五)');
    assert.strictEqual(D.formatDayLabel('x', 2), 'Day 3');
});

test('頂部起訖日期：由 start_date 和天數算出', () => {
    assert.strictEqual(D.formatDateRange('2026-03-20', 5), '3/20 - 3/24');
    assert.strictEqual(D.formatDateRange('2026-03-30', 5), '3/30 - 4/3');
    assert.strictEqual(D.formatDateRange('2026-12-30', 4), '12/30 - 1/2');
    assert.strictEqual(D.formatDateRange('2028-02-27', 3), '2/27 - 2/29');
    assert.strictEqual(D.formatDateRange('2026-03-20', 1), '3/20 - 3/20');
    assert.strictEqual(D.formatDateRange('', 3), '');
});

test('isRealDate：只收真實存在的 YYYY-MM-DD', () => {
    for (const ok of ['2027-03-20', '2028-02-29', '2000-02-29']) assert.ok(D.isRealDate(ok), ok);
    for (const bad of ['2027-02-29', '2027-13-01', '2027-00-10', '2027-04-31', '2027-3-5', '3/20', '', null, 20270320, new Date()]) {
        assert.ok(!D.isRealDate(bad), String(bad));
    }
});

// ---------- 時間 ----------
test('時間顯示：完整、隔天 +1、只有時間點', () => {
    assert.strictEqual(T.formatTimeText({ start_time: '09:00', end_time: '11:00' }), '09:00 - 11:00');
    assert.strictEqual(T.formatTimeText({ start_time: '23:30', end_time: '06:00' }), '23:30 - 06:00 +1');
    assert.strictEqual(T.formatTimeText({ start_time: '08:30' }), '08:30');
    assert.strictEqual(T.formatTimeText({ duration: 90 }), '');
});

test('時間狀態與行程時間', () => {
    assert.strictEqual(T.timeState({ start_time: '09:00', end_time: '10:00' }), 'full');
    assert.strictEqual(T.timeState({ start_time: '09:00' }), 'point');
    assert.strictEqual(T.timeState({ duration: 30 }), 'pending');
    assert.strictEqual(T.timeState({}), '');
    assert.strictEqual(T.itemDuration({ start_time: '09:00', end_time: '10:30' }), 90);
    assert.strictEqual(T.itemDuration({ start_time: '23:30', end_time: '00:15' }), 45);
    assert.strictEqual(T.itemDuration({ duration: 120 }), 120);
    assert.strictEqual(T.itemDuration({ start_time: '09:00' }), null);
    assert.strictEqual(T.formatDurationText(120), '120 分鐘');
    assert.strictEqual(T.formatDurationText(45), '45 分鐘');
});

test('拖曳後清時間並算 duration：完整 (含隔天)', () => {
    const a = T.unscheduleItem({ title: 'a', start_time: '09:00', end_time: '11:30', x: 1 });
    assert.deepStrictEqual(a, { title: 'a', x: 1, duration: 150 });
    const b = T.unscheduleItem({ title: 'b', start_time: '23:30', end_time: '06:00' });
    assert.deepStrictEqual(b, { title: 'b', duration: 390 });
});

test('拖曳後：只有時間點 -> duration 0，開始等於結束 -> 0，本來只有 duration 不動', () => {
    assert.deepStrictEqual(T.unscheduleItem({ start_time: '08:30' }), { duration: 0 });
    assert.deepStrictEqual(T.unscheduleItem({ duration: 45 }), { duration: 45 });
    assert.deepStrictEqual(T.unscheduleItem({ start_time: '09:00', end_time: '09:00' }), { duration: 0 });
    assert.deepStrictEqual(T.unscheduleItem({ duration: 0 }), { duration: 0 });
});

test('編輯視窗時間連動', () => {
    // 填入開始：保持行程時間、重算結束
    assert.deepStrictEqual(T.linkTimes({ start: '09:00', end: '', duration: '120' }, 'start'), { start: '09:00', end: '11:00', duration: '120' });
    // 改結束：算行程時間
    assert.deepStrictEqual(T.linkTimes({ start: '09:00', end: '10:30', duration: '120' }, 'end'), { start: '09:00', end: '10:30', duration: '90' });
    // 改結束成隔天
    assert.strictEqual(T.linkTimes({ start: '23:00', end: '01:00', duration: '' }, 'end').duration, '120');
    // 改行程時間：算結束 (隔天)
    assert.strictEqual(T.linkTimes({ start: '23:30', end: '', duration: '60' }, 'duration').end, '00:30');
    // 改開始：保持行程時間
    assert.deepStrictEqual(T.linkTimes({ start: '10:00', end: '11:00', duration: '60' }, 'start'), { start: '10:00', end: '11:00', duration: '60' });
    assert.strictEqual(T.linkTimes({ start: '13:00', end: '11:00', duration: '60' }, 'start').end, '14:00');
    // 清掉結束：變成只有時間點
    assert.deepStrictEqual(T.linkTimes({ start: '09:00', end: '', duration: '60' }, 'end'), { start: '09:00', end: '', duration: '' });
    // 行程時間 0：結束等於開始
    assert.strictEqual(T.linkTimes({ start: '09:00', end: '', duration: '0' }, 'duration').end, '09:00');
    assert.strictEqual(T.linkTimes({ start: '09:00', end: '09:00', duration: '60' }, 'end').duration, '0');
    // 沒有開始時間：只留 duration
    assert.deepStrictEqual(T.linkTimes({ start: '', end: '11:00', duration: '60' }, 'start'), { start: '', end: '', duration: '60' });
});

// ---------- validate ----------
const okTrip = () => ({
    version: 1,
    meta: { title: 'T', start_date: '2027-03-20' },
    days: [{ day_title: 'D', timeline: [{ type: 'activity', title: 'I', start_time: '09:00', end_time: '10:00' }] }]
});
const withItem = (props, del = []) => {
    const t = okTrip();
    Object.assign(t.days[0].timeline[0], props);
    for (const k of del) delete t.days[0].timeline[0][k];
    return t;
};

test('三種合格的時間狀態', () => {
    assert.strictEqual(validateItineraryData(okTrip()), '');
    assert.strictEqual(validateItineraryData(withItem({}, ['end_time'])), '');
    assert.strictEqual(validateItineraryData(withItem({ duration: 45 }, ['start_time', 'end_time'])), '');
    assert.strictEqual(validateItineraryData(withItem({ duration: 0 }, ['start_time', 'end_time'])), '');
    assert.strictEqual(validateItineraryData(withItem({ start_time: '23:30', end_time: '06:00' })), '');
    assert.strictEqual(validateItineraryData(withItem({ highlight: true, type: 'transfer' })), '');
});

test('時間不合格：互斥、缺少、格式、範圍', () => {
    const cases = [
        [withItem({ duration: 30 }), 'duration'],
        [withItem({}, ['start_time', 'end_time']), 'timeline[0]'],
        [withItem({ end_time: '10:00' }, ['start_time']), 'end_time'],
        [withItem({ start_time: '9:00' }), 'start_time'],
        [withItem({ start_time: '24:00' }), 'start_time'],
        [withItem({ start_time: '09:60' }), 'start_time'],
        [withItem({ end_time: '25:00' }), 'end_time'],
        [withItem({ end_time: 1000 }), 'end_time'],
        [withItem({ duration: 1.5 }, ['start_time', 'end_time']), 'duration'],
        [withItem({ duration: -5 }, ['start_time', 'end_time']), 'duration'],
        [withItem({ duration: 1.5 }, ['start_time', 'end_time']), 'duration'],
        [withItem({ duration: '60' }, ['start_time', 'end_time']), 'duration']
    ];
    for (const [t, field] of cases) {
        const msg = validateItineraryData(t);
        assert.ok(msg.includes(field), `應指出 ${field}，實際: ${msg}`);
    }
});

test('start_date：選填；有寫要是真實日期', () => {
    const none = okTrip(); delete none.meta.start_date;
    assert.strictEqual(validateItineraryData(none), '');
    for (const bad of ['', '2027-02-30', '2027-3-20', '3/20', 20270320, null]) {
        const t = okTrip(); t.meta.start_date = bad;
        assert.ok(validateItineraryData(t).includes('meta.start_date'), String(bad));
    }
});

test('沒有 start_date：每天只顯示 Day N，起訖日期是空字串', () => {
    assert.strictEqual(D.formatDayLabel(undefined, 0), 'Day 1');
    assert.strictEqual(D.formatDayLabel(undefined, 4), 'Day 5');
    assert.strictEqual(D.formatMonthDay(undefined, 0), '');
    assert.strictEqual(D.formatDateRange(undefined, 5), '');
    assert.strictEqual(D.dayDateText(undefined, 1), '');
});

test('theme：只收六個名稱，沒填可以', () => {
    for (const ok of ['forest', 'island', 'city', 'heritage', 'food', 'classic']) {
        const t = okTrip(); t.meta.theme = ok;
        assert.strictEqual(validateItineraryData(t), '', ok);
    }
    for (const bad of ['rose', 'Forest', '', { primary: 'city' }, null]) {
        const t = okTrip(); t.meta.theme = bad;
        assert.ok(validateItineraryData(t).includes('meta.theme'), JSON.stringify(bad));
    }
});

test('version：沒有、不是整數、太新', () => {
    const t1 = okTrip(); delete t1.version;
    assert.ok(validateItineraryData(t1).includes('version'));
    for (const bad of ['1', 0, -1, 1.5, null]) {
        const t = okTrip(); t.version = bad;
        assert.ok(validateItineraryData(t).includes('version'), String(bad));
    }
    const t2 = okTrip(); t2.version = CURRENT_VERSION + 1;
    assert.strictEqual(validateItineraryData(t2), VERSION_TOO_NEW_MSG);
    // 版本太新時，其他欄位長什麼樣都不檢查
    assert.strictEqual(validateItineraryData({ version: 99, whatever: true }), VERSION_TOO_NEW_MSG);
});

test('舊格式 (time、day_number、milestone、顏色物件) 被拒絕', () => {
    const old = { meta: { title: 'T', date_range: '3/20 - 3/24', theme: { primary: 'rose' } }, days: [{ day_number: 1, date_label: 'Day 1', day_title: 'D', timeline: [{ type: 'milestone', time: '08:00', title: 'x' }] }] };
    assert.notStrictEqual(validateItineraryData(old), '');
});

test('不認得的欄位放行 (最上層、meta、天、項目、備註)', () => {
    const t = okTrip();
    t.future = 1; t.meta.budget = { a: 1 }; t.days[0].weather = 'sunny';
    t.days[0].timeline[0].cost = 100;
    t.days[0].timeline[0].notes = [{ title: 'a', content: 'b', color: 'red' }];
    assert.strictEqual(validateItineraryData(t), '');
});

// ---------- schema.json 與 validate.js 一致 ----------
const schema = JSON.parse(fs.readFileSync(new URL('../schema.json', import.meta.url), 'utf-8'));
const ajvValidate = new Ajv({ allErrors: true }).compile(schema);

test('schema.json 與 validate.js：欄位與型別的判斷一致', () => {
    const cases = [
        ['合格', okTrip(), true],
        ['少 version', (() => { const t = okTrip(); delete t.version; return t; })(), false],
        ['少 start_date (選填)', (() => { const t = okTrip(); delete t.meta.start_date; return t; })(), true],
        ['theme 不是名稱', (() => { const t = okTrip(); t.meta.theme = 'rose'; return t; })(), false],
        ['theme 是物件', (() => { const t = okTrip(); t.meta.theme = { primary: 'city' }; return t; })(), false],
        ['type 是 milestone', withItem({ type: 'milestone' }), false],
        ['highlight 不是布林', withItem({ highlight: 1 }), false],
        ['start_time 格式錯', withItem({ start_time: '9:00' }), false],
        ['duration 是 -1', withItem({ duration: -1 }, ['start_time', 'end_time']), false],
        ['duration 是 0', withItem({ duration: 0 }, ['start_time', 'end_time']), true],
        ['duration 是小數', withItem({ duration: 2.5 }, ['start_time', 'end_time']), false],
        ['days 是空清單', { ...okTrip(), days: [] }, false],
        ['少 day_title', (() => { const t = okTrip(); delete t.days[0].day_title; return t; })(), false],
        ['備註少 content', withItem({ notes: [{ title: 'a' }] }), false],
        ['有不認得的欄位', (() => { const t = okTrip(); t.x = 1; t.days[0].timeline[0].y = 2; return t; })(), true]
    ];
    for (const [name, data, expected] of cases) {
        assert.strictEqual(ajvValidate(data), expected, `schema: ${name}`);
        assert.strictEqual(validateItineraryData(data) === '', expected, `validate: ${name}`);
    }
});

test('跨欄位規則只在 validate.js：schema 放行、validate 拒絕', () => {
    const cases = [
        ['start_time 和 duration 同時有', withItem({ duration: 30 })],
        ['兩者都沒有', withItem({}, ['start_time', 'end_time'])],
        ['只有 end_time', withItem({ end_time: '10:00' }, ['start_time'])],
        ['start_date 不是真實日期', (() => { const t = okTrip(); t.meta.start_date = '2027-02-30'; return t; })()],
        ['時間 24:00 之外的 HH:MM', withItem({ end_time: '23:59' })]
    ];
    const results = cases.map(([, data]) => [ajvValidate(data), validateItineraryData(data) === '']);
    assert.deepStrictEqual(results, [[true, false], [true, false], [true, false], [true, false], [true, true]]);
});

test('範本 itinerary.json 與 itinerary.yaml 通過 schema 與 validate，天數內容相同', () => {
    const json = JSON.parse(fs.readFileSync(new URL('../public/templates/itinerary.json', import.meta.url), 'utf-8'));
    const yaml = voyaYaml.parseYamlOrJson(fs.readFileSync(new URL('../public/templates/itinerary.yaml', import.meta.url), 'utf-8'));
    for (const data of [json, yaml]) {
        assert.strictEqual(ajvValidate(data), true, JSON.stringify(ajvValidate.errors));
        assert.strictEqual(validateItineraryData(data), '');
    }
    const strip = (v) => JSON.parse(JSON.stringify(v, (k, x) => (k === '_comment' ? undefined : x)));
    assert.deepStrictEqual(strip(yaml.days), strip(json.days));
    assert.deepStrictEqual(strip(yaml.meta), strip(json.meta));
});

if (failed > 0) {
    console.error(`\n❌ ${failed} 個測試案例未通過。`);
    process.exit(1);
} else {
    console.log(`\n🎉 通過所有 ${passed} 個單元測試！`);
    process.exit(0);
}
