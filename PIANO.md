# JGKiD Piano Tiles · Thơm Playground 1.70.24

## Chơi thử trên điện thoại

Giải nén gói mã nguồn, sau đó giải nén JGKiD-Piano-ThuVien-72.zip vào thư mục public của dự án. Kiểm tra có public/piano/catalog.json. Dùng Node.js 22 và chạy trong thư mục chứa package.json.

```sh
npm ci
npm run dev
```

Mở địa chỉ Network do Vite in ra trên điện thoại cùng Wi-Fi và vào /games/piano. Với máy tính, dùng phím D, F, J, K. Chạm theo vạch sáng, giữ nốt dài đến cuối đuôi. Trong màn tạm dừng có hiệu chỉnh theo tiếng bíp, chỉnh trực tiếp số mili giây và nút toàn màn hình khi thiết bị hỗ trợ. Chế độ thử cục bộ dùng MP3 thật, ảnh bìa và beatmap đã xử lý. Thành tích trên mỗi thiết bị được phân theo bài, mức khó và bản beatmap.

## Triển khai trên hạ tầng hiện có

1. Dùng checkout mã nguồn sạch để build website production. Thư mục public/piano thuộc gói nghe thử cục bộ. Nếu có mặt khi build, Vite sẽ sao chép các file này ra hosting công khai. Production dùng riêng gói mã nguồn và lấy nhạc qua Supabase Storage.
2. Trên database Thơm Playground đã có bảng người quản trị và hàm public.is_game_admin(), chạy migrations/1.70.24-piano.sql bằng tài khoản migration. Migration tạo các bảng piano, bucket riêng tư và RPC trong một transaction. Chạy lại được. Giữ bản sao database và Storage theo quy trình vận hành hiện có.
3. Trong cấu hình Vercel hiện tại, điền VITE_SUPABASE_URL và VITE_SUPABASE_ANON_KEY của dự án, để VITE_PIANO_LOCAL=false rồi build bằng npm ci và npm run build. Biến có tiền tố VITE_ thuộc phía trình duyệt.
4. Tạo audio-worker/.env từ audio-worker/.env.example và điền SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY từ secret manager. Chạy worker lâu dài trên VPS bằng Docker.

```sh
docker build -t thom-piano-worker:1.0.0 audio-worker
docker run -d --restart unless-stopped --name thom-piano-worker --env-file audio-worker/.env thom-piano-worker:1.0.0
docker logs --tail 60 thom-piano-worker
```

Có thể chạy trực tiếp Node.js với FFmpeg và FFprobe trên PATH, bằng lệnh node --env-file=audio-worker/.env audio-worker/index.mjs. Container chạy tiến trình polling liên tục. Với Cloud Run Jobs, dùng node index.mjs --once cho mỗi lượt xử lý, kèm lịch kích hoạt phù hợp. Một lần gọi --once xử lý tối đa một job. Dockerfile đã cung cấp, việc build và chạy container trên hạ tầng đích cần xác nhận khi triển khai.

5. Đăng nhập Admin hiện có, mở **JGKiD Piano Tiles**, upload trước bản Bài Ka Tuổi Trẻ. Upload là thao tác đưa tài nguyên được phép sử dụng vào pipeline tự xuất bản. Dùng mục quyền sử dụng để rà soát hoặc ẩn bài. Khi chuyển về trạng thái được sử dụng, bấm **Hiện bài** nếu muốn phát hành lại.
6. Theo dõi heartbeat ở mục Worker, chờ Published và ba hàng thống kê. Mở /games/piano bằng phiên người chơi khác. Kiểm tra phát nhạc, gửi một kết quả và đọc lại bảng hạng. Sau đó có thể chọn nhiều MP3 hoặc seed cả thư mục qua CLI.

```sh
# Đặt SUPABASE_URL, SUPABASE_ANON_KEY và PIANO_ADMIN_TOKEN trong phiên shell.
# PIANO_ADMIN_TOKEN là access token ngắn hạn của phiên Admin.
node audio-worker/seed.mjs /path/to/extracted-JGKiD
```

Nếu phiên hết hạn, đăng nhập lại và chạy lại seed. SHA-256 và khóa chính dùng để nhận diện lại cùng nội dung. Tab thư viện tải danh mục khi mở và tự làm mới sau 60 giây. Mỗi lần chơi chỉ tải MP3 và độ khó đã chọn. Ảnh, tên bài và danh mục được đọc độc lập.

## Kiến trúc và quyết định tích hợp

| Thành phần | Trách nhiệm |
| --- | --- |
| Game Registry và GameHost | Descriptor piano và module tải khi mở game. Dùng callback tiến trình, lịch sử và bảng hạng hiện có. |
| Stage và PianoRun | Web Audio BufferSource làm nguồn thời gian. Canvas vẽ lát cắt nốt đang hiện. Xử lý pointer theo ID, phím D/F/J/K và thời điểm thả hold. Chuyển nền, blur hoặc audio context bị gián đoạn sẽ tạm dừng. |
| Audio Worker | Node.js điều phối I/O, worker thread riêng cho FFmpeg và DSP. FFT 512 mẫu trên PCM mono 11.025 kHz. Flux phổ, RMS và centroid hỗ trợ xác định onset. Ước lượng tempo từ khoảng cách giữa onset. Vị trí nốt neo vào onset đo từ bản ghi. BPM có thể tương ứng nửa nhịp hoặc gấp đôi nhịp mà người nghe đếm. |
| Generator và Validator | Ba mức ngưỡng cường độ, khoảng cách và cửa sổ chấm điểm. Hold dựa trên năng lượng duy trì. Chord bị giới hạn theo số làn đang bận. Kiểm tra lại thời lượng, thứ tự, ID, chồng làn, mật độ và số ngón. |
| Supabase Storage | Một bucket riêng tư theo hash dùng cho cả bản nhập và bản phát. Policy cho phép player ký URL khi phiên bản đã công bố đang hiển thị. Tránh phải sao chép MP3 khi publish. URL đã ký hết hạn sau tối đa một giờ. |
| Queue | Claim có SKIP LOCKED, token lease mới mỗi lần nhận, heartbeat và retry lùi thời gian. Mọi cập nhật giai đoạn và publish kiểm tra lease. Admin hủy job làm lease cũ mất hiệu lực. |
| Phiên bản | Song trỏ đến revision đã publish. Transaction ghi ba chart rồi chuyển con trỏ cùng lúc. Reprocess giữ bản cũ đến lúc bản mới hợp lệ. Kết quả gắn revision, bài và độ khó. |
| Bảng hạng | Dùng luồng kết quả, danh tính và giao diện bảng hạng của dự án. Bảng piano_scores và RPC riêng kiểm tra số nốt, combo và tính điểm phía server. Lịch sử chạm và danh tính người chơi vẫn do client cung cấp. |
| Quản trị | Upload nhiều bài có tiến trình, đọc ID3, phát hiện trùng, xem báo cáo, nghe thử, cập nhật metadata, quyền sử dụng, trạng thái, retry và hủy job. Ngưỡng tin cậy, mật độ và số lần thử được lưu trong piano_config. |
| Phiên bản generator | Version đi cùng mã thuật toán và image worker. Để nâng version, đổi hằng version trong maps.mjs, triển khai worker tương ứng và cập nhật phiên bản hiển thị trong piano_config qua migration. |

Bộ lọc Dễ/Thường/Khó dùng chung một lựa chọn cho toàn thư viện vì mỗi bản được công bố đều phải đủ ba mức. Bản ghi cá nhân và nhãn đã chơi hiển thị theo độ khó đang chọn. Cấu trúc public/piano trong gói nghe thử là bản xuất tĩnh. Supabase là nguồn danh mục động cho production.

## Chạy lại kiểm thử

```sh
npm ci
npm test
npm run check:architecture
npm run check:design
npm run build
node scripts/piano-worker-integration.mjs "/path/to/Bai-Ka-Tuoi-Tre.mp3"
node scripts/piano-worker-integration.mjs /path/to/extracted-JGKiD
```

Hai lệnh cuối dùng PGlite, một HTTP adapter cục bộ và worker thật để đọc MP3, tạo job, sinh chart và publish. Bài kiểm thử RLS riêng chạy các vai trò anon, authenticated và service_role. Để tái tạo bản xuất cục bộ từ các tệp nguồn, chạy node audio-worker/import.mjs /path/to/extracted-JGKiD public/piano từ thư mục gốc.

Để kiểm tra giao diện, giải nén gói nhạc vào public trước khi build, chạy npm run preview, cài Chromium bằng npx playwright install chromium, đặt TEST_URL thành địa chỉ preview và chạy từng script dưới đây. CHROMIUM_PATH cho phép chọn binary Chromium sẵn có.

```sh
node scripts/piano-mobile.cjs
node scripts/piano-input.cjs
node scripts/piano-full-song.cjs
node scripts/piano-legacy-smoke.cjs
```

## Rollback

Ẩn Piano Tiles trong Admin → Quản lý game để dừng lượt chơi mới. Dừng worker hoặc đưa số replica về 0. Dùng bản frontend trước đó nếu cần khôi phục giao diện cũ. Giữ bảng piano, phiên bản chart và bucket để bảo toàn nhạc cùng điểm đã ghi. Khi triển khai lại worker, job đang xử lý có thể được nhận lại sau khi lease hết hạn. Admin có thể retry job đã thất bại. Với một bài cần thu hồi, dùng **Ẩn bài** hoặc chuyển trạng thái quyền sử dụng, rồi xử lý lại và kiểm tra trước khi hiện bài.
