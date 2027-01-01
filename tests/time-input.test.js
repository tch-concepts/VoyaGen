// 時間文字欄的正規化與格式檢查 (純函式 normalizeTimeInput)
import assert from 'assert';
import { normalizeTimeInput } from '../src/data/time.js';

const ok = (raw, value) => assert.deepStrictEqual(normalizeTimeInput(raw), { value, valid: true }, `輸入 ${JSON.stringify(raw)}`);
const bad = (raw) => assert.strictEqual(normalizeTimeInput(raw).valid, false, `輸入 ${JSON.stringify(raw)} 應該不合法`);

['930', '0930', '9:30', '09:30', ' 9:30 '].forEach(v => ok(v, '09:30'));
ok('9', '09:00');
ok('09', '09:00');
ok('23', '23:00');
ok('2359', '23:59');
ok('0', '00:00');
ok('000', '00:00');
ok('', '');
ok('   ', '');
ok(null, '');

['25:00', 'abc', '93', '2400', '9:60', '12:5', '1:2:3', '9.30', '-1', '12345', '９３０'].forEach(bad);
assert.strictEqual(normalizeTimeInput('25:00').value, '25:00'); // 不合法時保留原文字，方便使用者修改

console.log('time-input tests passed');