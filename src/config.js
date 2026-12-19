/**
 * VoyaGen 全域專案配置文件
 * 包含預設的 Google Cloud API Key 與專案基本設定
 */

const VOYA_CONFIG = {
    // 預設 Google OAuth Client ID (已於 GCP 設定來源網址限制)
    DEFAULT_CLIENT_ID: '164419304196-k6ql056fpbnsaapveimq0t9a19plfehs.apps.googleusercontent.com',

    // 預設 Google Apps Script 中繼代理網址
    GAS_PROXY_URL: 'https://script.google.com/macros/s/AKfycbz7w0woZzVZz-xDQOR1eQPoDZbj_8qcfRNq_fOEcw88t0wuW-25V8zpxzEqkP5Qw_ou/exec'
};

// 在瀏覽器環境下掛載至全域 window 物件
if (typeof window !== 'undefined') {
    window.VOYA_CONFIG = VOYA_CONFIG;
}
