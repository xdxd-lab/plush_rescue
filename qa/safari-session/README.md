# Safari session 建立與清理診斷（僅 QA）

此工具針對一次 `POST /session` 的 20 秒 client timeout：同一請求先等待 20 秒，再 drain 至開始後 40 秒的固定截止。沒有第二次 POST，也不查詢所有 session、不猜 session ID。若晚到 ID 可辨，僅對該 ID 讀取 window handles、送 DELETE Session，再讀回 `invalid session id`。即使清理成功，超過 20 秒的建立仍為 BLOCK。

使用者已確認開啟 Remote Automation；目前 UI 的啟用狀態不回溯證明舊 POST 當時的設定。先前 retry2 無 HTTP 回應／session ID 的原始 BLOCK 與 cleanup=false 保留；精確 owner 後續 audit 通過是另一時間點的證據。這個工具的離線測試不提供 Safari 能力或舊逾時根因結論。

`bounded_session.py` 是獨立的 session-only 客戶端，不執行遊戲矩陣、導航或音訊，不修改 Safari 設定，也不關閉個人視窗。沒有 ID 時，session 狀態保留 unknown，總結果與 session cleanup 都不通過。即使 owned driver／port 已退出，也不能將其冒稱 session 清理成功。

## 固定預算與證據

- 共用 monotonic 預算 90 秒；driver ready 最多 10 秒。建立 soft/hard 為 20/40 秒；同一個 HTTP worker 持續 drain 到 40 秒，不以 retry 延長。網路截止後另外最多 0.5 秒回收精確 worker，仍受共用截止限制。Session handles 5 秒、DELETE 10 秒、失效驗證 5 秒；所有請求、ps/lsof、driver wait 依剩餘預算截短，session 階段保留至少 10 秒給 driver／port 清理。一般 OS 排程、同步檔案系統寫入與 kernel 呼叫無法由 Python 保證即時截止；若超過預算仍記 BLOCK，不宣稱硬即時保證。
- 每個 HTTP worker 都是獨立、精確持有的子程序；絕對截止時 kill/reap 該 worker，防止慢 headers 或滴流 body 延長 socket timeout。最多讀取 64 KiB，不跟隨 redirect、不使用 proxy。
- 僅啟動自己的 `/usr/bin/safaridriver --port <獨立 loopback port>`；任何 HTTP 之前均核 listener 為該 driver 或可證明 parent chain 的後代，記 PID／PPID／PGID／start／argv 與 kernel unique ID。Safari XPC 若 parent 為 launchd 而無法證明所屬，會在 `/status`／POST 前 BLOCK；不以名稱或相同 port 當作足夠關聯。清理只對同一身分的 owned driver 發 TERM；若首次身分查詢失敗，僅回收仍持有且未 reap 的直接 Popen 子程序，整體仍 BLOCK。helper 不發訊號、不廣殺程序。
- listener 身分核對與 HTTP connect 不是原子操作；不能承諾抵禦惡意本機程序在兩者之間競爭替換服務。工具不掃描或控制無法證明關聯的 Safari 個人視窗／XPC。
- Session ID 只能來自該 POST 的有效 W3C 回應。記錄該 session 的 handles，DELETE 後確認失效；這是該 session 視窗的協定證據，不是全機 Safari 視窗盤點。
- 每一個 session request 前重新查 listener，以納入建立 session 後出現的可證 helper；最後核記錄的 PID、owned group 都 absent、port connect refused／listener 空／可重新 bind，以及每個 worker 已 reap。這只涵蓋已識別 listener、owned group 及已刪除的精確 session，未聲稱全機無其他 XPC。任一缺證都保留 BLOCK／cleanup=false，不自動重試。權限／未知提示、失敗及未跑項由 QA 回報 DEV／PM。

## 離線驗證

```sh
python3 -m unittest discover -s qa/safari-session -p 'test_*.py' -v
```

測試只用 scripted responses、localhost mock HTTP server 與 mocked driver，涵蓋正常／晚到 ID、無 ID、異常回應、DELETE／失效驗證失敗、慢 headers、超大回應、PID 身分漂移、helper 存活與 port bind 失敗。不啟動 Safari。

### XPC 拒絕證據增補

目前 guard 不變；未能證明 listener 為 driver／可證後代，仍在任何 HTTP 前 BLOCK。這是所屬證據不足，不推論 XPC 不是正常 Safari 架構。Rejected listener 永不加入 `ownedProcesses`，不獲得 signal 權限，也不因新增診斷資料自動放行。

每次查核以 `listenerEvidence` 保存 port、driver 精確身分、時間、lsof 命令與原 stdout/stderr，以及已處理 listener 行的原件、PID、逐步 parent chain、每次身分讀取與錯誤。遇第一個拒絕行即停止；後續行只留在 lsof 原文，不再額外查 PID。身分讀取保留 ps 原件、PPID／PGID／start／argv、kernel unique ID，以及可取得的 executable path／讀取失敗。原文字段最多 64 KiB，超過時標示原 bytes 與 truncated；無法讀取則 unavailable，不補猜。這些原件可能含本機使用者與路徑，只留私有 run 目錄，不直接公開。

拒絕時透過具證據的例外與 report 中的同一紀錄嘗試落盤，先於外層 cleanup；正常可寫檔案系統上，即使 cleanup 另有錯誤也可讀拒絕原因。若存檔失敗，無法保證持久性且整體仍 BLOCK，不冒稱證據已保存。沒有新增簽章、launchctl、私有 XPC 或責任程序 API 查詢；目前沒有可證第三方 `driver instance → HTTPService instance` 關聯，因此這些欄位僅供獨立診斷，不能當可信關聯或可清理未知 helper 的證明。

本次 evidence 增補驗證可完全不開 socket／HTTP；以下僅 scripted responses 及 mocked process，與原有 localhost integration 測試分列：

```sh
cd qa/safari-session
/usr/bin/python3 -m unittest -v test_bounded_session.ProbeContracts test_bounded_session.CleanupContracts test_bounded_session.ListenerOwnershipContracts test_listener_evidence
```

原 c1 live3 及 retry2 的 BLOCK／cleanup=false 保留，不以離線結果回寫。未來任何 driver-only 取證或 session run 都需另排，這次增補本身不啟動或重試。

## 未執行的 live 命令

須先由 PM 安排短桌面時段；Safari 可能出現自動化視窗或系統提示。操作者不可批准未知權限，不碰個人頁。使用系統 Python 3（需 3.9+），從固定工具候選執行：

```sh
python3 qa/safari-session/bounded_session.py --run-session-probe --output /private/tmp/q3-safari-session-UNIQUE
```

output 必須是全新目錄；預設不執行。若沒有 session ID，工具只關閉精確 owned driver，記錄未確認的 session，交回 PM／使用者；不以隨意關窗補清理。本機正式審核及一次 live run 授權另由 PM 決定。本次僅離線準備，不能宣稱真 Safari session／window／cleanup PASS。

參考：[W3C Delete Session](https://www.w3.org/TR/webdriver2/#delete-session)、[Apple Safari WebDriver](https://developer.apple.com/documentation/webkit/testing-with-webdriver-in-safari)。
