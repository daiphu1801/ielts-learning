# Sổ học IELTS · web

Trang web cho Đại Phú và Phương Anh. Dữ liệu vẫn nằm trong Google Sheet "IELTS Checking – Đại Phú & Phương Anh". Web chỉ đọc và ghi vào sheet qua Apps Script, nên sửa trên web hay trên sheet đều ra cùng một kết quả.

```
Trình duyệt ──► Vercel (index.html, app.js, style.css)
                   │  /api/gs (giữ API_KEY bí mật)
                   ▼
             Apps Script Web App ──► Google Sheet
```

## Cài đặt (làm 1 lần, khoảng 15 phút)

### 1. Cập nhật Apps Script
1. Mở Google Sheet → **Tiện ích mở rộng → Apps Script**.
2. Xoá toàn bộ code cũ, dán toàn bộ file `Code.gs` mới vào, rồi bấm **Lưu**.
3. Ở sheet, mở tab **Cài đặt**, nhập mã PIN vào **ô B27** (Đại Phú) và **ô C27** (Phương Anh). Mỗi mã gồm 4–6 số.

### 2. Triển khai Apps Script thành Web App
1. Trong Apps Script, bấm **Triển khai → Tùy chọn triển khai mới**.
2. Bấm biểu tượng bánh răng → chọn **Ứng dụng web**.
3. **Thực thi dưới dạng:** *Tôi*. **Người có quyền truy cập:** *Bất kỳ ai*.
4. Bấm **Triển khai** → cấp quyền → **sao chép URL Web App** (có dạng `https://script.google.com/macros/s/…/exec`).

> Sau này nếu sửa `Code.gs`, vào **Triển khai → Quản lý các bản triển khai → Chỉnh sửa (bút chì) → Phiên bản: Phiên bản mới → Triển khai**. Làm như vậy thì URL giữ nguyên.

### 3. Đưa code lên GitHub
1. Tạo repo mới trên GitHub, ví dụ `ielts-web`. Nên để chế độ **Private**.
2. Kéo thả **toàn bộ nội dung thư mục `web/`** vào repo (Add file → Upload files): `index.html`, `app.js`, `style.css`, `package.json` và thư mục `api/`.

### 4. Deploy trên Vercel
1. Vào vercel.com → **Add New → Project** → chọn repo vừa tạo → **Import**.
2. Mở mục **Environment Variables** và thêm 2 biến:
   | Tên | Giá trị |
   |---|---|
   | `APPS_SCRIPT_URL` | URL Web App vừa sao chép ở bước 2 |
   | `API_KEY` | chuỗi trong dòng `var API_KEY = '…'` ở đầu phần API của `Code.gs` |
3. Bấm **Deploy**. Xong bạn sẽ có link dạng `https://ielts-web-xxx.vercel.app`.

### 5. Dùng
- Mở link trên điện thoại hoặc máy tính → chọn tên → nhập PIN.
- Trên điện thoại: bấm **Chia sẻ → Thêm vào MH chính** để dùng như một app.

## Bốn màn hình
| Màn | Làm gì |
|---|---|
| **Hôm nay** | 3 việc mỗi ngày (ôn bài, nghe chép Parroto, từ Oxford). Nhập số từ rồi bấm Lưu để ghi vào sheet. Các bài sách của buổi đang mở: nhập điểm → Hoàn thành, nộp link bài Viết/Nói, ghi lỗi. |
| **Check chéo** | Bài người kia đã nộp: mở link, chấm 0–8, chọn Đạt hoặc Trả về, viết nhận xét. |
| **Ôn lại** | Bài và lô từ đến hạn ôn → bấm "Đã ôn". |
| **Tiến độ** | So sánh 2 người, tiến độ theo nhóm, biểu đồ số buổi/tuần và độ chính xác nghe chép, top lỗi. |

## Tốc độ
- **Mở lại trang gần như ngay lập tức:** dữ liệu lần trước được lưu trong máy và hiện ra luôn, bản mới tải ở nền. Khi đang tải, đầu trang có một vạch cam chạy.
- **Bấm Lưu, Hoàn thành hay Nộp thì giao diện đổi ngay**, việc ghi lên sheet chạy ở nền theo hàng đợi. Nếu ghi lỗi, trang báo đỏ rồi tải lại dữ liệu thật.
- Sau khi đăng nhập, cả 4 màn được tải sẵn, nên chuyển tab không phải chờ. Thư viện biểu đồ chỉ tải khi máy rảnh.
## Cài như app (PWA)
- **Android / Chrome máy tính:** web tự hiện thanh "Cài Sổ IELTS như app" → bấm **Cài**.
- **iPhone:** mở bằng Safari → nút **Chia sẻ** → **Thêm vào MH chính**. Web có thanh hướng dẫn từng bước.
- Sau khi cài: mở toàn màn hình, icon có số đỏ báo việc cần check/ôn (Android, máy tính), nhấn giữ icon để vào thẳng Hôm nay / Check chéo / Ôn lại.
- Mất mạng vẫn mở được và xem dữ liệu đã lưu; có thanh đỏ báo chưa ghi được.

## Gặp lỗi?
- **"Chưa cấu hình APPS_SCRIPT_URL hoặc API_KEY"**: chưa thêm biến môi trường trên Vercel. Thêm xong, vào Deployments → Redeploy.
- **"Sai API key"**: giá trị `API_KEY` trên Vercel khác với dòng trong `Code.gs`.
- **"Chưa đặt mã PIN"**: điền ô B27/C27 trong tab Cài đặt.
- **Sửa Code.gs nhưng web không đổi**: phải tạo **Phiên bản mới** cho bản triển khai (xem ghi chú ở bước 2).
- Mỗi thao tác mất khoảng 1–3 giây, vì Apps Script phải tính lại sheet.
