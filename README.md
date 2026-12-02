# HỆ THỐNG BẢNG CHẤM CÔNG & TÍNH LƯƠNG TỰ ĐỘNG
## (Gộp Ca Ngày & Ca Đêm + Bảng Thống Kê Tổng Tiền 12 Tháng)

Hệ thống được thiết kế theo đúng yêu cầu:
1. **Gộp Ca Ngày và Ca Đêm làm 1 bảng chấm công duy nhất:** Có đầy đủ các cột hệ số OT (Giờ làm thực tế 100%, Phụ cấp ca đêm 130%, OT ngày thường 150%, OT Chủ Nhật 200%, OT đêm ngày thường 210%, OT đêm Chủ Nhật 270%, OT ngày Lễ 300%, OT đêm ngày Lễ 390%).
2. **Bảng Thống Kê Tổng Tiền Các Tháng (12 Tháng):** Tổng hợp toàn bộ 12 tháng trong năm, tính tổng thu nhập, tổng tiền OT, tổng bảo hiểm và **Tổng Thực Lĩnh cả năm** cùng mức lương bình quân tháng, kèm biểu đồ trực quan.
3. **Sinh ngày tự động & Tô màu Chủ Nhật:** Tự động điều chỉnh theo tháng/năm, nhận biết tháng 28, 29, 30, 31 ngày.
4. **Công thức tính lương động theo thời gian thực (Real-time):** Mọi con số trong bảng tính lương đều liên kết trực tiếp với dữ liệu số giờ chấm công.

---

## 🌟 CÁC TÍNH NĂNG ĐÃ NÂNG CẤP

### 1. Bảng Chấm Công Gộp Ca Ngày & Ca Đêm (10 Cột)
- **Cột 1: Ngày** (Tự động sinh: `1 - Thứ Ba`, `6 - Chủ Nhật`... Tô màu xanh lá cây `#00B050` ngày Chủ Nhật).
- **Cột 2: Công chuẩn** (8 giờ vào ngày thường, để trống vào Chủ Nhật).
- **Cột 3: Giờ làm thực tế (100%)**
- **Cột 4: Ca đêm (130%)** (Giờ làm việc trong khung giờ 22h - 6h sáng).
- **Cột 5: Tăng ca ngày thường (150%)**
- **Cột 6: Tăng ca Chủ Nhật ngày (200%)**
- **Cột 7: Tăng ca đêm ngày thường (210%)**
- **Cột 8: Tăng ca đêm Chủ Nhật (270%)**
- **Cột 9: Tăng ca ngày Lễ (300%)**
- **Cột 10: Tăng ca đêm ngày Lễ (390%)**

### 2. Bảng Tính Lương Tự Động Gắn Liền Với Bảng Chấm Công
- **Lương thời gian làm việc:** $\text{Đơn giá giờ} \times \text{Tổng giờ thực tế (100\%)}$.
- **Tiền làm thêm giờ & ca đêm (OT):** Tự động tính thành tiền cho từng loại OT dựa trên số giờ tại bảng chấm công và đơn giá tương ứng.
- **Thưởng chuyên cần:** Tự động kiểm tra: nếu Tổng giờ thực tế $\ge$ Giờ tiêu chuẩn thì đạt "Đủ công" (nhận 600.000đ).
- **Các khoản giảm trừ:** BHXH (8%), BHYT (1.5%), BHTN (1%), KPCĐ (0.5%), Thuế TNCN (tự tính).
- **THỰC LĨNH / THỰC NHẬN:** Tự động bằng Tổng thu nhập trừ đi Tổng các khoản giảm trừ.

### 3. Bảng Thống Kê Tổng Tiền 12 Tháng Trong Năm
- **Hồ sơ lương độc lập từng tháng (Lưu lịch sử tăng lương)**: Lương cơ bản, phụ cấp và KPI được lưu riêng biệt cho từng tháng. Ví dụ: Tháng 11 bạn có LCB là 6.300.000đ, sang Tháng 12 được tăng lương lên 7.500.000đ, hệ thống sẽ lưu độc lập 2 mốc lương này. Bảng thống kê 12 tháng sẽ lấy đúng mức lương của từng tháng đó để tính toán, không bao giờ bị ghi đè hay làm sai lệch lịch sử các tháng cũ.
- Tổng hợp toàn bộ 12 tháng (từ Tháng 1 đến Tháng 12) của năm được chọn.
- Thống kê chi tiết từng tháng: Mức Lương cơ bản (LCB), Công chuẩn, Giờ làm thực tế, Tổng giờ OT, Lương thời gian, Tiền OT, Trợ cấp & Thưởng, Tổng thu nhập, Bảo hiểm, **Thực Lĩnh**.
- **Hàng TỔNG CẢ NĂM:** Tổng hợp toàn bộ số giờ, tổng thu nhập và tổng tiền thực nhận cả năm.
- **Hàng TRUNG BÌNH / THÁNG:** Tính mức thu nhập và thực nhận bình quân mỗi tháng.
- **Biểu đồ trực quan:** Cột so sánh mức thu nhập thực nhận qua từng tháng.
- **Nút "Xem / Sửa":** Cho phép bấm vào bất kỳ tháng nào để mở ra bảng chấm công tháng đó và chỉnh sửa ngay lập tức.

---

## 🧮 CÔNG THỨC TÍNH THÀNH TIỀN THỰC NHẬN CHI TIẾT

$$\mathbf{\text{THỰC NHẬN (THỰC LĨNH)}} = \mathbf{\text{TỔNG THU NHẬP (V)}} - \mathbf{\text{TỔNG GIẢM TRỪ (VI)}}$$

1. **Đơn giá 1 giờ:**
   $$\text{Đơn giá 1 giờ} = \frac{\text{Lương đóng BH}}{\text{Số giờ tiêu chuẩn}} = \frac{\text{LCB} + \text{Phụ cấp chức vụ} + \text{Thâm niên}}{\text{Ngày công chuẩn} \times 8}$$
   *Ví dụ Tháng 12/2026:* $\frac{6.300.000 + 2.450.000 + 100.000}{27 \times 8 = 216} = 40.972,22 \text{ VNĐ/giờ}$

2. **Lương làm thực tế (100%):** $\text{Đơn giá giờ} \times \text{Tổng giờ thực tế} = 40.972,22 \times 216 = 8.850.000 \text{ VNĐ}$

3. **Tổng tiền OT (II) = Đơn giá 1 giờ × Số giờ OT × % OT:**
   - Phụ cấp ca đêm (130%): $\text{Số giờ OT 130\%} \times (\text{Đơn giá giờ} \times 1,30)$
   - Tăng ca thường (150%): $\text{Số giờ OT 150\%} \times (\text{Đơn giá giờ} \times 1,50) = 81 \times 61.458 = 4.978.125 \text{ VNĐ}$
   - Tăng ca CN ngày (200%): $\text{Số giờ OT 200\%} \times (\text{Đơn giá giờ} \times 2,00) = 33 \times 81.944 = 2.704.167 \text{ VNĐ}$
   - Tăng ca đêm thường (210%): $\text{Số giờ OT 210\%} \times (\text{Đơn giá giờ} \times 2,10)$
   - Tăng ca đêm CN (270%): $\text{Số giờ OT 270\%} \times (\text{Đơn giá giờ} \times 2,70)$
   - Tăng ca Lễ ngày (300%): $\text{Số giờ OT 300\%} \times (\text{Đơn giá giờ} \times 3,00)$
   - Tăng ca Lễ đêm (390%): $\text{Số giờ OT 390\%} \times (\text{Đơn giá giờ} \times 3,90)$

4. **Tổng Thu Nhập (V) = I (Lương thời gian) + II (Tiền OT) + III (Trợ cấp) + IV (Thưởng):**
   - **Thưởng chuyên cần (IV.1)**: Ngày có số liệu ở cột *Giờ làm thực tế* HOẶC cột *Ca đêm (130%)* đều được tính là ngày đi làm. Khi đi làm đủ ngày công chuẩn hoặc $(\text{Giờ thực tế} + \text{Giờ ca đêm 130\%}) \ge \text{Giờ tiêu chuẩn}$, hệ thống tự động xác nhận **Đủ công** và tính trọn vẹn **600.000 VNĐ** tiền chuyên cần.
   - **Thưởng KPI (IV.2)**: $3.050.000 \times \text{Hệ số KPI}$.
   $$\text{V} = \text{I (8.850.000đ)} + \text{II (7.682.292đ)} + \text{III (1.000.000đ)} + \text{IV (3.650.000đ)} = \mathbf{21.182.292} \text{ VNĐ}$$

5. **Tổng Giảm Trừ (VI):**
   $$\text{VI} = \text{BHXH (8\%: 708.000đ)} + \text{BHYT (1.5\%: 132.750đ)} + \text{BHTN (1\%: 88.500đ)} + \text{KPCĐ (0.5\%: 44.250đ)} + \text{Thuế TNCN (0đ - Không tính thuế)} = \mathbf{973.500} \text{ VNĐ}$$

6. **THỰC LĨNH (VII):**
   $$\text{VII} = 21.182.292 - 973.500 = \mathbf{20.208.792} \text{ VNĐ}$$

---

## ☁️ TỰ ĐỘNG SAO LƯU VỀ GOOGLE DRIVE (CHỈ 1 FILE DUY NHẤT)

Hệ thống hỗ trợ tính năng tự động sao lưu dữ liệu về tài khoản Google Drive cá nhân của bạn thông qua Google Apps Script Webhook:

* **Chỉ 1 file duy nhất**: Toàn bộ dữ liệu chấm công và cấu hình lương sẽ luôn được **ghi đè và cập nhật vào đúng 1 file duy nhất mang tên `Bang_Cham_Cong_Backup.json`** trên Google Drive của bạn. Tuyệt đối **không tạo thêm bất kỳ file nào khác**, không tốn dung lượng lưu trữ.
* **Tự động kích hoạt**: Mỗi khi bạn thay đổi dữ liệu (chọn ca, nhập giờ, chỉnh phụ cấp), hệ thống tự động gửi bản backup mới nhất lên Google Drive trong nền mà không làm chậm ứng dụng.
* **Cách thiết lập 3 bước**:
  1. Mở trang [script.google.com](https://script.google.com) $\rightarrow$ tạo **Dự án mới**.
  2. Dán đoạn mã Google Apps Script (có sẵn nút bấm sao chép trong hộp thoại ứng dụng).
  3. Bấm **Triển khai (Deploy)** $\rightarrow$ **Ứng dụng web (Web App)** (Quyền truy cập: *Bất kỳ ai*) $\rightarrow$ Sao chép đường link dán vào ô cài đặt trên web là hoàn tất!

---

## 🗄️ BACKEND & CƠ SỞ DỮ LIỆU SQLITE (LƯU TRỮ DỮ LIỆU)

Hệ thống đã được tích hợp sẵn Backend viết bằng **Python FastAPI + Cơ sở dữ liệu SQLite** (`database.sqlite`) siêu nhẹ, không cần cài đặt MySQL hay PostgreSQL:

* **Tự động lưu (Auto-Save)**: Mỗi khi bạn nhập giờ hoặc bấm đổi ca, hệ thống tự động lưu vào CSDL sau 1.2 giây mà không cần thao tác gì.
* **Nút bấm "Lưu CSDL"**: Cho phép lưu thủ công bất cứ lúc nào với thông báo trực quan.
* **Tự động chuyển đổi thông minh (Offline/Online)**:
  - Khi mở trực tiếp `index.html` (chưa bật server): Chạy chế độ **Offline** và tự động lưu vào `localStorage` của trình duyệt.
  - Khi bật server (`python server.py` hoặc nhấp đúp `start_server.bat`): Tự động chuyển sang **Backend Online (SQLite)** và đồng bộ dữ liệu.

---

## 🚀 HƯỚNG DẪN KHỞI CHẠY VÀ DEPLOY BACKEND

### Cách 1: Chạy Local trên máy tính (1 click)
- Nhấp đúp vào tệp `start_server.bat` trong thư mục `d:\BangCong` (hoặc mở terminal gõ: `python server.py`).
- Mở trình duyệt truy cập: **`http://localhost:8000`**.
- Xem tài liệu API Swagger tương tác tại: **`http://localhost:8000/docs`**.

### Cách 2: Deploy Backend Miễn Phí lên Render.com (Khuyên dùng)
1. Đẩy thư mục `d:\BangCong` lên GitHub cá nhân.
2. Đăng nhập [render.com](https://render.com), chọn **New +** $\rightarrow$ **Web Service**.
3. Kết nối với repo GitHub vừa tạo:
   - **Environment**: `Python 3`
   - **Build Command**: `pip install -r requirements.txt`
   - **Start Command**: `uvicorn server:app --host 0.0.0.0 --port $PORT`
4. Bấm **Create Web Service** $\rightarrow$ Bạn nhận được link công khai dạng `https://bangcong-xyz.onrender.com` có thể dùng cho điện thoại và máy tính ở bất kỳ đâu.

### Cách 3: Deploy lên Railway.app hoặc Koyeb / Fly.io
- Railway và Koyeb tự động phát hiện `requirements.txt` và file `server.py` để khởi chạy máy chủ chỉ trong 1 thao tác.

---

## 📁 DANH MỤC TỆP TIN DỰ ÁN

| Tệp tin | Mô tả vai trò |
| :--- | :--- |
| `server.py` | Máy chủ Backend Python (FastAPI + SQLite + Phục vụ giao diện Web). |
| `start_server.bat` | Phím tắt nhấp đúp để khởi động nhanh Backend trên Windows. |
| `database.sqlite` | File cơ sở dữ liệu SQLite lưu trữ chấm công và bảng lương an toàn, độc lập. |
| `requirements.txt` | Danh mục thư viện Python phục vụ deploy lên Render, Railway, v.v. |
| `index.html` | Giao diện web hoàn chỉnh (chấm công chọn ca, bảng lương, thống kê 12 tháng, xuất Excel). |
| `app.js` | Động cơ tính lương tự động, sinh lịch, đồng bộ SQLite và Auto-Save. |
| `Bang_Cham_Cong_Tu_Dong.xlsx` | Bảng tính Excel tự động đồng bộ công thức. |
| `generate_excel.py` | Script Python tạo file Excel gốc có công thức tự động. |
| `README.md` | Tài liệu hướng dẫn sử dụng, giải thích công thức và deploy. |
