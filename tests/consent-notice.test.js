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

// 登入區塊：行程庫與關於頁共用同一份 (login-block.js)，字句照擁有者確認的版本
import { readFileSync } from 'fs';
import { LOGIN_TITLE, LOGIN_TEXT, LOGIN_BUTTON_LABEL, loginBlockHtml, fillLoginBlocks } from '../src/ui/login-block.js';
assert.strictEqual(LOGIN_TITLE, '開始使用 VoyaGen');
assert.strictEqual(LOGIN_TEXT, '登入後，VoyaGen 會在您的雲端硬碟建立行程資料夾，並列出您的所有行程。');
assert.strictEqual(LOGIN_BUTTON_LABEL, '登入 Google 帳號');
const block = loginBlockHtml();
assert.ok(block.includes(LOGIN_TITLE) && block.includes(LOGIN_TEXT) && block.includes(CONSENT_NOTICE_HTML) && block.includes('>' + LOGIN_BUTTON_LABEL + '<'));
assert.ok(loginBlockHtml('登入已過期，請重新登入。').includes('登入已過期，請重新登入。') && !loginBlockHtml('登入已過期，請重新登入。').includes(LOGIN_TITLE));
// 兩處都由 login-block.js 產生：index.html 兩個空位，library.js 用 loginBlockHtml，舊字句不可殘留
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const lib = readFileSync(new URL('../src/views/library.js', import.meta.url), 'utf8');
assert.strictEqual(html.split('data-login-block').length - 1, 2);
assert.ok(lib.includes('loginBlockHtml(') && lib.includes('loginMsg(LOGIN_TITLE)'));
assert.ok(!/尚未連結 Google Drive|開始連結您的|立即登入 Google|連結 Google 帳號授權登入/.test(html + lib));
const slots = []; fillLoginBlocks({ querySelectorAll: () => [{ set innerHTML(v) { slots.push(v); } }, { set innerHTML(v) { slots.push(v); } }] });
assert.deepStrictEqual(slots, [block, block]);
