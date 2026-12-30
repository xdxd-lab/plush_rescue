# Plush Rescue
靜態 WebGL 遊戲，無建置步驟；main 根目錄即正式站，合併後自動部署。
架構見 docs/architecture.md，流程見 CONTRIBUTING.md，需要時再讀。
## 檢查
python3 verify-export.py
node --test qa/*.test.mjs
node qa/ui-smoke.mjs
改到輸入、版面、對話框或 WebGL 時加跑 node qa/browser-chrome.mjs --dialogs
Node.js 版本需求見 README。
環境缺少 Chrome 等工具時，註明哪些檢查未執行，不可當作通過。
## 規則
改到遊戲檔案後執行 python3 qa/regenerate-manifest.py。
新增 JS 模組要在 index.html 標 data-tier，並加入 qa/regenerate-manifest.py 的 RUNTIME。
新玩法用 Game 選項開關；關閉時狀態與亂數順序不變。state-signature goldens 不可重產。
crowd.js 快取敵人外觀；執行中改材質、可見性或子物件要讓快取失效。
新敵人、武器或特效要加入 shader-warmup.js。
新增 Chrome 檢查要同步 qa/chrome-q2-validation.mjs 的 matrixNames。
版本號同步 build-info.json、main.js、index.html、CHANGELOG.md、README.md；source_commit 是發布提交的父提交，tag 放在發布提交而非合併提交。
舊文件提到的鎖定模組已於 v12.17.0 解除。
文件用正體中文，只寫有輸出可查的結果，並列出未驗證項目。
儲存庫公開，不放本機路徑、個資或金鑰。
