# Kiểm thử và phạm vi nghiệm thu

| Hạng mục | Kết quả và bằng chứng |
| --- | --- |
| Mã ban đầu | Thơm Playground 1.70.23 trong RAR5. Bộ test gốc chạy đủ 361 trường hợp trên Linux sau khi cài dependencies theo lockfile. |
| Bản bàn giao | Kết quả từng test và tổng số nằm cuối regression.log. Các test đã có vẫn chạy, các phép kiểm tra số lượng registry bao gồm cả game mới. |
| Build | clean-install.log, build-production.log, architecture-check.log và design-check.log ghi kết quả từ checkout riêng chỉ chứa mã nguồn và tài nguyên game gốc. build.log ghi lượt build bản chơi thử. |
| Pipeline | FFprobe đọc MP3, FFmpeg giải mã PCM, worker thread phân tích, generator tạo ba chart, validator kiểm định. Chạy seed hai lần trên cùng đầu vào để kiểm tra chống trùng. Worker gửi claim, generating, validating và publish. worker-integration.json ghi bài mẫu. local-publication.json ghi toàn thư viện. |
| DB và RLS | PGlite chạy migration hai lần, kiểm tra role và policy, retry/backoff, lease hết hạn, worker cũ, publication nguyên tử, bản đang hoạt động khi reprocess, điểm không hợp lệ và thu hồi hiển thị. Mô phỏng schema Storage và hàm nhận biết Admin để kiểm tra các vai trò. |
| Admin | admin-mobile.json ghi thao tác qua trình duyệt ở 390 px. Bài kiểm thử dùng phiên Admin giả lập và HTTP fixture riêng, kiểm tra SHA-256 của byte tải lên và hàng đợi xuất hiện trong UI. |
| Thao tác chơi | Hai ngón, hold, audio bị suspend và resume đã kiểm tra với Chromium. Các số đo khung hình ở MOBILE.md. Các quy tắc điểm, accuracy, combo, thả hold sớm và bỏ nốt có unit test riêng. |
| Tương thích game cũ | Mở màn hình đầu của cả 12 game và chạy bộ test hiện có, gồm các bài SQL cho game online. Chưa chơi hết từng màn hoặc tổ chức trận nhiều người qua mạng production. |

Chất lượng âm nhạc được chấm tự động dựa trên căn chỉnh với onset và giới hạn thao tác. Chỉ số căn chỉnh so sánh với onset của bộ phân tích, chưa phải đánh giá độc lập của nhạc sĩ. Các phép thử HTTP cục bộ dùng worker và PostgreSQL thật qua PGlite, với adapter thay cho dịch vụ Supabase Auth, PostgREST và Storage được quản lý.

Chưa có thông tin xác thực để áp migration, chạy worker hoặc phát hành trên Supabase/Vercel đích. Docker daemon và điện thoại vật lý chưa được dùng trong đợt kiểm thử này.

Lượt kiểm tra trọn Bài Ka Tuổi Trẻ mức Thường đã chạy đến màn kết quả, ghi đủ 584 nốt và mở bảng xếp hạng. Lượt tự động này ghi 584 Miss. Bài test chạm đúng hai làn và thả hold được đo riêng trong mobile-input.json.
