# Báo cáo trình duyệt

Kiểm tra Chromium headless bằng Playwright, có phát MP3 và render canvas. Mỗi kích thước đều mở thư viện, chọn bài, chơi, gửi hai điểm chạm qua CDP, tạm dừng, tiếp tục và trở về thư viện. Khoảng cách khung hình là trung bình của một cửa sổ 30 callback requestAnimationFrame bên trong trình duyệt thử nghiệm. Số đo này chưa xác nhận FPS của điện thoại tầm trung.

| Viewport | Tràn ngang | Lỗi JavaScript | ms/khung trong mẫu |
| --- | --- | ---: | ---: |
| 320 × 568 | Không | 0 | 16.6 |
| 360 × 800 | Không | 0 | 17.1 |
| 375 × 667 | Không | 0 | 16.5 |
| 390 × 844 | Không | 0 | 16.3 |
| 393 × 852 | Không | 0 | 16.4 |
| 430 × 932 | Không | 0 | 16.2 |
| 768 × 1024 | Không | 0 | 16.4 |
| 1280 × 800 | Không | 0 | 16.3 |
| 1920 × 1080 | Không | 0 | 16.3 |

Bài test riêng chạm đồng thời đúng hai làn trên beatmap thật, ghi 200 điểm. Giữ rồi thả hold 479 ms đưa tổng lên 270 điểm. Khi suspend AudioContext, progress đứng yên trước khi người dùng tiếp tục. Đã mở màn đầu của đủ 12 game cũ ở 390 × 844. Admin trên mobile đã gửi đúng byte MP3 và hiển thị job trong bài thử có HTTP fixture.

## Kiểm tra cần thực hiện trên thiết bị thật

- Safari iOS và Chrome iOS trên iPhone có safe area. Chơi một bài có chord, khóa/mở màn hình, nhận cuộc gọi rồi tiếp tục.
- Chrome Android và Samsung Internet trên máy tầm trung. Kiểm tra chạm bằng hai ngón, giữ hai làn, gesture cạnh màn hình và thao tác khi thanh điều hướng đổi kích thước.
- Thử loa máy, tai nghe dây và Bluetooth. Đo theo tiếng bíp, chơi lại cùng đoạn và kiểm tra độ lệch cảm nhận.
- Chơi trọn một bản mức Khó, ghi lại frame time, nhiệt độ và phản hồi khi mạng chậm hoặc mất mạng lúc tải.
- Kiểm tra Microsoft Edge trên máy tính và phiên trình duyệt thực sau khi nối Supabase, gồm đăng nhập, upload, signed URL, HTTP Range, xếp hạng và ẩn bài.
