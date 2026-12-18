/**
 * VoyaGen 全域專案配置文件
 * 包含公開讀取用的 Google Cloud API Key 與專案基本設定
 */

const VOYA_CONFIG = {
    // 預設 Google OAuth Client ID (已於 GCP 設定來源網址限制)
    DEFAULT_CLIENT_ID: '164419304196-srr4aps1p8h4c29bl6530kke7221hq4t.apps.googleusercontent.com',

    // 公開讀取專用的 Google Drive API 金鑰 (GDrivePublicFileKey)。只能讀「任何人都能看」的檔。
    // 已在 GCP 限定網站 (tch-concepts.github.io、localhost:5500) 且只限 Google Drive API，所以可以放在公開程式裡。
    DRIVE_API_KEY: 'AIzaSyBnUNETk9Ohi1M_0s0GZsBrOYv0IGGPdNQ'
};

// 在瀏覽器環境下掛載至全域 window 物件
if (typeof window !== 'undefined') {
    window.VOYA_CONFIG = VOYA_CONFIG;
}
