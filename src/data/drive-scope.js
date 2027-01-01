/**
 * 缺權限判斷 (純函式)：登入回應有沒有 drive.file、Drive 403 的原因是不是缺權限。
 */
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

// 缺權限的錯誤原因 (Drive 403 回應裡 error.errors[].reason 與 error.details[].reason)
const MISSING_SCOPE_REASONS = ['insufficientPermissions', 'ACCESS_TOKEN_SCOPE_INSUFFICIENT'];

// 取出 Drive 錯誤回應裡所有原因
export function driveErrorReasons(body) {
    const err = body && body.error;
    if (!err || typeof err !== 'object') return [];
    const out = [];
    if (Array.isArray(err.errors)) err.errors.forEach(e => { if (e && typeof e.reason === 'string') out.push(e.reason); });
    if (Array.isArray(err.details)) err.details.forEach(d => { if (d && typeof d.reason === 'string') out.push(d.reason); });
    return out;
}

// 403 的原因是不是「權杖沒有 drive.file」
export function isMissingScopeReasons(reasons) {
    return Array.isArray(reasons) && reasons.some(r => MISSING_SCOPE_REASONS.includes(r));
}

// 登入回應有沒有拿到 drive.file。hasGranted 預設用 Google 的 hasGrantedAllScopes (測試時可換掉)
export function hasDriveScope(response, hasGranted = (r, s) => google.accounts.oauth2.hasGrantedAllScopes(r, s)) {
    try {
        return !!hasGranted(response, DRIVE_SCOPE);
    } catch (e) {
        return false;
    }
}
