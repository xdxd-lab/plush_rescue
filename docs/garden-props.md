# 場景擺設 · 素材來源

| 遊戲場景 | 素材 | 放置方式 |
|---|---|---|
| 三張地圖 | [Vintage Street Light](https://www.3dgarden.app/model/vintage-street-light)（3DGarden） | 替換原路燈外觀，原本打光位置不變。 |
| 荒廢溫室花園 | 溫室工作臺小盆栽 greenhouse-workbench-pot（自製） | 兩處工作台上的一盆裝飾，保留其他盆栽。 |
| 月光遊樂場 | 糖果攤螺旋棒棒糖 midway-spiral-lollipop（自製） | 糖果車朝向玩家的一側，藍莓糖體配檸檬色螺旋。 |
| 月光遊樂場 | 遠景熱氣球 midway-sky-balloon（自製） | 遠景擺設，不投射、不接收陰影。 |

## 自製素材

盆栽、棒棒糖與熱氣球是本專案原創的模型，存放在本專案的 3D_Assets 素材庫（`plush_rescue/props/`，commit `e2276c7`），採用以下一般版 v01：

- `greenhouse-workbench-pot__Dot-1__20261204-193004__v01`：568 三角面
- `midway-spiral-lollipop__Dot-3__20261207-042213__v01`：616 三角面
- `midway-sky-balloon__Dot-2__20261207-061125__v01`：988 三角面

這三件由擁有者授權用於本遊戲。3D_Assets 本身沒有 LICENSE，不開放第三方再使用或轉散布。

素材是靜態網格、純色材質，沒有貼圖、骨架或動畫。打包時把每個材質的顏色寫成頂點色，每件合成一組網格，也就是一次繪製。棒棒糖的 clearcoat 光澤不保留。為了沿用地圖原本的位置與比例，每件依被替換模型的高度等比縮放。熱氣球 988 面，未再降面：比原模型的 1,982 面已少一半，一般降面也容易破壞球囊輪廓。

## 3DGarden 素材

路燈來自 [3DGarden](https://www.3dgarden.app/)，依 [3DGarden Licence](https://www.3dgarden.app/licence) 轉換供遊戲使用，未更改模型權利歸屬。公開遊戲只含轉換後的配色與網格，不必連上 3DGarden，也不含原始下載包。原始 Draco 檔只在離線整理時解碼，路燈資料從前一版打包結果原樣沿用，並以雜湊值核對。

## 載入方式

遊戲以共用幾何與靜態實例繪製，每張地圖 1 至 3 組。遊戲不下載 WebAssembly 解碼器或外部貼圖，也沒有新增逐幀動畫或碰撞體。場景邊界、玩家出生點、六個原本的障礙、遊戲規則和音效都不變。

工具 tools/pack-garden-props.py 只用 Python 標準函式庫，可由同一批素材重建資料，輸出逐位元組相同。
