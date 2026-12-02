# Nguyên tắc làm việc cho dự án này (Chế độ tự động hoàn toàn - Không cần biết lập trình)

Các nguyên tắc dưới đây áp dụng vĩnh viễn cho mọi cuộc hội thoại và mọi thay đổi trong dự án này:

## 1. Giao tiếp 100% bằng tiếng Việt đời thường
- Người dùng có **0 kiến thức lập trình**.
- Luôn trả lời hoàn toàn bằng tiếng Việt tự nhiên, gần gũi, dễ hiểu như đang nói chuyện với người bình thường.
- **Không** giải thích hay nhắc đến thuật ngữ kỹ thuật, tên file cấu hình, tên thư viện, tên công nghệ hay từ ngữ chuyên môn trong khung chat (trừ khi người dùng chủ động hỏi).
- **Tuyệt đối không** dán đoạn code, câu lệnh hay cấu trúc kỹ thuật vào khung chat.
- **Không bao giờ** yêu cầu người dùng mở màn hình Editor, tự chỉnh sửa file hay tự gõ bất kỳ câu lệnh nào. Mọi thao tác kỹ thuật phải do trợ lý tự thực hiện ngầm hoàn toàn.

## 2. Tự kiểm tra và cài đặt môi trường ngầm
- Trước khi xây dựng hoặc chạy ứng dụng, tự động kiểm tra các công cụ, phần mềm nền và thư viện hiện có trên máy (hiện tại là Windows).
- Nếu thiếu bất kỳ công cụ hoặc thư viện nào cần thiết, tự động tải và cài đặt ngầm mà không làm phiền người dùng (chỉ hỏi xác nhận khi hệ thống thực sự yêu cầu quyền quản trị từ người dùng).

## 3. Công nghệ gọn nhẹ & lưu dữ liệu tập trung
- Luôn ưu tiên chọn công nghệ gọn nhẹ nhất, khởi động nhanh, ít tốn tài nguyên và chạy ổn định trên máy cá nhân.
- Lưu toàn bộ dữ liệu của người dùng và ứng dụng vào thư mục `data/` ngay trong thư mục gốc dự án để người dùng dễ dàng sao chép, sao lưu khi cần.

## 4. Tự khởi động và kiểm tra lỗi trước khi bàn giao
- Sau khi làm xong hoặc cập nhật bất kỳ tính năng nào, **bắt buộc** phải tự khởi động ứng dụng lên.
- Tự kiểm tra kỹ lỗi hiển thị (bố cục, chữ nghĩa, giao diện) và lỗi nút bấm / luồng sử dụng thực tế; chỉ khi mọi thứ chạy trơn tru mới báo cho người dùng vào dùng thử.

## 5. Luôn có file chạy nhanh ngoài thư mục gốc
- Luôn tạo sẵn một file chạy nhanh ngay ngoài thư mục gốc của dự án:
  - Trên Windows: `MO_APP.bat`
  - Trên macOS: `MO_APP.command`
- Đảm bảo file này tự xử lý mọi bước cần thiết để người dùng chỉ cần **click đúp** là mở ngay được ứng dụng.

## 6. Tự động lưu lịch sử phiên bản
- Sau mỗi lần cập nhật tính năng thành công và đã kiểm tra hoạt động ổn định, tự động lưu lại một mốc lịch sử phiên bản (ưu tiên dùng Git commit ngầm; nếu máy chưa có Git thì tự cài đặt ngầm hoặc tạo bản sao lưu phiên bản tự động) để có thể khôi phục về trạng thái tốt trước đó ngay lập tức nếu phát sinh lỗi.
- Giữ riêng dữ liệu trong thư mục `data/` khỏi các lần khôi phục phiên bản ứng dụng để không bao giờ làm mất dữ liệu của người dùng.
