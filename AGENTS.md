Tối ưu tool-call để giảm API/token:

- Không search trong dist/, build/, node_modules/ hoặc bundle đã compile trừ khi thật sự bắt buộc.
- Không đọc file generated/minified.
- Không chạy nhiều command tương tự để xác minh cùng một thông tin.
- Không lặp lại Firebase Admin query nếu kết quả trước đã đủ.
- Ưu tiên đọc source code thay vì bundle đã build.
- Khi cần search, giới hạn path và số kết quả.
- Không dùng Get-Content toàn bộ file dài; chỉ đọc đoạn liên quan.
- Sau khi đã xác định root cause đủ chắc chắn, sửa và dừng.
- Không tiếp tục điều tra chỉ để xác nhận thêm nếu không cần. 
- Không tự Deploy lên hosting trừ khi yêu cầu riêng.

Giữ tác vụ đơn giản (bắt buộc):

- Chỉ sửa code + kiểm thử đơn giản: chạy `npx tsc --noEmit` / `npx eslint <file vừa sửa>` là đủ.
- Không chụp screenshot, không đọc logcat, không `dumpsys`, không lái UI trên máy thật trừ khi được yêu cầu.
- Không tự chạy build/prebuild/emulator để xác nhận thay đổi nhỏ.
- Không liệt kê lại toàn bộ kế hoạch dài dòng; nêu ngắn gọn file sửa + kết quả là xong.

Quy ước chạy lệnh (bắt buộc):

- Chạy lệnh trực tiếp trong terminal hiện tại; không dùng Start-Process để mở cửa sổ PowerShell mới.
- Tiến trình dài (expo start, expo run:android, firebase emulators) chạy foreground trong terminal, chỉ ghi log ra file khi cần theo dõi tiến độ.
- Ưu tiên lệnh đơn giản chạy được cả cmd lẫn PowerShell; tránh cú pháp PowerShell phức tạp (scriptblock, pipeline dài).
- Không để lại tiến trình nền (Metro, emulator, build) sau khi xong việc trừ khi được yêu cầu.
# Global instructions for DeepSeek cost optimization
Keep responses extremely concise.
Prefer minimal output: only file paths + "done" when possible.
Do not change system prompt, date, or working directory mid-session.

## Smart Hide-on-Scroll baseline

- Giữ nguyên cấu hình hiện tại của Smart Hide-on-Scroll. Khi người dùng nói “khôi phục”, khôi phục về đúng mốc dưới đây, không dùng lại các giá trị cũ hơn.
- Thời gian chờ hiện bar sau khi cuộn dừng: `SCROLL_IDLE_DELAY_MS = 200` ms.
- Top bar và nền của nó luôn hiện, vẫn tương tác được khi cuộn trên mọi trang. Không gắn opacity, nền phủ trang hoặc pointer events của top bar vào tiến trình cuộn.
- Giữ bo tròn hai góc trên của trang chính cả khi cuộn; trang chat toàn màn hình không có bo góc.
- Bottom bar vẫn ẩn khi cuộn: animation ẩn `100` ms, hiện lại `220` ms.
- Giữ bottom bar ẩn khi còn thao tác chạm hoặc kéo; timer chỉ được hiện bar khi không còn touch/drag đang hoạt động.
- Theo dõi offset riêng theo từng vùng cuộn và đồng bộ khi màn hình nhận focus. Web theo dõi touch ở vùng app/danh sách; APK dùng vòng đời drag native, không đăng ký touch ở lớp app ngoài để tránh stale touch key.
- Bottom bar giữ nền lớp bao ngoài trong suốt; chỉ khung chọn tab có nền.
- Nguồn cấu hình: `src/context/SmartHideOnScrollContext.tsx`, `src/lib/useScrollMemory.tsx`, `src/components/ChatSidebar.tsx`, và `app/(app)/_layout.tsx`.
