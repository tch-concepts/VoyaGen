// 新增行程：預設值、天數邊界、產生的內容。
import assert from 'assert';

const N = await import('../src/data/new-trip.js');
const { validateItineraryData } = await import('../src/data/validate.js');

console.log('🔍 測試新增行程的資料...\n');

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

test('預設值：3 天、經典', () => {
    assert.strictEqual(N.DEFAULT_DAYS, 3);
    assert.strictEqual(N.DEFAULT_THEME, 'classic');
    const trip = N.buildNewTrip({ title: '東京' });
    assert.strictEqual(trip.days.length, 3);
    assert.strictEqual(trip.meta.theme, 'classic');
});

test('天數邊界：1 到 60 合格；0、61、小數、負數、空白、文字都不合格', () => {
    for (const ok of [1, 3, 60, '1', '60', ' 7 ']) assert.ok(N.parseDays(ok) !== null, String(ok));
    assert.strictEqual(N.parseDays('60'), 60);
    for (const bad of [0, 61, 100, 1.5, -1, '', '  ', 'abc', '1e1', '3.5', null, undefined, '０']) assert.strictEqual(N.parseDays(bad), null, String(bad));
});

test('產生的內容：version 1、標題、每天「新的一天」、項目清單是空的、通過格式檢查', () => {
    const trip = N.buildNewTrip({ title: '  東京之旅  ', startDate: '2027-03-20', days: 5, theme: 'city' });
    assert.deepStrictEqual(trip, {
        version: 1,
        meta: { title: '東京之旅', start_date: '2027-03-20', theme: 'city' },
        days: Array.from({ length: 5 }, () => ({ day_title: '新的一天', timeline: [] }))
    });
    assert.strictEqual(validateItineraryData(trip), '');
});

test('出發日期沒填或不合法：不寫 start_date；主題不認得：用經典', () => {
    for (const bad of ['', undefined, '2027-02-30', 'x']) {
        const trip = N.buildNewTrip({ title: 'T', startDate: bad });
        assert.ok(!('start_date' in trip.meta), String(bad));
        assert.strictEqual(validateItineraryData(trip), '');
    }
    assert.strictEqual(N.buildNewTrip({ title: 'T', theme: 'rose' }).meta.theme, 'classic');
    assert.strictEqual(N.buildNewTrip({ title: 'T', theme: 'food' }).meta.theme, 'food');
});

test('標題空白或只有空白：用「未命名行程」', () => {
    for (const blank of ['', '   ', undefined, null]) assert.strictEqual(N.buildNewTrip({ title: blank }).meta.title, '未命名行程');
    assert.strictEqual(N.DAYS_RANGE_MSG, '天數須介於 1 至 60 天');
});

test('每天是各自的物件 (改一天不影響別天)', () => {
    const trip = N.buildNewTrip({ title: 'T', days: 2 });
    trip.days[0].timeline.push({ x: 1 });
    assert.strictEqual(trip.days[1].timeline.length, 0);
});

if (failed > 0) {
    console.error(`\n❌ ${failed} 個測試案例未通過。`);
    process.exit(1);
} else {
    console.log(`\n🎉 通過所有 ${passed} 個單元測試！`);
    process.exit(0);
}