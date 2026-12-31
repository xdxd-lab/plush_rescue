# 場景擺設 · 素材來源

| 遊戲場景 | 素材 | 放置方式 |
|---|---|---|
| 三張地圖 | [Vintage Street Light](https://www.3dgarden.app/model/vintage-street-light)（3DGarden） | 替換原路燈外觀，原本打光位置不變。 |
| 荒廢溫室花園 | 溫室工作臺小盆栽 greenhouse-workbench-pot（自製） | 兩處工作台上的一盆裝飾，保留其他盆栽。 |
| 月光遊樂場 | 糖果攤螺旋棒棒糖 midway-spiral-lollipop（自製） | 糖果車朝向玩家的一側，藍莓糖體配檸檬色螺旋。 |
| 月光遊樂場 | 遠景熱氣球 midway-sky-balloon（自製） | 遠景擺設，不投射、不接收陰影。 |
| 鈕扣街坊庭院 | 市集木貨架 courtyard-market-rack（自製） | 取代兩座貨架島的程序貨架框，架上木箱、毛線與布料不變。 |
| 荒廢溫室花園 | 溫室澆水壺 greenhouse-watering-can（自製） | 取代場邊巨型澆水壺，放大 4.85 倍，壺嘴朝向場內。 |
| 荒廢溫室花園 | 溫室工作桌 greenhouse-worktable（自製） | 取代三座盆栽工作台的桌腳與桌面，依原桌面高度等比縮放；下層隔板、盆栽與花架不變。 |
| 鈕扣街坊庭院 | 小鎮入口三角旗串 courtyard-pennant-line（自製） | 七段 4 公尺旗串取代入口的程序繩索與 18 面三角旗。 |
| 月光遊樂場 | 月光售票亭 midway-ticket-kiosk（自製） | 取代程序售票亭的亭身、條紋屋頂與月亮招牌，原碰撞範圍與底座不變。 |
| 月光遊樂場 | 旋轉木馬頂篷 midway-carousel-canopy（自製） | 取代程序圓錐頂、兩道圓環與 28 顆燈泡；20 顆琥珀燈珠沿用原燈泡的暖色自發光。 |
| 鈕扣街坊庭院 | 貨運木箱 courtyard-shipping-crate（自製） | 取代前景木箱堆的三個程序木箱，位置、大小與角度不變；貨架上與場邊的木箱仍是程序模型。 |
| 月光遊樂場 | 糖果推車 midway-confection-cart（自製） | 取代程序糖果車的車身、車輪、支柱、條紋遮篷、糖球、布簾與月亮招牌，放大 1.2 倍；螺旋棒棒糖與原碰撞範圍不變。 |

## 自製素材

除路燈外，所有擺設都是本專案原創的模型，存放在本專案的 3D_Assets 素材庫（`plush_rescue/`，commit `bb856e3`），採用以下一般版 v01：

- `props/greenhouse-workbench-pot__Dot-1__20261204-193004__v01`：568 三角面
- `props/midway-spiral-lollipop__Dot-3__20261207-042213__v01`：616 三角面
- `props/midway-sky-balloon__Dot-2__20261207-061125__v01`：988 三角面
- `environments/courtyard-market-rack__Dot-3__20261207-022148__v01`：516 三角面
- `props/greenhouse-watering-can__Dot-3__20261207-012000__v01`：760 三角面
- `environments/midway-ticket-kiosk__Dot-2__20261207-021403__v01`：1,316 三角面
- `environments/midway-carousel-canopy__Dot-3__20261207-082203__v01`：1,322 三角面
- `environments/greenhouse-worktable__Dot-3__20261207-025129__v01`：448 三角面
- `environments/courtyard-pennant-line__Dot-2__20261207-051133__v01`：312 三角面
- `props/courtyard-shipping-crate__Dot-2__20261207-024402__v01`：420 三角面
- `props/midway-confection-cart__Dot-2__20261207-071225__v01`：1,170 三角面

這些模型由擁有者授權用於本遊戲。3D_Assets 本身沒有 LICENSE，不開放第三方再使用或轉散布。

素材是靜態網格、純色材質，沒有貼圖、骨架或動畫。打包時套用節點變換，把每個材質的顏色寫成頂點色，每件合成一組網格，也就是一次繪製；明顯自發光的部分（頂篷燈珠）另成一組，用共用的暖色發光材質。棒棒糖的 clearcoat 光澤不保留；售票亭底座極弱的自發光也不保留。盆栽、棒棒糖與熱氣球依被替換模型的高度等比縮放，以沿用地圖原本的位置與比例；後來加入的各件保持公尺單位，由地圖決定縮放；旗串的原點是左端懸掛點。熱氣球 988 面，未再降面：比原模型的 1,982 面已少一半，一般降面也容易破壞球囊輪廓。

擺設都不投射陰影，以免遮住角色與掉落物；遠景熱氣球也不接收陰影。

## 3DGarden 素材

路燈來自 [3DGarden](https://www.3dgarden.app/)，依 [3DGarden Licence](https://www.3dgarden.app/licence) 轉換供遊戲使用（轉換後資料在 `garden-prop-data.js`），未更改模型權利歸屬。公開遊戲只含轉換後的配色與網格，不必連上 3DGarden，也不含原始下載包。原始 Draco 檔只在離線整理時解碼，路燈資料從前一版打包結果原樣沿用，並以雜湊值核對。

## 載入方式

遊戲以共用幾何與靜態實例繪製：鈕扣街坊庭院 4 組、荒廢溫室花園 4 組、月光遊樂場 7 組。重複擺放的貨架、工作桌、旗串與木箱各共用同一組實例。各地圖擺設合計不超過 6,000 三角面（目前 5,116／3,560／5,572），月光遊樂場已接近上限。遊戲不下載 WebAssembly 解碼器或外部貼圖，也沒有新增逐幀動畫或碰撞體。場景邊界、玩家出生點、六個原本的障礙、遊戲規則和音效都不變。

工具 tools/pack-garden-props.py 只用 Python 標準函式庫，可由同一批素材重建資料，輸出逐位元組相同。
