import { voyaDateLink } from '../src/data/itinerary.js';
import assert from 'assert';

const { daysFromDates, endDateFromDays } = voyaDateLink;

console.log('🔍 測試日期與天數連動 (date-link)...\n');

let passed = 0;
let failed = 0;
function check(name, fn) {
    try { fn(); console.log(`✅ [PASS] ${name}`); passed++; }
    catch (e) { console.error(`❌ [FAIL] ${name}\n   ${e.message}\n`); failed++; }
}

check('同一天 -> 1 天', () => assert.strictEqual(daysFromDates('2026-05-01', '2026-05-01'), 1));
check('5/1 到 5/5 -> 5 天', () => assert.strictEqual(daysFromDates('2026-05-01', '2026-05-05'), 5));
check('跨月跨年', () => assert.strictEqual(daysFromDates('2026-12-30', '2027-01-02'), 4));
check('結束早於出發 -> null', () => assert.strictEqual(daysFromDates('2026-05-05', '2026-05-01'), null));
check('缺日期 -> null', () => {
    assert.strictEqual(daysFromDates('', '2026-05-01'), null);
    assert.strictEqual(daysFromDates('2026-05-01', ''), null);
});
check('出發 5/1 共 5 天 -> 結束 5/5', () => assert.strictEqual(endDateFromDays('2026-05-01', '5'), '2026-05-05'));
check('1 天 -> 結束日等於出發日', () => assert.strictEqual(endDateFromDays('2026-05-01', 1), '2026-05-01'));
check('跨月跨年', () => assert.strictEqual(endDateFromDays('2026-12-30', '4'), '2027-01-02'));
check('天數 0、負數、非數字 -> null', () => {
    assert.strictEqual(endDateFromDays('2026-05-01', '0'), null);
    assert.strictEqual(endDateFromDays('2026-05-01', '-3'), null);
    assert.strictEqual(endDateFromDays('2026-05-01', 'abc'), null);
});
check('缺出發日或天數 -> null', () => {
    assert.strictEqual(endDateFromDays('', '5'), null);
    assert.strictEqual(endDateFromDays('2026-05-01', ''), null);
});

console.log(`\n通過 ${passed}，失敗 ${failed}`);
if (failed > 0) process.exit(1);
console.log(`🎉 通過所有 ${passed} 個單元測試！`);