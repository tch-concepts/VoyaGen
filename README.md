# 🧭 VoyaGen

VoyaGen 是旅遊行程的網頁 App。您可在電腦上建立與編輯行程，旅途中用手機查看，並以連結分享給同行的人。

行程檔存放在您自己的 Google 雲端硬碟（資料夾 `VoyaGen_Itineraries`）。App 沒有自己的伺服器，也不儲存您的行程。App 內沒有 AI 功能。

👉 **開始使用：<https://tch-concepts.github.io/VoyaGen/>**

## ✨ 使用方式

1. **登入**：以 Google 帳號登入，App 會在您的雲端硬碟建立資料夾 `VoyaGen_Itineraries`。
2. **新增行程**：在行程庫按「新增行程」，填寫標題、出發日期（選填）、天數（1 至 30 天）與主題，建立後直接進入編輯。
3. **編輯**：在編輯模式中，點選標題、當日標題或項目，會開啟對應的視窗。項目可拖曳調整順序，並可復原與重做。修改會自動存回雲端硬碟。
4. **匯入**：按「匯入」，上傳行程檔，或貼上文字。App 會檢查格式，並指出有問題的行與欄位。
5. **用自己的 AI 轉換文字行程**：在匯入視窗按「複製給 AI 的說明」，將說明連同您的行程文字交給您自己的 ChatGPT 或 Gemini，再把回覆貼回匯入視窗。
6. **分享**：行程預設為私人。按「分享」後，任何取得連結的人都能查看；按「停止分享」即可收回。
7. **查看分享連結**：對方不必登入 Google 即可開啟。未登入時，App 透過 Google Apps Script 代理讀取公開的行程檔。

## 📄 行程檔格式（version 1）

行程檔為 YAML。最上層有 `version`、`meta`、`days`。

| 欄位 | 說明 |
|------|------|
| `version` | 固定為 `1` |
| `meta.title` | 行程標題 |
| `meta.subtitle` | 副標題 |
| `meta.route` | 路線 |
| `meta.start_date` | 出發日期，`YYYY-MM-DD`，選填。每天的日期由此推算 |
| `meta.theme` | 主題，可填 `forest`、`island`、`city`、`heritage`、`food`、`classic`，預設 `classic` |
| `meta.last_updated` | 由 App 自動更新 |
| `days[].day_title` | 當日標題 |
| `days[].timeline[]` | 當天的項目 |

每個項目的欄位：

| 欄位 | 說明 |
|------|------|
| `type` | `activity`（活動）或 `transfer`（交通） |
| `highlight` | 選填，`true` 表示「重點項目」 |
| `start_time`、`end_time` | `HH:MM`。結束早於開始，視為隔天 |
| `duration` | 行程時間，單位為分鐘，整數 |
| `title` | 項目標題 |
| `description` | 說明文字 |
| `bullets` | 條列清單 |
| `map_link` | 地圖連結 |
| `notes` | 提示框，每則含 `icon`（Font Awesome 類別）、`title`、`content` |

項目的時間有三種狀態：

- **完整**：有 `start_time` 與 `end_time`。
- **只有時間點**：只有 `start_time`。
- **時間待定**：只有 `duration`。

範例（節錄自 [`public/templates/itinerary.yaml`](public/templates/itinerary.yaml)）：

```yaml
version: 1

meta:
  title: "2026 日本京都大阪 5天4夜深度之旅"
  subtitle: "古都千年風華與現代都會的完美交響"
  route: "桃園 ✈ 關西空港 🚃 京都 🚃 大阪"
  start_date: "2026-03-20"
  theme: "heritage"

days:
  - day_title: "啟程！關西空港入境，直衝京都古城"
    timeline:
      - type: "activity"
        highlight: true
        start_time: "08:00"
        end_time: "09:00"
        title: "機場接駁出發 🛫"
        description: "預約機場接駁，建議提前 2.5 小時抵達辦理登機手續"

      - type: "transfer"
        start_time: "15:00"
        end_time: "16:15"
        title: "關西空港 ➔ 京都駅"
        notes:
          - icon: "fa-solid fa-ticket"
            title: "票務提醒："
            content: "建議事先購買 ICOCA + HARUKA 套票"
        map_link: "https://www.google.com/maps/search/?api=1&query=關西國際機場"
```

JSON Schema 見 [`schema.json`](schema.json)。

## 🛠 本機開發

需要 [Node.js](https://nodejs.org/) 22。

```bash
npm install
npm run dev
```

開啟 <http://localhost:5500/VoyaGen/>。

```bash
npm test          # 執行所有測試與檢查
npm run build     # 建置至 dist
```

## 📁 專案結構

```
VoyaGen/
├── index.html               主頁面
├── package.json             套件與指令
├── LICENSE                  授權全文
├── privacy.html             隱私權政策
├── terms.html               服務條款
├── schema.json              行程檔的 JSON Schema
├── vite.config.js           Vite 設定
├── tailwind.config.js       Tailwind 設定
├── postcss.config.js        PostCSS 設定
├── .github/workflows/       GitHub Pages 部署流程
├── assets/css/theme.css     主題樣式
├── public/templates/        行程範本（YAML、JSON）
├── scripts/                 格式與程式碼檢查腳本
├── tests/                   測試
└── src/
    ├── main.js              程式進入點
    ├── router.js            頁面路由
    ├── config.js            專案設定
    ├── policy.js            政策頁與條款頁的共用程式
    ├── data/                資料與規則（不碰畫面、不連網路）
    │   ├── itinerary.js     行程資料的整理與運算
    │   ├── validate.js      行程檔格式檢查
    │   ├── yaml.js          YAML 讀寫
    │   ├── time.js          時間與行程時間計算
    │   ├── themes.js        六個主題
    │   ├── new-trip.js      新增行程的預設值與規則
    │   ├── import-text.js   從貼上的文字找出 YAML
    │   ├── ai-prompt.js     「複製給 AI 的說明」全文
    │   ├── filename.js      雲端硬碟檔名規則
    │   ├── save-queue.js    存檔排隊
    │   └── url.js           網址解析
    ├── services/            與外部與全域狀態的連接
    │   ├── auth.js          Google 登入
    │   ├── drive.js         Google 雲端硬碟讀寫與分享
    │   ├── saver.js         自動存檔
    │   ├── store.js         登入與目前行程的狀態
    │   └── ui-hooks.js      服務與畫面之間的掛鉤
    ├── ui/                  共用畫面元件
    │   ├── account-menu.js  帳號選單
    │   ├── actions.js       按鈕動作分派
    │   ├── html.js          HTML 跳脫與組字
    │   ├── theme.js         主題套用
    │   └── toast.js         提示訊息
    ├── views/               各個頁面
    │   ├── library.js       行程庫
    │   ├── create.js        新增行程視窗
    │   ├── import.js        匯入視窗
    │   └── trip/            行程頁
    │       ├── trip.js          行程頁主體
    │       ├── timeline.js      時間軸
    │       ├── editor.js        編輯模式與側欄
    │       ├── info-form.js     行程資訊視窗
    │       ├── day-form.js      當日視窗
    │       ├── item-form.js     項目視窗
    │       ├── save-status.js   存檔狀態
    │       └── print.js         列印
    └── styles/              樣式
```

## 🔒 隱私與條款

- [隱私權政策](https://tch-concepts.github.io/VoyaGen/privacy.html)
- [服務條款](https://tch-concepts.github.io/VoyaGen/terms.html)

## 📬 聯絡

<tch-concepts@googlegroups.com>

## 📜 授權

Copyright (C) 2026 TCH Concepts

本專案採用 [GPL-3.0-only](LICENSE) 授權。
