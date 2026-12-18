# Python 外送大戰（前端）

大學 Python 課用的 3D 外送騎士程式對戰平台：在國北教大周邊的真實地圖上，用 Python 寫裝備函式和戰術 `decide(state, memory)`，和電腦騎士、同學比誰賺得多。後端在 Cloudflare Workers（py-delivery-war），本存放庫只放前端檔案，沒有學生資料，也沒有參考解原始碼（比賽引擎以編譯後的位元碼 `assets/engine.bin.txt` 提供）。

## 素材與授權
- 地圖資料 © OpenStreetMap contributors（ODbL），以 GeoData Downloader 下載。
- 機車模型：「Generic Scooter」by tonielpro520（Sketchfab，CC BY 4.0）。
- 安全帽模型：「Motorcycle Helmet」by XQCAD（Sketchfab，CC BY 4.0）。
- 騎士人物：MakeHuman／MPFB（CC0）。
- three.js（MIT）、Pyodide（MPL 2.0）。
