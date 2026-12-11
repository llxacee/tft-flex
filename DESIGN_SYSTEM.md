# DESIGN SYSTEM — TFT FLEX

Tài liệu quy chuẩn giao diện cho ứng dụng **TFT FLEX** (Desktop Windows & Web Vercel/Cloudflare).

## 1. Nhận diện & Thanh tiêu đề
- **Tên hiển thị trên thanh tiêu đề**: `TFT FLEX`
- Phong cách: Bảng tỷ số giải đấu Esport, gọn gàng, chỉ hiển thị tên dự án, không thêm tên nhóm hay chữ thừa.

## 2. Bảng màu: Đại dương xanh & Lửa phượng hoàng
Phân bổ tỷ lệ thị giác **70 / 20 / 10**:
- **70% Nền (Đại dương sâu)**:
  - Nền chính: `#050C16`
  - Nền thẻ / bảng phụ: `#0B172A`
  - Họa tiết nền: Lưới tactical mờ với `opacity: 0.04`
- **20% Điểm nhấn phụ (Ánh biển)**:
  - Màu chính: `#22D3EE`
  - Kết hợp viền mảnh `1px` tạo cảm giác HUD chiến thuật sắc nét.
- **10% Điểm nhấn chính (Lửa phượng hoàng)**:
  - Gradient: `#FF512F -> #F97316 -> #FBBF24`
  - Áp dụng cho: Nút hành động chính (CTA) và badge hạng **S**.
- **Màu cảnh báo nguy hiểm**:
  - Đỏ `#EF4444` dành riêng cho **Cảnh báo Tilt** và **Top 3 Tử Huyệt**.

## 3. Kiểu chữ (Typography tiếng Việt)
- **Tiêu đề & Tab điều hướng**: `Chakra Petch`
- **Nội dung & Văn bản đọc**: `Be Vietnam Pro`
- **Mọi con số (tỷ lệ, máu, vàng, cấp, chỉ số, đồng hồ)**: `JetBrains Mono` kết hợp `font-variant-numeric: tabular-nums` để căn thẳng hàng khi thay đổi số liệu.

## 4. Hình khối Esport
- **Bo góc sắc**: `4px` – `6px` cho khung, thẻ và các thành phần giao diện.
- **Cắt vát góc (Chamfered corners)**: Áp dụng cho nút hành động chính và khung **Cảnh báo Tilt**.
- **Mini HUD (`F8`)**: Sử dụng nền kính mờ (glassmorphism / backdrop blur) để dễ theo dõi khi đè lên màn hình game.

## 5. Cấu trúc điều hướng (Gộp 9 tab thành 4 nhóm)
1. **Trong Trận**
   - Chốt Bài
   - Tính Bể Tướng & Roll
   - Giải Tộc Hệ
2. **Giáo Án & Meta**
   - Meta & Giáo Án
   - Bảng Tier
   - Bản Vá
3. **Tra Cứu**
   - Tướng & Đồ
   - Chỉ số Đồ & Ấn
4. **Mổ Băng**
   - Chống Ngu
   - Lịch sử & AI Coach
