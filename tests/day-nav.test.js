// 換天列的邊界判斷 (day-nav.js)
import assert from 'assert';
import { hasPrevDay, hasNextDay, showDayNav, parseDayInput } from '../src/data/day-nav.js';

assert.strictEqual(hasPrevDay(1, 7), false);
assert.strictEqual(hasPrevDay(2, 7), true);
assert.strictEqual(hasPrevDay(7, 7), true);
assert.strictEqual(hasNextDay(7, 7), false);
assert.strictEqual(hasNextDay(6, 7), true);
assert.strictEqual(hasNextDay(1, 7), true);
assert.strictEqual(hasPrevDay(1, 1), false);
assert.strictEqual(hasNextDay(1, 1), false);
assert.strictEqual(showDayNav(1), false);
assert.strictEqual(showDayNav(0), false);
assert.strictEqual(showDayNav(2), true);

assert.strictEqual(parseDayInput('3', 7), 3);
assert.strictEqual(parseDayInput(' 7 ', 7), 7);
assert.strictEqual(parseDayInput('07', 7), 7);
assert.strictEqual(parseDayInput('1', 7), 1);
['0', '8', '-1', '1.5', 'abc', '', ' ', '3a', '１', null, undefined].forEach(v => assert.strictEqual(parseDayInput(v, 7), null, JSON.stringify(v)));
console.log('day-nav tests passed');
