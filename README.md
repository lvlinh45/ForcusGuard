# FocusGuard — Hệ Thống Giám Sát Thi Trực Tuyến Bằng Edge AI

FocusGuard là hệ thống hỗ trợ giám sát thi trực tuyến theo kiến trúc **Edge AI (Client-side MediaPipe Face Mesh)** kết hợp **ReactJS (Shadcn UI)**, **Node.js (Express + Socket.IO)**, **MongoDB Atlas** và triển khai trọn gói qua **Docker Compose**.

---

## 1. Tính năng nổi bật

### Phía Thí sinh (`/`)
- **Kiểm tra Webcam & Tư thế AI trước khi thi:** Hiển thị khung hình `640×480` lật gương kèm khung oval căn chỉnh và 3 chỉ số live (`Khuôn mặt`, `Tư thế đầu`, `EAR / MAR`) giúp thí sinh biết ngay góc ngồi & ánh sáng đã đạt chuẩn chưa.
- **Giám sát Edge AI trực tiếp trên trình duyệt (không gửi video thô về server):**
  - Độ phân giải suy luận `640×480` tối ưu cho máy phòng tin học cấu hình vừa và thấp.
  - **Dual Glass Reflection Filter & Center-Locking:** Khóa thí sinh chính ở vùng trung tâm, lọc nhiễu phản xạ gọng kính khi bật đa khuôn mặt (`maxNumFaces: 4`).
  - **Sinh trắc học EAR / MAR & tư thế đầu (`headX`, `headY`):** Kết hợp cờ trạng thái (`State Flag`) và ngưỡng giữ `CONFIRM_FRAMES` (~1 giây) để hạn chế báo nhầm.
  - **Chống gian lận chuyển tab (`visibilitychange` & `window.blur`)** và **tín hiệu Heartbeat 5 giây/lần** để phát hiện đóng băng JS hoặc tắt camera.
- **Đề thi xáo trộn & chấm điểm phía Server:** Câu hỏi và phương án được xáo trộn ngẫu nhiên theo thí sinh, không trả đáp án đúng về trình duyệt, tự động khóa màn hình nếu chạm ngưỡng vi phạm.

### Phía Giám thị / Quản trị (`/admin`)
- **Xác thực tài khoản Giám thị (HMAC-SHA256 Token):** Bảo vệ toàn bộ API nhật ký, thí sinh, ảnh bằng chứng và bộ đề.
- **Theo dõi thời gian thực qua Socket.IO:** Nhận cảnh báo vi phạm tức thì, cảnh báo mất Heartbeat 15s, và chủ động **Khóa / Mở khóa** màn hình thí sinh.
- **Lưu ảnh bằng chứng dạng `.jpg` nhẹ trên ổ đĩa:** Chỉ lưu đường dẫn trong MongoDB, tránh phình dung lượng database.
- **Quản lý nhiều phòng thi & Bộ đề thi:**
  - Chuyển đổi nhanh hoặc tạo phòng thi mới (`PHONG1`, `PHONG2`, `PHONG3`...).
  - **Import bộ đề từ Excel (`.xlsx`) hoặc `.json`**, tải file Excel mẫu trực tiếp, xem trước danh sách câu hỏi, thêm nối tiếp hoặc thay thế bộ đề.
  - Tạo, sửa, xóa từng câu hỏi trực quan và quản lý danh sách tài khoản thí sinh.
- **Xuất báo cáo Excel (`.xlsx`) nội bộ** bằng `exceljs` gồm 2 sheet: *Nhật ký vi phạm* và *Danh sách thí sinh*.

---

## 2. Cấu trúc thư mục

```text
ForcusGuard/
├── backend/                  # Node.js + Express + Socket.IO + Mongoose
│   ├── src/
│   │   ├── config/           # env.js, db.js (MongoDB Atlas)
│   │   ├── middleware/       # authMiddleware.js
│   │   ├── models/           # Account, StudentSession, ViolationLog, QuestionBank
│   │   ├── routes/           # authRoutes, examRoutes, adminRoutes, roomRoutes
│   │   ├── services/         # seedService, excelService
│   │   ├── socket/           # socketHandler (Realtime + 5s Heartbeat watchdog)
│   │   ├── utils/            # auth, time, shuffle, snapshotStorage
│   │   └── server.js
│   └── Dockerfile
├── frontend/                 # ReactJS + Vite + Tailwind CSS + Shadcn UI
│   ├── src/
│   │   ├── components/
│   │   │   ├── ui/           # Shadcn UI primitives
│   │   │   ├── shared/       # AppHeader, ProctoringMonitor, ViolationTable, SnapshotModal...
│   │   │   └── admin/        # QuestionBankManager (Import Excel/JSON, CRUD câu hỏi)
│   │   ├── lib/              # api.js, socket.js, format.js, aiProctoring.js
│   │   └── pages/            # StudentExamPage, AdminDashboardPage, StudentProfilePage
│   ├── nginx.conf
│   └── Dockerfile
├── FocusGuard/               # Hồ sơ tài liệu và báo cáo phản biện sản phẩm
├── docker-compose.yml
├── .env.example
└── .gitignore
```

---

## 3. Yêu cầu hệ thống

- **Docker Desktop** (khuyên dùng, đã tích hợp `docker compose`)
- Kết nối Internet tới **MongoDB Atlas** (hoặc MongoDB server riêng)
- Máy thí sinh có **Webcam** (trình duyệt hiện đại: Chrome / Edge)

*(Nếu chạy phát triển không qua Docker: cần **Node.js v20+ / v22 LTS** và `npm`.)*

---

## 4. Hướng dẫn cài đặt & chạy bằng Docker (Khuyên dùng)

### Bước 1: Tạo file cấu hình `.env`
Sao chép từ `.env.example` sang `.env` ở thư mục gốc (hoặc chỉnh sửa trực tiếp file `.env` hiện có):

```env
PORT=5000
ROOM_CODE=PHONG1
MONGODB_URI=mongodb+srv://<username>:<password>@<cluster>.mongodb.net
MONGODB_DB_NAME=focusguard
ADMIN_USER=admin
ADMIN_PASS=focusguard@2026
AUTH_SECRET=focusguard_internal_hmac_secret_2026_change_in_prod
AUTO_LOCK_THRESHOLD=5
HEARTBEAT_TIMEOUT_MS=15000
UPLOAD_DIR=./uploads/snapshots
```

### Bước 2: Build và khởi chạy toàn bộ hệ thống
Mở **Docker Desktop** (chờ trạng thái *Running*), sau đó mở terminal tại thư mục gốc `ForcusGuard` và chạy:

```bash
docker compose up -d --build
```

Kiểm tra trạng thái các container:

```bash
docker compose ps
```

Khi `focusguard-backend` hiển thị `(healthy)` và `focusguard-frontend` hiển thị `Up`:
- **Cổng Thí sinh:** http://localhost:9876/
- **Cổng Giám thị (Admin):** http://localhost:9876/admin

### Các lệnh Docker hữu ích
```bash
# Xem log backend
docker logs -f focusguard-backend

# Dừng hệ thống
docker compose down
```

---

## 5. Tài khoản mẫu mặc định

Khi khởi động lần đầu, hệ thống tự seed dữ liệu mẫu vào MongoDB (database `focusguard`) cho 2 phòng:

| Vai trò | Đường dẫn | Thông tin đăng nhập |
| :--- | :--- | :--- |
| **Giám thị (Admin)** | `/admin` | Tài khoản: `admin` · Mật khẩu: `focusguard@2026` *(cấu hình trong `.env`)* |
| **Thí sinh Phòng 1** | `/` | Phòng: `PHONG1` · SBD: `P1-01` đến `P1-10` · Mật khẩu: `111` |
| **Thí sinh Phòng 2** | `/` | Phòng: `PHONG2` · SBD: `P2-01` đến `P2-10` · Mật khẩu: `222` |

---

## 6. Hướng dẫn chạy chế độ Development (Không dùng Docker)

Mở 2 terminal riêng biệt tại thư mục gốc:

**Terminal 1 — Backend (cổng 5000):**
```bash
cd backend
npm install
npm run dev
```

**Terminal 2 — Frontend (cổng 9876, tự proxy `/api` & `/socket.io` sang 5000):**
```bash
cd frontend
npm install
npm run dev
```

---

## 7. Triển khai lên VPS với tên miền & HTTPS (`forcusguard.ecoguide.vn`)

Trình duyệt web hiện đại **chỉ cho phép truy cập Camera (`getUserMedia`)** trên `http://localhost` hoặc kết nối **`https://`**. Khi deploy lên VPS với tên miền `forcusguard.ecoguide.vn`:

1. **Trỏ DNS** bản ghi `A` của `forcusguard.ecoguide.vn` về IP VPS (`150.95.105.8`).
2. **Tạo `.env` từ `.env.example`** (`cp .env.example .env`). Mặc định frontend lắng nghe ở cổng `9876` (`APP_PORT=9876`). Nếu cổng `9876` trên VPS đang bận bởi ứng dụng khác, đổi `APP_PORT` trong `.env` (và cập nhật cổng tương ứng trong file Nginx bên dưới).
   *(Lưu ý: `backend` chạy nội bộ trên mạng Docker nên không mở cổng `5000` ra host, tránh đụng cổng với các dịch vụ khác trên VPS.)*
3. **Chạy Docker Compose:**
   ```bash
   docker compose up -d --build
   ```
4. **Cấu hình Nginx Reverse Proxy trên VPS & cấp SSL (Certbot):**
   ```bash
   sudo cp deploy/nginx-forcusguard.ecoguide.vn.conf /etc/nginx/sites-available/forcusguard.ecoguide.vn
   sudo ln -s /etc/nginx/sites-available/forcusguard.ecoguide.vn /etc/nginx/sites-enabled/
   sudo nginx -t && sudo systemctl reload nginx
   sudo certbot --nginx -d forcusguard.ecoguide.vn
   ```
5. Truy cập:
   - **Thí sinh:** `https://forcusguard.ecoguide.vn/`
   - **Giám thị (Admin):** `https://forcusguard.ecoguide.vn/admin`

