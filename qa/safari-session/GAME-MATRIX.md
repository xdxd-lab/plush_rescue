# Safari 限定遊戲矩陣 QA 候選

本工具準備從唯一受信 Apple WebDriver session 執行 1280×720，然後390×844；第二個是窄桌面滑鼠iframe視口，不是手機。當前環境session5建立失敗、未知session/window未證清，**不因本工具完成而解除BLOCK**。本次只本機實作與純mock，未啟Safari/HTTP/session。

## 來源與斷言

執行前要求完整 `--expected-head`、`--expected-main` SHA，核HEAD/clean、本機origin/main快取相符，並將43manifest條目＋manifest共44來源檔逐blob核對candidate/main/code C321。runner不fetch或查遠端；QA1需在另獲live GO時獨立核遠端main新鮮度，快取不能冒稱遠端現況。版本固定12.6.2、Safari/driver 27.2，不符先BLOCK且不啟driver。

直接載入原 `qa/q3-prep4/q3_runner.py` 的 `run_view` 函式，不改它的來源或核心斷言：Polar start/W移動→pause/settings volume .65保存及reload→Pudding start→shotgun click/main→frostwand hover/offhand→cannon兩手切換→升級引擎值→強制fallen結算/record→Again→三輪pause/restart。原hover雙rAF投影、0.8秒dwell、8秒狀態等待/0.1秒poll均保留；不執行已取消的360情境追查。fixture與forced-fallen是程式setup，不等於自然完整遊玩或真實敗局。

## Safari adapter 與證據

- WebDriver `/url`/refresh是頂層命令，adapter明確轉成自有wrapper頂層導航，wrapper以固定name marker建立同源index iframe；不假設切進frame後refresh會只動child。每新文件檢timeOrigin/marker/origin、child inner精確尺寸、canvas/DPR，以及top frame rect0,0/無transform/scroll/完整可見；不符BLOCK。
- 每次新doc採32→96,96實際W3C mouse calibration，匹配trusted事件/座標；不以synthetic代替。隨後每一個actions或element/click都在前後核單調事件seq，逐步匹配trusted類型、滑鼠投影座標/按鍵值或CSS目標token，缺證立即BLOCK。256 ring只作有限觀測，以seq防截斷游標漏判；校準事件不進原矩陣trusted總數。
- 為捕捉啟動期錯誤，QA server在index HTML回應的head內加入早期input/error觀測script，先於app模組。來源runtime/manifest檔不變，但**受測HTML回應經明示QA轉換**，不宣稱與正式HTML逐byte相同；記來源/served/hook三hash。其他runtime回應原樣，server只提供預先驗hash的manifest白名單與wrapper，不serve QA/reports/repo檔。觀測有時序影響，不外推穩定性。
- 舊add_capture在adapter中只核早期arrays，不再重置或重註冊；導航前另保存doc事件，錯誤不吞。每個斷言透過固定core函式，raw WebDriver返回、每命令progress、新文件geometry/calibration、每步input與原PNG同時存私有run。
- boot/settings-reload/main/weapon-slots/upgrade/settlement/restart/final使用原checkpoint位置且截圖缺失即停；失敗state與failure PNG分別嘗試，前者失敗不跳過後者。Screenshot原圖是top-level automation window，其中iframe的exact rect另記，未裁切或加工；不能拿照片代替事件或引擎斷言。

## 受信與資源

沿受信工具：精確Apple動態簽章/identifier、kernel PID/start/unique/executable及loopback前後pin；OS/Incoming兩個精確HTTPService路徑不視同檔，切換仍漂移。只新POST回傳且後驗通過的SID；遊戲路由只允許同SID必要execute/actions/element/frame/rect/screenshot與自有wrapper URL，禁止外源、其他SID、sessions清單及window/new。script只由固定runner來源提供；不控制普通Safari頁/設定，不signal未知helper。

POST20/40秒同請求drain；晚到ID只清理不進矩陣。每doc導航＋warmup共20秒，原狀態等候8秒、每HTTP後驗在該命令/doc/work剩餘預算內；建立POST的後驗另受工作deadline，不提早截斷40秒response。首錯停第二視口，未跑項保留。普通Assertion FAIL；期限/viewport/信任/工具或清理未證BLOCK，二者分列。

整批含source/version preflight最多600秒工作、660秒總限，保留60秒清理。確切來源檢查先限20秒；剩餘總/工作預算扣除preflight時間。對精確SID finally DELETE及invalid-session核驗；callback失敗仍用reserved cleanup期限。白名單HTTP server/thread/port清理也納總cleanupVerified，未知session不能以driver/port退出冒稱清理成功。只TERM持有的精確driver，signature/HTTP workers精確kill/reap；未知helper不signal。OS/kernel/同步FS非硬即時保證，逾期BLOCK。

## 純mock驗證（無socket/HTTP）

```sh
cd qa/safari-session
/usr/bin/python3 -m unittest -v test_bounded_session.ProbeContracts test_bounded_session.CleanupContracts test_bounded_session.ListenerOwnershipContracts test_listener_evidence test_trusted_service test_game_matrix
```

不跑HTTPContracts。測試覆蓋同session callback在DELETE前、callback錯仍清理、late/no ID不進遊戲、reserved cleanup、origin/route拒絕、wrapper/frame/coordinate/input首錯、PNG缺證、兩view順序/首FAIL停、白名單與server cleanup、boot capture及原核心斷言未改。真Safari native API、Promise/rAF、iframe視口/input、WebGL及清理仍未實測。

## 尚未執行的live命令

必須先有可驗條件變更或未知session/window安全處理，PM才能重評新session GO；工具完成不授權重試。屆時QA1核固定候選與遠端main、GPU交棒及約11分鐘桌面/可能聲音時段，正式審核後最多一次：

```sh
/usr/bin/python3 qa/safari-session/game_matrix.py --run-game-matrix --accept-trusted-local-service --expected-head FULL_CANDIDATE_SHA --expected-main FULL_VERIFIED_MAIN_SHA --output /private/tmp/q3-safari-game-NEW-UNIQUE
```

這次會測試專用automation profile內的音量.65，不改系統或個人profile音量；不能保證無聲，也不構成音色/疲勞驗收。任何未知權限提示、身份/視口/BLOCK或首FAIL即停，不批准提示、不自動重試、不擅關個人頁。QA1依報告做精確owner/group/雙port/worker後audit，QA2只驗同run原圖；不能以Firefox/Chrome或照片代替Safari功能。原retry2/live3/session4/session5與各cleanup=false保留。
