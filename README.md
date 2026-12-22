# TFT RACE v2.0

Trợ lý chơi Đấu Trường Chân Lý (TFT) chạy song song trên **Windows Desktop (Overlay 2 lớp + Engine CV thuần C#)** và **Web (Vercel + Cloudflare Pages)**.

## Tính năng nổi bật v2.0 — "1-Click Chốt Bài + Overlay Thực Chiến"
- **Chốt Bài Pro 3 Cột:** Chọn nhanh 5 nhóm đồ (*Mảnh / Trang bị / Ấn / Tạo Tác / Ánh Sáng*) + tướng đang giữ (`1–5/7 vàng`), chấm **`% Độ khớp`** theo trọng số `Ấn > Đồ lớn > Mảnh > Tướng`, xem ngay bàn cờ thu gọn và **Ưu tiên mảnh đi chợ (`S/A/B/C`)**.
- **Bảng Quà Nổ Hũ Mùa 19:** Tra nhanh `True Damage`, `Hyperpop`, `8-Bit` ngay trong app hoặc Widget nổi không cần Alt-Tab.
- **Overlay Setting & Live Simulator:** Công tắc 3 nhóm `Đã bật / Đã tắt` + 4 nút giả lập (*Mở 3 Lõi*, *Mở Kho Đồ*, *Roll 5 ô Shop*, *Ẩn/Xóa CV*) để test trực tiếp SSE `< 50ms`.
- **Overlay 2 Lớp (100% an toàn Vanguard, không Overwolf, không đọc RAM/inject DLL):**
  - **Lớp 1 (`TftOverlayCanvas`):** GDI+ xuyên chuột 100% bám `ClientRect` game (Borderless/Windowed) — viền sáng 5 ô Shop, badge `S/A/B/C` Kho Vũ Khí và 3 Lõi.
  - **Lớp 2 (3 Widget EdgeWebView2 rời):** Dùng chung 1 `CoreWebView2Environment` — *Đội hình đã ghim*, *Chọn đồ đi chợ (`S/A/B`)*, *Quà Nổ Hũ*.
  - **Phím tắt an toàn:** **`F8`** (Ẩn/Hiện cửa sổ to Mini HUD), **`Alt+H`** (Ẩn/Hiện 3 Widget nhỏ & lớp viền), **`Alt+L`** (Khóa/Mở xuyên chuột Widget — không dùng `F9`), **`Alt+C`** (Hiệu chỉnh khung 10 giây cho màn `16:10 / 21:9`).
- **Engine CV Thuần C# (`TftVisionEngine.exe` — không OCR):** Nhận diện 5 ô Shop (thẻ `256×152 _Splash.png` + màu viền giá + dấu nâng sao), Kho Vũ Khí, và 3 Lõi Nâng Cấp (phân biệt viền Bạc/Vàng/Kim Cương + Temporal Smoothing 2 khung). Tự ngủ **`0% CPU`** khi Alt-Tab/ngoài trận.

## Chạy cục bộ (Desktop)
- Khởi chạy nhanh: mở `TFT FLEX.exe` hoặc `MO_APP.bat` (và `MO_APP_TRONG_GAME.bat` cho Overlay v2.0 / Mini HUD dự phòng).
- Hoặc chạy trực tiếp bằng Node.js:
  ```bash
  node server.js
  ```
  Mở trình duyệt tại `http://127.0.0.1:3847`.
- Kiểm tra CV tĩnh offline:
  ```powershell
  .\lib\TftVisionEngine.exe --test-image "path\to\screenshot.png" --debug-out "path\to\debug.png"
  ```

## Triển khai Web & Dữ liệu
- **Vercel:** `vercel.json` (tĩnh `public/` + serverless `api/index.mjs`).
- **Cloudflare Pages:** Phục vụ thư mục `public/` (kèm `public/_redirects`).
- **Bảo toàn dữ liệu cá nhân:** Lưu tại `%APPDATA%\TFT-FLEX\data` (không mất khi cập nhật gói vá `< 2 MB`).
