# 待辦與議題索引

更新快照：2026-11-17，v12.6.2 GitHub Release／Pages與Sites版本24已交付；E7以桌面穩定暫停提交減量及已測功能為有限完成範圍。2026-12-09 補記：v12.7.0～v12.11.0 已發布，S2、Q3、D4 狀態依下表更新。2026-12-10 補記：v12.12.0 已發布，V3（#11）已結案；v12.13.0 為打磨與 D4 文件結案輪。2026-12-12 補記：Safari 自動化因 XPC 架構限制不可用，改留待測項目清單（見 [safari-test-items](safari-test-items.md)）。2026-12-29 補記：v12.13.0 已發布；v12.14.0（自製場景擺設）已發布；Safari 頁面自測通過，音訊聽感與真人輸入待驗。此索引使用固定代號；發布與結案的最新狀態以各 GitHub Issue 為準。

建立 Issue 是保留需求與決策紀錄，**不代表所有提案都已批准實作**。先前已授權 D1、D2、R1、R2、E5、Q5、Q3、E4、R4、V2，以及 Q2、Q6、D4、S3；前批已授權 V4、E6、D3、D4、Q3；本版僅E7桌面暫停提交改善，V3不併入。D4改按需評估，歷史議題保留，其他工作另行安排。P1 為優先，括號標記適用時機；P2 為後續改善，P3 為探索。

## 未排程玩法提案（2026-11-28，台灣時間）

記錄基準：v12.10.0。以下僅留給往後開發，不代表已排程、實作或發布。

### 危急時刻：不只打魔王

- 讓危機也可以由大量衝鋒布偶同時入場引發，不需要每次靠魔王。後期可考慮同時出現兩到三個魔王。
- 日後試作時，先比較單一衝鋒群與多魔王同場。要讓玩家看懂從哪裡來、還有哪裡可躲，再決定預警、出場時點、數量與是否疊加。

### 降落傘傘兵：打天空，就少一分地面火力

- 傘兵以降落傘空降。考慮讓選擇攻擊空中傘兵的武器朝天，該次攻擊不命中地面敵人。用途是讓玩家取捨：趁早攔截，還是先處理地面壓力。
- 傘兵若順利落地，可考慮先蓄勢並給清楚提示，再開始衝鋒；不是一碰地就立刻衝刺。
- 待決定：哪些武器能對空、如何切換目標、落點提示與蓄勢時間。日後至少驗證對空攻擊不誤傷地面，以及落地後能辨識蓄勢再衝鋒的過程。

## 已轉為議題的項目

初次移轉21項；D1、D2、E4、E5、桌面範圍 Q5、R4、V2 首階段與 S3 同機保全完成後保留議題作紀錄，不改動固定代號。R1／R2的私密備份位置、會話識別與密碼等只留在安全本機，不貼到公開議題。

| 代號 | 重要程度 | 事項 | 狀態快照 | 議題 |
|---|---|---|---|---|
| E4 | P2 | 繼續拆分 main.js | 已完成／v12.5.1 | [#1](https://github.com/xdxd-lab/plush_rescue/issues/1) |
| E5 | P2 | Core 整理與決定性測試 | 已完成／v12.5.1 | [#2](https://github.com/xdxd-lab/plush_rescue/issues/2) |
| E6 | P2 | 建立渲染效能預算 | 桌面受控基準與暫定預算首階段驗收完成／v12.6.1；跨環境校準未驗 | [#3](https://github.com/xdxd-lab/plush_rescue/issues/3) |
| E7 | P2 | 暫停時的繪製與耗電 | 桌面stable-paused減少提交及已測功能完成／v12.6.2兩站交付；依澄清耗電未驗非目前待辦或結案前置，不宣稱省電；手機／長局等未驗限制保留，議題狀態見連結 | [#4](https://github.com/xdxd-lab/plush_rescue/issues/4) |
| Q2 | P2 | 瀏覽器測試納入 CI | Linux 單／雙輪診斷及主線單尺寸 Chrome gate／Pages 部署驗收通過；範圍見議題 | [#5](https://github.com/xdxd-lab/plush_rescue/issues/5) |
| Q3 | P1 | 補齊 Safari 與窄視窗跨瀏覽器回歸 | v12.6.1 Firefox 最後三尺寸確認通過，但保留360 hover逾時追蹤；Safari等遠端自動化設定；2026-12-09 safaridriver 建立 session 逾時，Safari 仍未驗；2026-12-29 v12.14.0 以頁面自測在桌面 Safari 27.2 通過 42 項，音訊聽感、選單外觀與真人輸入待驗，見 [safari-test-items](safari-test-items.md) | [#6](https://github.com/xdxd-lab/plush_rescue/issues/6) |
| Q4 | P1 | 手機實機與長時間效能驗證 | 等設備 | [#7](https://github.com/xdxd-lab/plush_rescue/issues/7) |
| Q5 | P2 | 可讀性、遮擋與減少動態效果 | 桌面限定驗證完成／v12.5.1，遮擋與真機限制見 QA 紀錄 | [#8](https://github.com/xdxd-lab/plush_rescue/issues/8) |
| Q6 | P2 | 真人平衡與長局測試 | 可重現 core-only 長局基準與試玩表已備妥；真人驗收未完成 | [#9](https://github.com/xdxd-lab/plush_rescue/issues/9) |
| V2 | P2 | 粒子與特效素材整合 | 首階段命中 star_09 試點完成／v12.6.0；其餘 17 格未接入 | [#10](https://github.com/xdxd-lab/plush_rescue/issues/10) |
| V3 | P3 | 背景音樂與音效 | 已完成／v12.12.0（Release 2026-12-09）；2026-12-10 議題結案。旋律、節奏與音色經使用者試聽接受；首領曲依 BS.1770 量測校準為比一般曲低 3 LU，校準後聽感未再經使用者試聽；實體手機、Safari、Firefox 未驗 | [#11](https://github.com/xdxd-lab/plush_rescue/issues/11) |
| V4 | P2 | WebGL 啟動失敗復原 | 首次建構失敗之重試／指引與四尺寸真瀏覽器驗證完成／v12.6.1 | [#12](https://github.com/xdxd-lab/plush_rescue/issues/12) |
| S2 | P1（商用前） | 專案 LICENSE 與商用 IP 策略 | 2026-12-09 加入保留所有權利的 LICENSE，不授權他人使用；第三方元件各依原授權。角色與品牌權利待釐清，商用 IP 策略未定 | [#13](https://github.com/xdxd-lab/plush_rescue/issues/13) |
| S3 | P2 | 品牌原圖與衍生流程保全 | 原圖核對與限定同機副本完成；逐位元重製未驗、離機另由 R1／R2 追蹤 | [#14](https://github.com/xdxd-lab/plush_rescue/issues/14) |
| R1 | P1（清理前） | 更新專案與環境安全備份 | 非私密專案快照已準備；私密／離機保存方式待選 | [#15](https://github.com/xdxd-lab/plush_rescue/issues/15) |
| R2 | P1（清理前） | 執行隔離還原演練 | 同機非私密專案分項通過；完整環境／離機待驗 | [#16](https://github.com/xdxd-lab/plush_rescue/issues/16) |
| R4 | P2 | 素材重建路徑可搬移化 | 可攜工具、來源、授權與獨立像素重建完成／v12.6.0 | [#17](https://github.com/xdxd-lab/plush_rescue/issues/17) |
| D1 | P2 | 補齊可驗證的歷史 Tags 與 Releases | 本輪補建完成，保留紀錄 | [#18](https://github.com/xdxd-lab/plush_rescue/issues/18) |
| D2 | P2 | 建立固定代號 GitHub 議題追蹤 | 索引與議題移轉完成，保留紀錄 | [#19](https://github.com/xdxd-lab/plush_rescue/issues/19) |
| D3 | P2 | 雲端舊保存版本與資料保留 | 保留當前及全部歷史；清理能力與相應保全待確認 | [#20](https://github.com/xdxd-lab/plush_rescue/issues/20) |
| D4 | P2 | 持續核對歷史文件文義 | 本輪再核對CI歷史／保留方案／新驗證範圍；2026-12-09 再核對 v12.7～v12.11 版本歸屬、已刪分支引用與公開路徑；2026-12-10 再核對 v12.12.0（音樂、響度、陰影、HUD）反映、版本／tag／Release 與測試數、連結及公開路徑，持續未完成 | [#21](https://github.com/xdxd-lab/plush_rescue/issues/21) |

## 移轉前已完成的項目

這9項已有發布或本機驗證紀錄，不為了補齊數字另建歷史Issue。

| 代號 | 完成內容 | 完成版本／範圍 |
|---|---|---|
| E1 | 第一階段main.js拆分與smoke解耦 | v12.4.1 |
| E2 | 鎖定模組護欄 | v12.4.1 |
| E3 | 材質預熱與防護 | v12.5.0 |
| Q1 | 瀏覽器測試尺寸篩選 | v12.4.1 |
| V1 | 衝刺預警對比 | v12.5.0 |
| S1 | 素材來源與授權核對 | 截至 v12.5.0 尚未接入 runtime；V2 首階段於 v12.6.0 接入 |
| R3 | 復原指南更新 | v12.5.0；不是備份／演練完成 |
| H1 | 四角色終端身分驗證 | 本機驗證完成，私人識別資訊不公開 |
| H2 | 本機協作名冊 | 本機維護完成，後續重啟仍需更新 |

版本與驗證範圍見 [CHANGELOG](../CHANGELOG.md)、[QA](../qa/README.md)，復原流程見[開發環境復原](../開發環境復原.md)。

## 維護規則

- 新增工作沿用現有代號或接續新增，不因排序變更代號；先以標題中的`[代號]`去重。
- 每個議題保留優先級、狀態、驗收條件、相依與公開依據。已完成、提案、等設備與待決定要分開。
- 關閉議題需有可核對的成果與限制；同機演練不能當作離機或另一設備成功。
- 不公開私人備份、會話、登入憑證或實際加密密碼；公開議題僅記錄可公開的範圍與結果。
- D4依使用者要求保持未完成，本輪做過一次不代表永久完成。

本批 Q2／Q6／D4／S3 的結果與限制見[後續驗證紀錄](quality-audit-2026-11-12.md)。Q2 先前失敗與排隊紀錄保留；主線 Chrome 部署依賴、限定驗證範圍與最終啟用證據見該紀錄及議題。

後續 V4／E6／D3／D4／Q3 批次：[最終驗證與原始Firefox逾時限制](validation-v12.6.1.md)、[桌面限定效能基準](render-baseline-2026-11-12.md)、[雲端保留方案](retention-review-2026-11-12.md)。Safari 本輪 session 仍被 Allow remote automation 阻擋，未列通過；Q3、D3、D4 持續開啟。

D3／D4 本輪限定盤點見[雲端歷史保留與文件核對](retention-review-2026-11-12.md)；兩項仍保持開啟，未刪除保存版本、分支或來源歷史。
