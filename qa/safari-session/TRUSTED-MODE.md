# 受信 Apple WebDriver 服務模式（session-only 候選）

此模式不要求 launchd 的 HTTPService 是本次 driver 後代，也不宣稱服務歸本工具所有。它信任目前 macOS／Apple 安裝及正常本機環境，僅接受執行中 Apple 簽章且 identifier 精確匹配的 WebDriver driver／HTTPService。舊 `bounded_session.py` 親緣 guard 保留；新模式必須明確 opt in。

## 驗證及操作邊界

1. 從自己直接啟動的 `/usr/bin/safaridriver` 取 PID/start/kernel unique/argv。所有 HTTP 前後核該 driver 未漂移、listener 僅 loopback；listener 執行檔需由 kernel `proc_pidpath` 取得且對應系統 WebDriver HTTPService（或自己的 driver），不憑 argv／服務名稱放行。
2. 用獨立限時子程序呼叫動態 `SecCodeCopyGuestWithAttributes(NULL, pid)` 與 `SecCodeCheckValidity`，requirement 是 `anchor apple and identifier "com.apple.safaridriver"` 或 `com.apple.WebDriver.HTTPService`。這是執行中 code 的驗證，並非僅對路徑執行 codesign；驗證前後重讀完整 kernel identity/executable。PID/kernel unique/start/簽章/路徑/listener endpoints 任一漂移或不可讀即 BLOCK。具體 native API 在本候選只經 mock，實際可用性未驗。
   HTTPService只允許工具常數明列的兩個精確kernel executable路徑：Preboot/Cryptexes/OS及Preboot/Cryptexes/Incoming/OS下的同一WebDriver.framework/Versions/A/HTTPService檔名。兩者不是同一inode，不能刪Incoming前綴視為同檔，也不推論內容／版本等價。每個路徑仍必須獨立通過同一活體Apple簽章要求及PID/kernel unique/path/listener前後pin；允許集合內互換仍視為漂移，其他prefix/suffix/bundle/Versions路徑一律BLOCK。
3. 第一個成功信任的 listener instance 與 endpoints 固定，後續 GET/POST/DELETE 前後必須相同。此檢查和 connect 非原子，無法抵禦同權限惡意本機程序競爭；不宣稱連線級原子認證或 driver→XPC實例歸屬。
4. 只允許一次 GET `/status`（run實際只送一次）與唯一 POST `/session`，以及這次成功回應經後驗後採用的精確 ID 的 handles／DELETE／invalid-session讀回。禁止 sessions 清單、猜ID、個人頁導航、window/new、設定及音訊操作。Apple WebDriver automation window 與一般瀏覽資料隔離；普通 Safari 新視窗不視為同等隔離。
5. POST 沿20秒 soft／40秒 hard單請求drain；晚到有效ID仍精確DELETE，結果保留建立逾時BLOCK。無ID、截斷、後驗身分漂移時保留unknown/BLOCK；回應原件保存但不採用不可信ID、不向漂移後的服務DELETE、不自動重試。未知session可能留automation window，交PM／使用者；不擅自關窗。
6. 清理只TERM精確owned driver（首次身份讀取失敗僅持有的直接未reap子程序），不signal任何HTTPService/helper或Safari。記自己driver/group、port、HTTP worker退出、精確session失效。觀察服務不加入owned清單，不用helper消失冒稱ownership或全機XPC清零。

共用90秒monotonic預算，listener readiness最多10秒（只讀lsof等待，不重送HTTP）；簽章worker每次最多3秒且截短到共用deadline。session階段保留10秒給程序/port清理。同步FS/kernel與OS排程不是硬即時保證，超時BLOCK。未知權限/視窗提示即停，不批准；不需為此改Full Access或Safari設定。

每次HTTP後驗整組snapshot共3秒，需依序驗driver及listener；慢機或native API首次載入可能在此fail-closed。這屬工具預算／身分驗證未完成，不據此宣稱Safari不支援。是否調整預算須先看原始階段證據，不能自動延長／重試。

## 離線驗證（純mock，無socket／HTTP）

```sh
cd qa/safari-session
/usr/bin/python3 -m unittest -v test_bounded_session.ProbeContracts test_bounded_session.CleanupContracts test_bounded_session.ListenerOwnershipContracts test_listener_evidence test_trusted_service
```

原有 HTTPContracts 另含localhost integration，本輪不執行。新測只以mock動態Security API、kernel identity、lsof及transport覆蓋正例與偽簽章、PID重用、前後漂移、不同ID、晚到ID及無ID。離線PASS不等於native簽章API／Safari session／cleanup或遊戲矩陣PASS。

## 一次有界live方案（未執行）

PM／使用者先確認接受上述正常受信本機與非原子限制，安排最多約2分鐘桌面時段；可能出現Safari automation window／系統提示。固定SHA/hash由QA1獨立核，正式執行審核依環境流程；不批准未知權限。唯一session-only命令：

```sh
/usr/bin/python3 qa/safari-session/trusted_service.py --run-trusted-session-probe --accept-trusted-local-service --output /private/tmp/q3-safari-trusted-NEW-UNIQUE
```

output須全新。90秒內成功則只記session建立、精確DELETE/失效及資源結果，不跑遊戲；任一BLOCK即本批停止。執行後QA1獨立核記錄中的精確driver/group/port，不signal未知helper。無ID或未確認automation window狀態須交回PM，不把driver退出算session清理成功。若不接受本機服務信任範圍，維持BLOCK或由使用者另選獨立OS使用者/設備；不自動新增依賴。

## 原始依據

- 本機 macOS SDK `Security.framework/Headers/SecCode.h`：NULL host可取得執行中dynamic code；`SecCodeCheckValidity`驗dynamic狀態、host及requirement，對修改檔案來源具有防護。`CoreFoundation` headers定義CFNumberIntType=9、UTF8=0x08000100。
- [Apple Testing with WebDriver in Safari](https://developer.apple.com/documentation/webkit/testing-with-webdriver-in-safari)：本機server由XPC承載。
- [Apple About WebDriver for Safari](https://developer.apple.com/documentation/webkit/about-webdriver-for-safari)：隔離automation windows及中斷限制。
- [Apple SecCodeCheckValidity](https://developer.apple.com/documentation/security/seccodecheckvalidity(_:_:_:))；[Apple SecCodeCopyGuestWithAttributes](https://developer.apple.com/documentation/security/seccodecopyguestwithattributes(_:_:_:_:))。

舊retry2及live3原始BLOCK／cleanup=false保持原狀，不以本工具增加而回寫成功。
