# 1.70.24 · JGKiD Piano Tiles

- Thêm game piano, route /games/piano, giao diện chọn bài, lọc tiếng Việt, yêu thích, nghe thử, chơi và kết quả.
- Bổ sung sự kiện piano_finish và các thành tựu Piano vào hệ thống hiện có. Điểm gắn với bản nhạc và phiên bản đã chơi.
- Thêm thư mục audio-worker, công cụ seed, validator, Dockerfile, migration piano và màn hình quản trị nhạc.
- Bổ sung kiểm thử nhạc, điểm, RLS, queue, mobile và kiểm tra mở từng game. Cập nhật các kỳ vọng cố định số lượng game để kiểm tra đủ 13 mục sau khi tích hợp.
- Thư viện nghe thử đi riêng. Mỗi bản phối có hash riêng được giữ lại. Hai tệp SHA-256 trùng được ghi trong reports/audio.json.
