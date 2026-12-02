# MVC — thuật ngữ Thơm Playground

- **Model**: `model/terms.vi.json` — một nguồn mặc định cho đơn vị, tên nhãn, độ khó, chế độ, quy tắc hiển thị bảng xếp hạng, danh sách game và quy ước lưu lịch sử. `terminologyModel.js` kiểm tra và hợp nhất các override.
- **Controller**: `controller/terminologyController.js` — thuần JS, quyết định nhãn theo `gameId`, `metricKind`, `variant`, chuyển nhãn lịch sử có ngữ cảnh. Không ghi dữ liệu.
- **View**: `views/TerminologyProvider.jsx` cung cấp model từ `game_settings.terminology`, `views/TerminologyAdmin.jsx` chỉnh sửa và lưu qua cơ chế xác thực Admin hiện có. Các giao diện gọi hàm controller, không tự chọn đơn vị.

## Đổi nhãn mà không sửa JSX

Vào **Admin → Thuật ngữ & đơn vị**, đổi nhãn, rồi **Lưu**. Trên Supabase, dữ liệu được lưu dưới `game_settings.key='terminology'` với các trường *override* (chỉ giá trị khác mặc định). Với database Supabase **đang chạy**, phải chạy migration `migrations/1.70.15.sql` trước khi lưu. Lệnh SQL chỉ mở rộng `CHECK` cho khóa `terminology`, không sửa dữ liệu game. Nếu chạy local DEV không có Supabase, cấu hình lưu `thom-game-features-v12` ở localStorage. Trên production cần Admin hợp lệ và Supabase.

Có thể sửa cả bộ mặc định trong `model/terms.vi.json` để phân phối bản build mới. Chỉ sửa giá trị chữ, không đổi các key ID; `metric_kind`, `game_id`, lịch sử và luật tính điểm giữ nguyên. Chỗ game UI vẫn có nhiều câu hướng dẫn/mô tả riêng; module MVC này tập trung vào thuật ngữ, bảng xếp hạng, kết quả và nhãn hiển thị dùng chung, chưa phải chuyển toàn bộ 12 game sang MVC.
