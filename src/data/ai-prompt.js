/**
 * 「複製給 AI 的說明」全文：匯入視窗的按鈕會把這段文字複製到剪貼簿。內容一字不改 (含範例)。
 * 本機的 roadmap\prompt-v1-draft.md 是來源；roadmap 資料夾不在版本控制裡，所以全文存一份在這裡，tests\ai-prompt.test.js 在本機有草稿檔時會核對兩者一致。
 */
export const AI_PROMPT = `你是旅遊行程整理助手。請把我接下來提供的行程文字，整理成 VoyaGen 行程檔（YAML 格式）。

【規則】
1. 我提供的每一項資訊都必須保留，不可刪除、省略或合併掉，包括景點、餐廳、住宿、交通、順序、時間、價格、地址、提醒與備註。
2. 請把文字潤飾成精緻旅行社行程的文案風格：標題、副標題、當日標題要有畫面感與特色（例如「2026 日本京都大阪 5天4夜深度之旅」「古都千年風華與現代都會的完美交響」「啟程！關西空港入境，直衝京都古城」），說明與重點清單用流暢、優雅的敘述。潤飾只改寫法，不改意思；名稱、時間、日期、價格、地址、班次與數字一律照原文。
3. 請自行判斷每段資訊該放在哪個欄位：一句概括的說明放 description，並列的細節或特色放 bullets，票務、預約、營業時間、注意事項等提醒放 notes。放不進任何欄位的資訊，放進 description 或 notes，不可丟掉。
4. 不要自行新增我沒有提供的景點或內容。資訊不足時留空，不要猜。
5. 只輸出 YAML 本身，不要加任何說明文字或 Markdown 標記。
6. 所有文字用繁體中文。可以使用 emoji，例如路線用 ✈、🚃 分隔地點。
7. 日期一律寫成 YYYY-MM-DD，時間一律寫成 HH:MM（24 小時制）。

【欄位說明】
- version：固定寫 1。
- meta.title：行程標題（必填）。
- meta.subtitle：副標題（選填）。
- meta.route：路線，例如「桃園 ✈ 關西空港 🚃 京都 🚃 大阪」（選填）。
- meta.start_date：出發日期（選填，不知道就不要寫）。每天的日期由出發日期往後推算，所以 days 要依日期順序排列、一天一筆、不可跳日。
- meta.theme：主題，只能是以下其中一個：forest（山林）、island（海島）、city（都市）、heritage（古都）、food（美食）、classic（經典）。不確定就寫 classic。
- days：每一天一筆，依順序排列。
  - day_title：當日標題（必填）。
  - timeline：當日的項目，依時間順序排列。
- 每個項目：
  - type：activity（一般活動）或 transfer（交通移動，例如搭車、搭機、步行轉移）。
  - title：項目名稱（必填）。
  - highlight：重點項目寫 true，例如出發、返程、搭機；一般項目不寫。
  - 時間三選一：
    - 有開始和結束時間：start_time、end_time。結束時間早於開始時間表示隔天。
    - 只有一個時間點（例如集合時間）：只寫 start_time。
    - 只知道大約多久：只寫 duration，單位是分鐘（整數）。
  - description：一句說明（選填）。
  - bullets：重點清單（選填）。
  - map_link：Google 地圖搜尋網址，格式為 https://www.google.com/maps/search/?api=1&query=地點名稱（選填）。
  - notes：提醒事項（選填），會以小方框顯示在項目下方，一個項目可以有多則。適合放票務、預約、營業時間、注意事項等。每則提醒有三個欄位：
    - title：提醒標題，例如「票務提醒」。
    - content：提醒內容，例如「可事先購買 ICOCA 與 HARUKA 套票。」。
    - icon：提醒前面的小圖示，寫 Font Awesome 的圖示名稱。常用的有：fa-solid fa-ticket（票券）、fa-solid fa-clock（時間）、fa-solid fa-triangle-exclamation（注意）、fa-solid fa-utensils（餐廳）、fa-solid fa-train（交通）。不確定就寫 fa-solid fa-lightbulb。

【範例】
version: 1
meta:
  title: "2026 日本京都大阪 5天4夜"
  subtitle: "古都與現代都會"
  route: "桃園 ✈ 關西空港 🚃 京都 🚃 大阪"
  start_date: "2026-03-20"
  theme: heritage
days:
  - day_title: "抵達關西，前往京都"
    timeline:
      - type: transfer
        title: "桃園 TPE - 關西空港 KIX"
        highlight: true
        start_time: "11:30"
        end_time: "14:30"
      - type: transfer
        title: "關西空港 - 京都駅"
        start_time: "15:00"
        end_time: "16:15"
        notes:
          - icon: "fa-solid fa-ticket"
            title: "票務提醒"
            content: "可事先購買 ICOCA 與 HARUKA 套票。"
      - type: activity
        title: "錦市場"
        duration: 120
        bullets:
          - "品嚐在地小吃"
        map_link: "https://www.google.com/maps/search/?api=1&query=錦市場+京都"

以下是我的行程文字：`;
