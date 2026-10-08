# Backup lịch hẹn và bảng lương

Chạy từ thư mục dự án:

```sh
node scripts/backup-firestore.cjs backup
```

File được lưu tại `backups/firestore-<ngày-giờ>.json`, đã loại khỏi Git. Chép thêm sang Google Drive hoặc ổ ngoài. File có thông tin cá nhân; không chia sẻ công khai.

Phạm vi: thông tin dự án, lịch hẹn + bình luận, bảng lương, hồ sơ người dùng và lịch trong thùng rác. Không gồm chat, push tokens, Firebase Auth, Storage hay Realtime Database.

Script dùng service-account JSON có sẵn tại thư mục gốc nếu chỉ có một file `*firebase-adminsdk*.json`; hoặc biến `GOOGLE_APPLICATION_CREDENTIALS`, hoặc Application Default Credentials. Không đưa key vào Git/Google Drive cùng bản backup.

Kiểm tra trước khi khôi phục (không đọc/ghi Firestore):

```sh
node scripts/backup-firestore.cjs restore backups/<file>.json
```

Khôi phục thực sự, chỉ tạo tài liệu còn thiếu, không ghi đè tài liệu hiện có:

```sh
node scripts/backup-firestore.cjs restore backups/<file>.json --apply
```

Đây không phải khôi phục hoàn toàn về một thời điểm: không hoàn tác dữ liệu đã chỉnh sửa và không xóa tài liệu mới. Firestore triggers có thể chạy khi khôi phục lịch, phát thông báo hoặc lên lịch nhắc. Nên kiểm tra trên môi trường thử trước khi khôi phục thật.

Backup là các lượt đọc tuần tự, không phải snapshot nguyên tử. Nên chạy lúc ít chỉnh sửa. Backup tốn lượt đọc; restore thực sự tốn lượt ghi/thử tạo và có thể phát sinh chi phí Functions. Không dùng Cloud Storage hay dịch vụ backup trả phí. Không có tác vụ tự động chạy nền.
