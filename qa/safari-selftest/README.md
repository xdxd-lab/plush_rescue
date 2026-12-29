# Safari 頁面自測

`safaridriver` 受 XPC 所屬限制而不能用（見 [Safari 待測項目](../../docs/safari-test-items.md)）。這組工具改由真實 Safari 開啟本機頁面，頁面在同源 iframe 內操作遊戲並把結果回報本機伺服器；不控制瀏覽器、不改 Safari 設定，也不碰正式站的紀錄。

```sh
python3 -I qa/safari-selftest/serve.py . 47813 /tmp/plush-safari-out
open -a Safari http://127.0.0.1:47813/__h/harness.html   # 自動檢查，約 40 秒
open -a Safari http://127.0.0.1:47813/                    # 真人操作；記錄音訊、輸入與切換分頁
```

- 結果在輸出目錄的 `report.jsonl`、`manual.jsonl`，3D 畫布截圖為 PNG。
- 自動檢查期間保持該分頁可見且不要操作；失去焦點會讓遊戲暫停，相關檢查會失敗。
- 1280×720、390×844、360×640 是 iframe 尺寸，不是手機。輸入為合成事件，不能代表真實滑鼠、觸控板或觸控；畫布截圖不含 HUD 與選單。
- 只有首頁會注入 `inject.js`（錯誤、焦點與音訊狀態紀錄），其他檔案原樣提供。
