# TFT RACE (TFT FLEX)

Trợ lý chơi Đấu Trường Chân Lý (TFT) chạy song song trên **Windows Desktop (kèm Mini HUD phím F8)** và **Web (Vercel + Cloudflare Pages)**.

## Tính năng chính
- **Trong Trận:** Chốt Bài theo mảnh đồ/Ấn/Lõi, Dự Đoán Bậc Lõi (2-1 / 3-2 / 4-2), Tính Bể Tướng & Roll (hỗ trợ cả tướng 7 vàng), Giải Tộc Hệ.
- **Giáo Án & Meta:** Kho Giáo Án Meta chuẩn hóa tiếng Việt, Bảng Tier, Radar Thách Đấu, Phân tích Bản Vá.
- **Tra Cứu:** Tướng & Đồ, Chỉ số Đồ & Ấn thực chiến.
- **Mổ Băng:** Phân tích sau trận, Lịch sử trận đấu (đồng bộ Riot API) và Trợ lý AI Coach (Gemini API).

## Chạy cục bộ (Desktop)
- Khởi chạy nhanh: mở `MO_APP.bat` (hoặc `MO_APP_TRONG_GAME.bat` cho Mini HUD phím F8).
- Hoặc chạy trực tiếp bằng Node.js:
  ```bash
  node server.js
  ```
  Mở trình duyệt tại `http://127.0.0.1:3847`.

## Triển khai Web
- **Vercel:** Sử dụng `vercel.json` (tĩnh `public/` + serverless `api/index.mjs`).
- **Cloudflare Pages:** Phục vụ thư mục `public/` (kèm `public/_redirects` cho SPA routing).
- **Tự động cập nhật dữ liệu:** GitHub Actions (`.github/workflows/auto-update-tft.yml` + `lib/cloudSync.js`).
