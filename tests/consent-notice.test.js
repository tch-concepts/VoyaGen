// 登入授權提醒：缺權限判斷、提醒字句。
import assert from 'assert';
import { CONSENT_NOTICE_HTML, CONSENT_NOTICE_TEXT, CONSENT_NOTICE_TITLE, SCOPE_MISSING_HTML } from '../src/ui/consent-notice.js';
import { DRIVE_SCOPE, driveErrorReasons, hasDriveScope, isMissingScopeReasons } from '../src/data/drive-scope.js';

// hasDriveScope：用 Google 的 hasGrantedAllScopes 判斷，例外當成沒有
assert.strictEqual(hasDriveScope({}, (r, s) => { assert.strictEqual(s, DRIVE_SCOPE); return true; }), true);
assert.strictEqual(hasDriveScope({}, () => false), false);
assert.strictEqual(hasDriveScope({}, () => { throw new Error('x'); }), false);

// 403 原因
const scopeBody = { error: { code: 403, errors: [{ reason: 'insufficientPermissions' }], details: [{ reason: 'ACCESS_TOKEN_SCOPE_INSUFFICIENT' }] } };
assert.deepStrictEqual(driveErrorReasons(scopeBody), ['insufficientPermissions', 'ACCESS_TOKEN_SCOPE_INSUFFICIENT']);
assert.strictEqual(isMissingScopeReasons(driveErrorReasons(scopeBody)), true);
assert.strictEqual(isMissingScopeReasons(['ACCESS_TOKEN_SCOPE_INSUFFICIENT']), true);
assert.strictEqual(isMissingScopeReasons(['userRateLimitExceeded']), false);
assert.deepStrictEqual(driveErrorReasons(null), []);
assert.deepStrictEqual(driveErrorReasons({ error: 'x' }), []);
assert.strictEqual(isMissingScopeReasons([]), false);
assert.strictEqual(isMissingScopeReasons(undefined), false);

// 字句只有一份，畫面用的 HTML 含這些字句，也不再有舊警告
assert.ok(CONSENT_NOTICE_HTML.includes(CONSENT_NOTICE_TITLE) && CONSENT_NOTICE_HTML.includes(CONSENT_NOTICE_TEXT));
assert.ok(SCOPE_MISSING_HTML.includes('尚未授權存取 Google 雲端硬碟') && SCOPE_MISSING_HTML.includes('重新登入') && SCOPE_MISSING_HTML.includes(CONSENT_NOTICE_TITLE));
assert.ok(!/未經過 Google 驗證|進階 \(Advanced\)/.test(CONSENT_NOTICE_HTML + SCOPE_MISSING_HTML));
console.log('consent-notice tests passed');
