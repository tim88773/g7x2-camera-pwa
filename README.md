# G7x2 濾鏡 PWA 相機（純前端免伺服器）

這是一個專為 **iPhone Safari** 設計的純前端 PWA 相機，使用原生 **WebGL Shader** 在手機本地即時模擬 **Canon G7 X Mark II（美圖秀秀 G7x2 風格）** 的冷白粉嫩膚色與奶油柔光質感。

- **免伺服器、免 Colab、不會斷線**：純靜態 HTML/CSS/JS，部署後 24 小時可用且支援離線開啟。
- **即時預覽 ＋ 拍完即出圖**：所見即所得，按快門直接產生套好濾鏡的高畫質照片，並支援 iPhone 一鍵存入系統相簿。
- **內建 4 種 G7x2 風格與微調滑桿**：`G7x2 冷白`、`G7x2 粉嫩`、`G7x2 閃光`、`G7x2 奶油`、`原圖`，可自訂濾鏡強度、冷白粉嫩度、奶油柔光、亮度。
- **支援從相簿選圖套濾鏡**：既有照片也能直接套用你的 G7x2 配方再輸出。

---

## 一、如何 2 分鐘免費部署到網路（提供 iPhone HTTPS 連線）

> iPhone Safari 規定必須在 **HTTPS** 網址下才允許網頁開啟相機，因此將這個資料夾放到任一免費靜態託管服務即可：

### 方法 A：Netlify Drop（最簡單，拖曳資料夾就上線）
1. 打開 [https://app.netlify.com/drop](https://app.netlify.com/drop)。
2. 直接把整個 `g7x2-camera-pwa` 資料夾拖曳到網頁裡。
3. 幾秒後就會獲得一個免費的 `https://xxxx.netlify.app` 網址！

### 方法 B：GitHub Pages 或 Cloudflare Pages
1. 將 `g7x2-camera-pwa` 內的所有檔案上傳到一個 GitHub Repository。
2. 在 GitHub Repo 的 **Settings → Pages** 開啟部署（或連結到 Cloudflare Pages）。
3. 取得免費的 `https://你的帳號.github.io/專案名稱/` 網址。

---

## 二、如何安裝到 iPhone 主畫面（像原生 App 一樣使用）

1. 用 iPhone 內建的 **Safari** 打開你部署好的 HTTPS 網址。
2. 點擊底部工具列中間的 **「分享」圖示**（方框加向上箭頭）。
3. 往下滑選擇 **「加入主畫面」** → 點右上角 **「新增」**。
4. 回到 iPhone 桌面，點開 **「G7x2 相機」** 圖示，就會以全螢幕無網址列的 App 模式啟動！
5. 允許相機權限後即可即時預覽 G7x2 濾鏡，拍完點 **「儲存到相簿」→「儲存影像」**（或長按成品圖選「加入照片」）即可存進系統相簿。

---

## 三、電腦本機預覽方式

如果想先在電腦測試（`localhost` 也允許開啟網路攝影機）：

```bash
cd g7x2-camera-pwa
python -m http.server 8080
```

接著用瀏覽器打開 `http://localhost:8080` 即可體驗。
