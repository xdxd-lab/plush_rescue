<p align="center"><img src="assets/brand/banner.jpg" alt="布偶救援隊 PLUSH RESCUE：布丁狗與北極熊並肩救回布偶朋友" width="1280"></p>

**立即遊玩：**[GitHub Pages](https://xdxd-lab.github.io/plush_rescue/)

# 布偶救援隊 · Plush Rescue V12.23.0

這是一款可直接在瀏覽器遊玩的單人生存救援遊戲，不需要下載或安裝。GitHub Pages 版本是免建置的靜態網站；`index.html`、遊戲模組與素材都放在本儲存庫根目錄。執行遊戲不需要 CDN、`npm install` 或後端服務。

**維護導覽：**[程式架構與目錄](docs/architecture.md) · [參與方式](CONTRIBUTING.md) · [變更紀錄](CHANGELOG.md) · [素材來源](docs/garden-props.md)

## 給未來維護者與 AI 的語言規範

**本 `README.md` 及其後續修訂，請一律使用正體中文與臺灣常用語氣撰寫。**不要改成簡體中文，也不要將整份文件改回英文。指令、程式碼、路徑、檔名、版本識別碼，以及 GitHub Pages、WebGL 等必要的技術名稱可以保留原文。

修改遊戲功能或發布新版本時，請同步更新 `CHANGELOG.md` 的功能說明、驗證結果與尚未驗證的項目（`CHANGELOG.md`、`CONTRIBUTING.md` 與 `.github/` 範本同樣使用正體中文；`qa/README.md` 與程式註解可用英文）。請明確區分 Node 模擬測試、瀏覽器檢查與實體手機測試，不要把其中一種寫成另一種的驗證成果。

## 發布到 GitHub Pages

本儲存庫的網站內容就是 `main` 分支的根目錄。後續更新請將網站檔案直接提交至根目錄，並保留隱藏檔 `.nojekyll`；不要再把匯出內容包進子資料夾。

**測試與部署 workflow：**`.github/workflows/ci-pages.yml` 在各分支推送、指向 `main` 的 PR 與手動觸發時先執行 `test`（Node 24、Python 3.12）：`python3 verify-export.py`、`node --test qa/*.test.mjs`、`node qa/ui-smoke.mjs`，另用固定 v12.6.2 快照跑 [Q3 離線契約](qa/q3-prep4/README.md)。通過後，`chrome-smoke` 呼叫共用的 `chrome-q2-shared.yml`，在 Linux 執行一輪 1280×720 真實 Chrome／WebGL 矩陣及四種故障探測，保存版本、截圖與清理證據。這是單尺寸 CI 範圍，不取代完整 Chrome、多瀏覽器、手機或真人驗收；執行方式與限制見 [Q2 紀錄](docs/quality-audit-2026-11-12.md)。 並行的 [V3 UI](qa/V3-CI-PRECHECK.md) 驗證三個視窗的靜音切換、六張原始截圖及清理狀態；自 v12.12.0 起另含離線渲染的背景音樂響度檢查（首領曲比一般曲低 2.5–3.5 LU、true peak 上限）；不驗證實際聽感或疲勞。

只有推送到 `main` 且 `test`、`chrome-smoke`、`v3-ui` 都成功，才以該次提交（`github.sha`）打包根目錄。部署前再確認 `main` 仍指向同一提交；已有更新時略過舊提交的部署，避免較晚完成或重跑的舊 run 蓋掉新版。Pages 流程為 `configure-pages` → `upload-pages-artifact` → `deploy-pages`，environment 為 `github-pages`。

**目前設定與移植注意：**截至 v12.4.1（`3af4239`），已核對本專案 Pages Source 為 **GitHub Actions**，當時的 Node／DOM／export 部署門檻已生效；Chrome 子集為 v12.6.0 後追加的 CI 改善。若移植到其他儲存庫，只有同樣設定為 GitHub Actions 後，workflow 才是唯一部署途徑；仍用 **Deploy from a branch** 時會直接發布 `main` 根目錄，測試失敗也可能上線。切換由管理員在 GitHub 設定頁進行，本 workflow 不會自動變更設定。

若要在其他儲存庫部署，請至 **Settings → Pages**，選擇 **GitHub Actions**（使用上述 workflow），或選擇 **Deploy from a branch**、`main` 與 `/ (root)`（沒有測試門檻）；儲存後以 Pages 設定頁顯示的網址為準。能否使用 GitHub Pages，仍取決於該帳號方案及儲存庫的公開狀態。

## 本機執行與驗證

在儲存庫根目錄執行：

```sh
python3 verify-export.py
python3 -m http.server 8000
```

接著開啟 <http://localhost:8000/>。請勿用 `file://` 直接開啟 `index.html`，因為 JavaScript 模組需要透過 HTTP 載入。

`verify-export.py` 會檢查執行檔的 SHA-256 雜湊、非網站根路徑下的相對資源引用，以及 Node.js 可用時的 JavaScript 語法；兩位角色的動態頭像路徑也包含在檢查內。若有 Node.js，另外執行：

```sh
node --test qa/*.test.mjs
node qa/ui-smoke.mjs
```

**Node.js 版本：**建議使用 Node.js 22 LTS 或更新版本。`qa/` 會從根目錄載入沒有 `package.json` 標示的 ES 模組 `.js` 檔，必須由 Node 自動辨識模組語法：較舊的 Node 20 不加 `--experimental-detect-module` 會以 `Named export … not found … is a CommonJS module` 失敗，Node 18 不支援。選用的 `qa/browser-chrome.mjs` 另需全域 `WebSocket`（Node 22 起內建，Node 20 加 `--experimental-websocket`）。截至 v12.1.1（`ef9d208`）的實測：

| Node | 指令 | 結果 |
|---|---|---|
| 24.22.1 | `node --test qa/*.test.mjs`、`node qa/ui-smoke.mjs` | 通過（不需 flag） |
| 20.18.0 | 同上，不加 flag | 失敗（上述 CommonJS 錯誤） |
| 20.18.0 | `node --experimental-detect-module --test qa/*.test.mjs`、`node --experimental-detect-module qa/ui-smoke.mjs` | 通過 |

`qa/` 是驗證程式，並非遊戲執行檔，因此不列在 `runtime-manifest.json`。確認執行檔變更後，請依序執行 `python3 qa/regenerate-manifest.py` 與 `python3 verify-export.py`。

瀏覽器基本檢查至少應包含：切換兩位角色、開始遊戲、以 WASD／方向鍵或觸控搖桿移動、暫停與繼續、開啟設定，以及重新開始。

## 維護方式與開發來源

- **版本對照表由 V11（`cbfa10e`）起記錄：**這是本表列出的第一個發布版本，不等於遠端 Git 歷史的根提交。先前本機使用 shallow clone，沒有取得更早祖先；本輪完整鏡像已確認同一遠端可讀取較早歷史。早期套件與測試能否重跑，須按指定提交的實際檔案與相依逐版核對，詳見[歷史發布紀錄](docs/releases-history.md)。
- **自 V12（`4080051`）起：**本專案直接使用本儲存庫維護與發布。修改遊戲時請直接編輯本儲存庫，並依「發布新版本」的步驟更新版本與驗證紀錄。

## 版本識別與標注慣例

- **唯一來源：**發布版本以 `build-info.json` 的 `version`（語意化版本，例如 `12.1.1`）與 `revision` 為準。新版本的 `revision` 採 `v<version>-<代號>-r<序號>`（例如 `v12.1.1-tap-hit-r1`）；V12、V12.1 的舊值保留作歷史紀錄。`qa/` 內的測試一律從 `build-info.json` 讀取，不另外寫死目前版本。
- **必須一致的執行檔：**`main.js` 的 `__PLUSH_QA__.revision` 與 `index.html` 的 `#game` `data-build` 必須等於 `revision`；`runtime-manifest.json` 的 `version`／`revision`／基礎來源提交 `source_commit` 由 `qa/regenerate-manifest.py` 從 `build-info.json` 複製。`qa/invariants.test.mjs` 會檢查以上欄位一致。`source_commit` 記錄基礎來源，未必是本儲存庫的發布提交。
- **發布新版本：**更新 `build-info.json` → 同步 `main.js` 與 `index.html` 的 `revision` → `python3 qa/regenerate-manifest.py`（說明文字有變時加 `--layout=…`）→ `node --test qa/*.test.mjs`、`node qa/ui-smoke.mjs`、`python3 verify-export.py` → 更新 `CHANGELOG.md`（新增版本段落與對照表一列）→ 提交後建立 tag 與 GitHub Release（見下一項）。
- **tag 與 GitHub Release：**每個發布提交建立附註 tag `v<version>`（例如 `v12.1.1`），訊息寫 `revision`；推送 tag 後在 GitHub 以該 tag 建立 Release，內容取自 `CHANGELOG.md` 對應段落。只改文件或 `qa/` 的後續提交不另立 tag。2026-11-11 已補齊本倉庫 V11～V12.5.0 的15個可驗證版本之tag與Release；補建明確標為歷史紀錄、未重測或部署舊版，最新版未變。不要重複建立或改寫既有tag；核對表與補建規則見[歷史發布紀錄](docs/releases-history.md)。

- **`build-info.json` 欄位語意：**`source_commit` 是發布提交的父提交（基礎提交），不是發布提交本身；發布提交由 tag 與 `CHANGELOG.md` 對照表對應。`publication` 不作即時發布狀態欄位；12.6.2 metadata修正移除此未定義欄位，正式交付狀態以Release／部署紀錄與驗證文件為準。`validation_at_build` 與 `built_at` 是原建置當下的快照，之後只改 `qa/` 或文件時不更新（測試數量可能因此比快照多）。
- **文件中的時間標注：**描述某個時點的狀態時，以版本加提交標明，不用日期或模糊的「目前」：
  - `截至 vX.Y.Z（<commit>）`：當時的快照，例如驗證數量、檔案是否變更；之後不再更新。
  - `自 vX.Y.Z 起`：從該版開始成立的行為。
  - `vX.Y.Z 以前`／`已由 vX.Y.Z 取代`：已不再適用的舊行為。
  - 程式註解用英文對應寫法：`as of vX.Y.Z (<commit>)`、`since vX.Y.Z`、`until vX.Y.Z`。

## 參與協作

固定代號的待辦、優先級、狀態與GitHub Issues連結見[待辦與議題索引](docs/BACKLOG.md)。建立議題不等於批准實作，私密備份及會話資訊不放公開Issue。

修改流程、必要檢查、提交訊息與驗證紀錄的寫法見 [`CONTRIBUTING.md`](CONTRIBUTING.md)；PR 與問題回報範本在 `.github/`。

更換電腦時可參考[開發環境與移機復原紀錄](開發環境復原.md)。

## 傘兵

第 36 秒會有 2 隻布偶空降，從第 90 秒起每 2 分鐘一波。首領在場時也會空降；遇到衝鋒群，或暫時沒有空位、落點時會延後。看到地上的降落傘圖案時，星光脈衝槍、三連星光弩和暖焰噴射器可以自動攔截空中的布偶，附近有威脅時會優先保護你。

沒攔截到的布偶會在落地時鎖定方向。趁接下來的 1.5 秒往側邊走，離開兩條橘色路徑。每隻傘兵只衝一次，休息後就會像一般布偶一樣追過來。首領在場時，從傘兵離機到衝刺結束，首領不會放新的地面攻擊，但已出現的攻擊圈和碰到首領仍會受傷；落地時若找不到安全退路，傘兵這次不衝刺。

## 衝鋒群危機

首次衝鋒預定在 4 分 30 秒，之後每 2 分鐘一次。首領在場時也會出現，可能晚幾秒；衝鋒期間首領不會放新的地面攻擊，但碰到首領仍會受傷。衝鋒前 2 秒，5 隻布偶會在原地蓄勢。看到橘色路徑時，往側邊走出標示範圍就能避開這次衝鋒。每隻只衝一次，仍要留意周圍的敵人。

## 版本紀錄

**本版 12.23.0（`v12.23.0-boss-trio-r1`）：**第 15 分鐘新增一次「三首領挑戰」：14:50 預告、15:00 開始，場上首領不足三隻時用小首領補到三隻，三隻輪流出招，全部救回即完成，獎勵不加碼。平時同場上限仍是 2 隻。見 [12.23.0 變更紀錄](CHANGELOG.md#v12230第-15-分鐘三首領挑戰)；正式交付以 [GitHub Release](https://github.com/xdxd-lab/plush_rescue/releases/tag/v12.23.0) 與部署紀錄為準，實體手機與 Firefox 未驗證。

**上一版 12.22.0（`v12.22.0-same-kind-pacing-r1`）：**兩隻同種首領同場時，出招間隔拉開（兩大至少 3.70 秒、兩小 4.45 秒），貼身後退和繞圈時比前一版少扣血；單隻與一大一小不變。見 [12.22.0 變更紀錄](CHANGELOG.md#v12220同種雙首領放慢出招)；正式交付以 [GitHub Release](https://github.com/xdxd-lab/plush_rescue/releases/tag/v12.22.0) 與部署紀錄為準，實體手機與 Firefox 未驗證。

**更早的 12.21.0（`v12.21.0-boss-challenge-r1`）：**第 9 分鐘新增一次「雙首領挑戰」：8:50 預告、9:00 開始，場上首領不足兩隻時補到兩隻，救回選定的兩隻即完成，獎勵不加碼。窄螢幕的時間與血條版面同步調整。見 [12.21.0 變更紀錄](CHANGELOG.md#v12210第-9-分鐘雙首領挑戰)；正式交付以 [GitHub Release](https://github.com/xdxd-lab/plush_rescue/releases/tag/v12.21.0) 與部署紀錄為準，實體手機與 Firefox 未驗證。

**更早的 12.20.0（`v12.20.0-two-boss-rules-r1`）：**兩隻首領同場時各有血條與標記，攻擊圈改為輪流施放；單隻首領的出招不變。貼身後退或繞圈時可能比以前容易受傷。見 [12.20.0 變更紀錄](CHANGELOG.md#v12200雙首領規則)；正式交付以 [GitHub Release](https://github.com/xdxd-lab/plush_rescue/releases/tag/v12.20.0) 與部署紀錄為準，實體手機與 Firefox 未驗證。

**更早的 12.19.1（`v12.19.1-boss-cutaway-r1`）：**首領站到主角前面時，靠近主角的部位會局部淡出，不再把主角整個遮住；玩法不變。見 [12.19.1 變更紀錄](CHANGELOG.md#v12191首領不再遮住主角)；正式交付以 [GitHub Release](https://github.com/xdxd-lab/plush_rescue/releases/tag/v12.19.1) 與部署紀錄為準，實體手機與 Firefox 未驗證。

**更早的 12.19.0（`v12.19.0-para-with-boss-r1`）：**首領在場時傘兵也會空降；空降到衝刺結束期間，首領不放新的地面攻擊。移除根目錄 LICENSE 及相關聲明。見 [12.19.0 變更紀錄](CHANGELOG.md#v12190傘兵與首領同場)；正式交付以 [GitHub Release](https://github.com/xdxd-lab/plush_rescue/releases/tag/v12.19.0) 與部署紀錄為準，實體手機與 Firefox 未驗證。

**更早的 12.18.0（`v12.18.0-rush-with-boss-r1`）：**衝鋒群現在會與首領同時出現，不再等首領離場；衝鋒期間首領不放新的地面攻擊，並保留可以走出去的方向。見 [12.18.0 變更紀錄](CHANGELOG.md#v12180衝鋒群與首領同場)；正式交付以 [GitHub Release](https://github.com/xdxd-lab/plush_rescue/releases/tag/v12.18.0) 與部署紀錄為準，實體手機與 Firefox 未驗證。

**更早的 12.17.2（`v12.17.2-names-corners-r1`）：**遠處的寶物也會顯示名牌；躲在角落時，敵人不再直接出現在身上；衝鋒群遇到首領改為延後，不再整波取消；音樂調大。見 [12.17.2 變更紀錄](CHANGELOG.md#v12172寶物名牌角落與波次修正)；正式交付以 [GitHub Release](https://github.com/xdxd-lab/plush_rescue/releases/tag/v12.17.2) 與部署紀錄為準，實體手機與 Firefox 未驗證。

**更早的 12.17.1（`v12.17.1-crowd-r1`）：**敵人很多時，每幀計算時間減少約 14%（桌機 4 倍 CPU 降速量測）；玩法、外觀與動作不變。見 [12.17.1 變更紀錄](CHANGELOG.md#v12171布偶群每幀計算)；正式交付以 [GitHub Release](https://github.com/xdxd-lab/plush_rescue/releases/tag/v12.17.1) 與部署紀錄為準，實體手機與 Firefox 未驗證。

**更早的 12.17.0（`v12.17.0-tiered-loading-r1`）：**開場更快：檔案分三層載入，場景擺設與物品細節在開始畫面出現後才下載；角色頭像改用較小的無損格式；地圖紋理產生更快。玩法、平衡、音訊與碰撞不變。見 [12.17.0 變更紀錄](CHANGELOG.md#v12170分層載入與更快開場)；正式交付以 [GitHub Release](https://github.com/xdxd-lab/plush_rescue/releases/tag/v12.17.0) 與部署紀錄為準，實體手機與 Firefox 未驗證。

**前版 12.16.2（`v12.16.2-ui-polish2-r1`）：**撿取視窗改以比較卡直接顯示前後等級與傷害；獎勵與進化提示移到經驗條，不再蓋住地上物品標籤；改善文字對比、螢幕報讀、強制色彩與文字放大。玩法、平衡與音訊不變。見 [12.16.2 變更紀錄](CHANGELOG.md#v12162撿取視窗與無障礙打磨)；正式交付以 [GitHub Release](https://github.com/xdxd-lab/plush_rescue/releases/tag/v12.16.2) 與部署紀錄為準，實體手機與 Firefox 未驗證。

**更早的 12.16.1（`v12.16.1-ui-polish-r1`）：**打磨介面與載入：模組改為同時下載；修正平板上時間蓋住血量欄；地上物品標籤更清楚；結算畫面可直接換下一局隊員。玩法、平衡與音訊不變。見 [12.16.1 變更紀錄](CHANGELOG.md#v12161介面與載入打磨)；未單獨發布，內容隨 12.16.2 一併上線。

**更早的 12.16.0（`v12.16.0-paratroopers-r1`）：**新增「傘兵」：第 36 秒起有布偶跳傘入場，可以在空中攔截；落地後以橘色路徑預警 1.5 秒，再直線衝一次。遇到首領或衝鋒群時會延後出場。見 [12.16.0 變更紀錄](CHANGELOG.md#v12160傘兵)；正式交付以 [GitHub Release](https://github.com/xdxd-lab/plush_rescue/releases/tag/v12.16.0) 與部署紀錄為準，實體手機與 Firefox 未驗證。

**更早的 12.15.1（`v12.15.1-readable-rush-r1`）：**重做「衝鋒群危機」的預警：地面固定標出整片衝鋒路徑，走出去就能避開；5 隻布偶在起跑線蓄勢，每隻只衝一次。首次衝鋒由 2 分 30 秒延到 4 分 30 秒。見 [12.15.1 變更紀錄](CHANGELOG.md#v12151衝鋒群預警重做)；正式交付以 [GitHub Release](https://github.com/xdxd-lab/plush_rescue/releases/tag/v12.15.1) 與部署紀錄為準，實體手機與 Firefox 未驗證。

**更早的 12.15.0（`v12.15.0-dasher-rush-r1`）：**新增「衝鋒群危機」：2 分 30 秒起，每 2 分鐘有 5 隻布偶從同一側衝來，入場前 2 秒顯示來向、退路與入場點。音樂與音效的整體音量調高。見 [12.15.0 變更紀錄](CHANGELOG.md#v12150衝鋒群危機與整體音量)；正式交付以 [GitHub Release](https://github.com/xdxd-lab/plush_rescue/releases/tag/v12.15.0) 與部署紀錄為準，實體手機與 Firefox 未驗證。

**更早的 12.14.0（`v12.14.0-own-props-r1`）：**三張地圖的 11 款擺設換成本專案原創模型，包括庭院的貨架、旗串與木箱，溫室的盆栽、澆水壺與工作桌，以及遊樂場的棒棒糖、熱氣球、售票亭、旋轉木馬頂篷與糖果車；3DGarden 素材只剩路燈。碰撞範圍、出生點、玩法、平衡與音訊不變。見 [12.14.0 變更紀錄](CHANGELOG.md#v12140自製場景擺設)與[素材來源](docs/garden-props.md)；正式交付以 [GitHub Release](https://github.com/xdxd-lab/plush_rescue/releases/tag/v12.14.0) 與部署紀錄為準；發布後以桌面 Safari 補驗，實體手機與 Firefox 未驗證。

**更早的 12.13.0（`v12.13.0-polish2-r2`）：**分頁重新顯示或從瀏覽器快取還原時立即恢復聲音；「全部靜音」按鈕的報讀名稱包含畫面上的「未靜音／已靜音」；首次載入完成前，起始按鈕顯示「載入中…」並停用，不再出現按了沒反應。玩法、平衡與美術不變。見 [12.13.0 變更紀錄](CHANGELOG.md#v12130音訊回前景喚醒靜音鈕名稱與載入狀態)；正式交付以 [GitHub Release](https://github.com/xdxd-lab/plush_rescue/releases/tag/v12.13.0) 與部署紀錄為準，實體手機、Safari 與 Firefox 未驗證。

**更早的 12.12.0（`v12.12.0-bgm-polish-r3`）：**新增以程式即時合成的背景音樂：一般曲輕快可愛，首領出現時換成首領曲，首領全部離場後切回；首領曲依 BS.1770 響度量測校準為比一般曲低 3 LU；暫停選單新增「音樂音量」，與音效音量分開保存，「全部靜音」也會關掉音樂。平衡畫質（預設）的太陽陰影貼圖改為 1024，高畫質維持 2048；低畫質釋放不用的陰影貼圖。HUD 只在數值改變時才組合文字，畫面顯示內容不變。玩法與模擬結果不變。見 [12.12.0 變更紀錄](CHANGELOG.md#v12120背景音樂陰影與-hud-打磨)；正式交付以 [GitHub Release](https://github.com/xdxd-lab/plush_rescue/releases/tag/v12.12.0) 與部署紀錄為準，實體手機、Safari 與 Firefox 未驗證。

**更早的 12.11.0（`v12.11.0-commercial-polish-r1`）：**來電、鎖屏或其他分頁搶走音訊後，下一次遊戲事件或點按會自動恢復聲音；頁面隱藏時暫停音訊裝置。WebGL 畫面遺失時暫停進行中的一局；行動瀏覽器網址列收放或旋轉後重新配置畫面。按住 Esc、F3、1～4 或對話框上的 Enter 不再因系統連發重複觸發。玩法與模擬結果不變。見 [12.11.0 變更紀錄](CHANGELOG.md#v12110商業化穩定度打磨)，正式交付以 [GitHub Release](https://github.com/xdxd-lab/plush_rescue/releases/tag/v12.11.0) 與部署紀錄為準；實體手機、Safari 與 Firefox 未驗證。

**更早的 12.10.0（`v12.10.0-rescue-workshop-r1`）：**以布偶的布料、針腳與鈕扣為主題，重新設計八款地上武器與八種技能獎勵。只更新掉落造型；拾取、持握外觀與戰鬥數值不變。見 [12.10.0 變更紀錄](CHANGELOG.md#v12100救援工坊掉落物造型)。

**更早的 12.9.0（`v12.9.0-loot-field-kit-r1`）：**重製掉落的 8 種武器和 8 種獎品，提高模型與字樣細節；重新整理按鈕、操作說明與暫停設定，減少首次載入的引擎與特效素材大小。保留原拾取與戰鬥規則。見 [12.9.0 變更紀錄](CHANGELOG.md#v1290掉落物重製與救援工具箱)與[程式與目錄導覽](docs/architecture.md)。

**更早的 12.8.0（`v12.8.0-garden-props-r1`）：**三張地圖換上新的路燈，荒廢溫室花園的兩處工作台各換上一盆植物，月光遊樂場加上草莓奶油螺旋糖及遠景熱氣球。只更新擺設，保留場景邊界、六個原有障礙、出生點、玩法和音效。素材已轉成遊戲內建網格，不用連線下載。見 [12.8.0 變更紀錄](CHANGELOG.md#v12803dgarden-場景擺設)與[素材來源](docs/garden-props.md)；正式交付以 GitHub Release 與部署紀錄為準。

更早的 **12.7.0（`v12.7.0-event-audio-r1`）**：受傷、首領出現、衝刺、救援、技能、射擊與爆炸改為短促的即時合成音效，不加入背景音樂或需下載的音檔（截至 v12.7.0；自 v12.12.0 起新增背景音樂與「音樂音量」）。在暫停設定中，可分別調整「音效音量」和「全部靜音」；靜音會保留音量，解除後不用重調。玩法不變。建置與測試範圍見 [12.7.0 變更紀錄](CHANGELOG.md#v1270事件音效與獨立靜音)，正式交付以對應的 GitHub Release 與部署紀錄為準。

較早的 **12.6.2**（`v12.6.2-paused-render-r1`），[annotated tag／Release](https://github.com/xdxd-lab/plush_rescue/releases/tag/v12.6.2) 指向 code `3213067b`，`source_commit` 為其直接父 `bd79118`；main metadata merge 為 `5536465`。GitHub Pages 已部署此版並核對全部43個manifest條目（42個runtime檔及build-info）與manifest本身的線上bytes。穩定暫停場景按需重繪，保留遊戲步進與非暫停渲染；受控桌面樣本觀察到WebGL提交減少，**沒有量測整機耗電或手機續航**。Sites固定版本24（source `5bb7d7c`）亦已原生部署成功。E7以桌面穩定暫停提交減量及已測功能正確性為有限完成範圍；依使用者澄清，除非有實際缺陷，不要求另行量測耗電，未量測不是本輪待辦或結案前置，也不宣稱省電。實得結果、原metadata錯誤部署與原FAIL詳見[12.6.2驗證](docs/validation-v12.6.2.md)。先前12.6.1在無法建立 WebGL 畫面時提供可用鍵盤操作的「再試一次」與排查指引，以重新載入保留已儲存的設定與紀錄。QA 新增固定場景的渲染量測工具；量測方法與限制見 [`E6 說明`](qa/E6-RENDER-BUDGET.md)，不代表已改善效能或完成手機驗收。雲端歷史保留與本輪文件澄清見[保留紀錄](docs/retention-review-2026-11-12.md)。v12.6.0 已將主武器命中閃光接入既有圖集的星形素材；載入前、失敗或圖片無效時仍保留原效果。素材來源與重建工具已可攜保存，玩法、原有直式視角及其他特效範圍維持前版。先前 v12.5.1 已整理 Core 排版與詳細狀態回歸測試，將對話框、拾取、輸入及畫面同步抽成獨立模組；玩法、直式視角與輸入規則延續前版。先前 v12.5.0 已加入開始畫面的材質預熱與衝刺預警的明暗對比；設定保存、選擇倒數、音效與 HUD 模組拆分，以及鎖定清單驗證與瀏覽器測項篩選，則已於 v12.4.1 完成。玩法延續 V12.4.0。升級從 8 種中每次抽 4 種，新增拾取範圍、暴擊、魔法範圍與受傷後守護時間；開局 30 秒後會出現兩種新敵人：會在你腳下丟出預警圈的遠程布偶，以及停下瞄準、地上箭頭填滿後直線衝刺的衝刺布偶。觸控時每根手指會顯示帶編號的圓點與按下擴散圈（可在設定關閉，減少動態效果時只留圓點）。暫停畫面更精簡：設定列 44 像素、畫質與下一位隊員改為分段選擇，寬而矮的視窗改成兩欄。寶物名牌在小視窗也讀得清楚：主標至少約 12 像素，碰到主角時會往旁邊移開，視窗高度低於 480 像素時最多顯示 3 個。地雷不再顯示倒數數字，引信最後 30% 的時間爆炸範圍圈會轉為亮金白。小視窗中，開始與暫停畫面的「出發救援」「繼續救援」按鈕一開啟就看得到。新增布丁狗頭像的分頁圖示與主畫面圖示、社群分享預覽，以及開始／暫停畫面的小標記。主武器光彈多了漸淡光尾，命中時有短暫亮光與小棉絮（系統要求減少動態效果時只留亮光）。救回的小首領或大首領會縮小成戴皇冠的小夥伴，在身邊幫忙 30 秒；寶物名牌只顯示最近幾個（直式最多 3 個、橫式最多 5 個）且不互相重疊。滑鼠移到寶物上停留約 0.5 秒即可拾取，也可以照常點擊；觸控拾取方式不變。在遊戲內的「設定」可選擇開啟「選擇時倒數 10 秒自動決定」；預設關閉，僅適用於升級和武器比較畫面，玩家操作會取消當次倒數。各版本的變更、驗證結果、尚未驗證的項目，以及版本與提交的對照，見 [`CHANGELOG.md`](CHANGELOG.md)。

## 素材與後續修改

`runtime-manifest.json` 記錄目前每個遊戲執行檔的大小與 SHA-256 雜湊。第三方元件各依原授權：Three.js 依 [`vendor/THREE-LICENSE.txt`](vendor/THREE-LICENSE.txt)（MIT）；Kenney 粒子素材依 CC0，見 [授權文字](docs/licenses/)與[素材來源](docs/materials-selection.md)；3DGarden 模型依 3DGarden Licence，見 [場景擺設](docs/garden-props.md)。

修改遊戲時請直接編輯本儲存庫，確認變更後依「版本識別與標注慣例」的發布步驟重新產生 manifest 並驗證。早期歷史與測試可用性請按完整遠端及指定提交核對，不以本機 shallow clone 的缺失判定遠端不存在（見「維護方式與開發來源」）。
