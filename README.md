# Hẹn Ca

Ứng dụng Expo/React Native cho Android và iOS để mọi người tạo dự án, lên lịch hẹn và trò chuyện. Người dùng chỉ cần nhập tên lần đầu; Firebase Authentication cấp một tài khoản ẩn danh riêng và ứng dụng lưu phiên trên điện thoại bằng AsyncStorage.

## Tính năng MVP

- Tạo hồ sơ nhanh bằng tên, không cần email hoặc mật khẩu. Có tùy chỉnh đổi tên; đóng và mở lại ứng dụng không phải tạo lại hồ sơ.
- Mọi người đã vào ứng dụng đều nhìn thấy toàn bộ dự án và lịch hẹn, kể cả dự án đã có từ trước. Không cần lời mời hay thao tác tham gia.
- Mọi người có thể tạo dự án, thêm lịch hẹn, trò chuyện chung và bình luận theo lịch hẹn.
- Lịch hẹn có ngày giờ, tên khách hàng (nhập bên dưới ngày/giờ), mô tả tối đa 100 ký tự và 4 hình thức: đơn ca, song ca, thu đọc, tốp ca. Chú thích tốp ca không bắt buộc. Không còn ô nhập hay hiển thị thời lượng.
- Thông báo tạo/xóa lịch gửi tới các thiết bị đã đăng ký thông báo trong toàn ứng dụng, không còn giới hạn theo thành viên dự án. Có nhắc cục bộ khoảng 20 phút trước giờ hẹn đã được đồng bộ.
- Firestore Rules yêu cầu có phiên xác thực, chặn giả mạo tác giả và vẫn bảo vệ quyền sở hữu: xóa riêng do người tạo lịch hoặc chủ dự án; xóa tất cả chỉ do chủ dự án.

## Hồ sơ bằng tên và lưu lâu dài

Ghi chú tương thích dữ liệu lịch: `title` hiện chứa tên khách hàng. Hai trường cũ `durationMinutes` và `groupNotes` đã bỏ khỏi model, form và kiểm tra hợp lệ: app mới chỉ ghi `title`, `startsAt`, `phoneNumber`, `description`, `type`; bộ quyền vẫn chấp nhận hai trường cũ nếu bản app cũ còn gửi lên, nên hãy deploy `firestore.rules` trước khi phát hành bản app mới. Chú thích tốp ca không bắt buộc trong ô Mô tả. Không sửa hoặc xóa dữ liệu lịch cũ.

Tên là tên hiển thị, không phải thông tin đăng nhập hoặc mã khôi phục. Hai người có thể dùng cùng một tên nhưng vẫn có hai UID và quyền sở hữu khác nhau. Đổi tên không đổi UID hoặc chuyển quyền sở hữu dự án/lịch hẹn.

Phiên xác thực được lưu trên chính thiết bị. Mở lại ứng dụng hoặc khởi động lại điện thoại vẫn giữ hồ sơ. Xóa dữ liệu ứng dụng, gỡ/cài lại hoặc chuyển điện thoại có thể làm mất tài khoản ẩn danh; nhập lại cùng tên **không** lấy lại tài khoản hoặc quyền sở hữu cũ. MVP chưa có chức năng sao lưu/khôi phục tài khoản ẩn danh và không cung cấp nút đăng xuất.

Tài khoản email/mật khẩu cũ đang còn đăng nhập được giữ nguyên UID khi chuyển sang giao diện mới. Ứng dụng không yêu cầu tạo lại tài khoản cho phiên này, nhưng không tự khôi phục quyền sở hữu của một tài khoản cũ đã mất phiên.

Dự án, lịch hẹn, trò chuyện và bình luận là không gian chung cho người dùng đã xác thực. Hồ sơ riêng tại `/users/{uid}` không được mở đọc công khai; việc mở dự án không đồng nghĩa công khai thông tin email cũ.

## Chạy cục bộ

Yêu cầu Node 20+, một Firebase project và tài khoản Expo/EAS. Sao chép `.env.example` thành `.env`, điền cấu hình Firebase client, sau đó bật **Anonymous** tại Firebase Console → Authentication → Sign-in method. Nếu chưa bật nhà cung cấp này, thao tác tạo hồ sơ bằng tên sẽ không hoạt động.

Không bật tùy chọn tự động xóa tài khoản ẩn danh không hoạt động nếu muốn giữ hồ sơ lâu dài. Không cần xóa tài khoản email/mật khẩu cũ hoặc thay đổi UID của người đang sử dụng.

```bash
npm install
cd functions && npm install && cd ..
npm run typecheck
npm test
npm run firebase:test
npm --prefix functions test
npx expo start
```

Chạy trên Android/iOS bằng development build (khuyến nghị cho push notification):

```bash
npx eas login
npx eas init
npx eas build --profile development --platform android
npx eas build --profile development --platform ios
```

`expo-dev-client` đã được cấu hình trong dự án. AsyncStorage là thư viện native: cần tạo/cài development hoặc preview build mới nếu bản cài cũ chưa chứa thư viện này; chỉ tải JavaScript mới vào bản cài cũ không đủ. Tương tự, thay đổi file âm báo cần bản cài mới. Chưa có bản APK/IPA mới được phát hành trong đợt cập nhật mã nguồn này.

Trên Android, ứng dụng dùng hai hộp chọn riêng cho ngày và giờ; iOS dùng bộ chọn ngày-giờ kết hợp.

Thay `REPLACE_WITH_EAS_PROJECT_ID` trong `app.json` hoặc đặt `EXPO_PUBLIC_EAS_PROJECT_ID`. Thiết bị thật cần cho kiểm thử thông báo từ xa. iOS build cần tài khoản Apple Developer; Android preview profile sinh APK có thể gửi cho bạn bè cài thử.

## Firebase

Kiểm tra đúng Firebase project đang chọn trước khi triển khai (`firebase use`). Để kiểm thử cục bộ và triển khai quyền truy cập/chỉ mục:

```bash
npx firebase-tools emulators:start
npx firebase-tools deploy --only firestore:rules,firestore:indexes
```

Rules mới mở cả dữ liệu dự án cũ cho mọi người đã xác thực trong app; không mở cho truy cập chưa xác thực. Chúng vẫn chặn thay đổi chủ sở hữu và xóa lịch không đúng quyền. Cấu hình Authentication và việc triển khai Rules cần được kiểm tra riêng; chỉnh mã nguồn không tự hoàn tất các bước trên Firebase Console.

### Thông báo và giới hạn của gói Spark

Dự án hiện dùng luồng client trên Spark, chưa triển khai Cloud Functions. Ứng dụng gửi Expo Push từ thiết bị thực hiện thao tác và lấy toàn bộ token đã đăng ký qua truy vấn `collectionGroup('pushTokens')`. Vì vậy Rules cho phép người đã xác thực đọc token thông báo, nhưng không cho đọc hồ sơ riêng của người khác. Đây là đánh đổi bảo mật của MVP: người dùng đã xác thực có thể thu thập token và lạm dụng việc gửi thông báo. Không coi luồng này là hệ thống thông báo được bảo vệ bởi máy chủ.

Thông báo gửi từ client có thể bị bỏ lỡ nếu mất mạng hoặc ứng dụng đóng giữa thao tác. Khi vào app, ứng dụng đồng bộ nhắc cục bộ cho tất cả dự án, không cần mở từng dự án. Nhắc cục bộ chỉ có trên thiết bị đã đồng bộ lịch; không bảo đảm thiết bị chưa mở app nhận đủ lịch nhắc. Mỗi điện thoại cần mở app và cấp quyền thông báo để đăng ký token. APNs/FCM/Expo và hệ điều hành vẫn có thể giao thông báo chậm hoặc không phát âm khi bị chặn quyền, bật im lặng hay tiết kiệm pin.

Mã nguồn Functions được giữ cho phương án máy chủ sau này. Khi có gói/dịch vụ Firebase phù hợp và muốn sử dụng, kiểm tra cấu hình rồi triển khai riêng:

```bash
npm --prefix functions run build
npx firebase-tools deploy --only functions:createTelegramLink,functions:getTelegramStatus,functions:unlinkTelegram,functions:telegramBotWebhook,functions:dispatchEventReminder,functions:notifyEventCreatedTelegram,functions:notifyEventStatusChangedTelegram,functions:notifyEventDeletedTelegram
```

Scheduled Function tìm sự kiện trong cửa sổ khoảng 20 phút tới; Scheduler/Functions production thường yêu cầu billing. Luồng máy chủ cho phép kiểm soát quyền gửi và gửi khi client đã đóng, nhưng vẫn không bảo đảm âm báo đến đúng giây. Không bật đồng thời các luồng gửi cùng loại thông báo mà chưa kiểm tra khả năng gửi trùng. Không commit service-account hoặc khóa riêng.

## Luồng kiểm thử thủ công

1. Cài development/preview build mới trên hai điện thoại; mỗi máy chỉ nhập tên, không nhập email/mật khẩu. Có thể thử cùng tên để xác nhận hai hồ sơ vẫn độc lập.
2. Đổi tên trên A, đóng hẳn app rồi mở lại; khởi động lại điện thoại. Kiểm tra tên mới, UID và quyền sở hữu vẫn giữ, không hiện yêu cầu tạo lại hồ sơ.
3. A tạo dự án và lịch hẹn; B nhìn thấy ngay mà không nhận lời mời hay bấm tham gia. Cả hai cũng thấy các dự án/lịch hẹn cũ.
4. B thêm lịch vào dự án của A. Thử bốn loại lịch, mô tả, thời lượng và chú thích tốp ca; kiểm tra thông báo tạo lịch trên các máy đã cấp quyền.
5. Gửi tin trong trò chuyện chung và bình luận trong một lịch hẹn; kiểm tra tên hiển thị khi gửi sau khi đổi tên.
6. Đồng bộ lịch xa hơn 20 phút trên cả hai máy và kiểm tra nhắc cục bộ. Kiểm tra riêng khi nền/khóa màn hình; chỉ kiểm thử scheduled function nếu đã triển khai nó.
7. B xóa được lịch do B tạo nhưng không xóa lịch do A tạo hoặc xóa tất cả trong dự án của A. A xóa được từng lịch và xóa tất cả. Thử sửa trực tiếp dữ liệu để xác nhận Rules chặn giả mạo tác giả hoặc chuyển chủ dự án.
8. Kiểm tra phiên email cũ còn đăng nhập vẫn giữ UID và quyền. Kiểm tra truy cập chưa xác thực bị từ chối và người dùng khác không đọc được hồ sơ riêng `/users/{uid}`.

Chạy toàn bộ kiểm tra từ một bản cài sạch bằng `npm run check`. Lệnh này gồm lint, typecheck, kiểm thử client, Functions và Firestore Rules trên emulator.

## Xóa lịch hẹn và âm báo

- Danh sách và trang chi tiết có **Xóa lịch hẹn**, dành cho người tạo hoặc chủ dự án. Hộp xác nhận hiển thị tên lịch; bình luận cũng bị xóa.
- **Xóa tất cả lịch hẹn** dành cho chủ dự án, bao gồm cả lịch cũ đang ẩn, không phát chuông hàng loạt. Nếu mất kết nối giữa chừng, tải lại danh sách rồi thực hiện lại cho phần còn lại.
- Mặc định `EXPO_PUBLIC_USE_DELETE_FUNCTIONS=false`: ứng dụng xóa trực tiếp theo Firestore Rules và gửi Expo Push từ thiết bị đang xóa đến các thiết bị đã đăng ký trong toàn app, kể cả người xóa. Luồng này không gọi Function chưa tồn tại, tránh lỗi `not found 404`; thông báo có thể không gửi nếu ứng dụng bị đóng giữa thao tác.
- Chỉ khi Functions đã được triển khai và kiểm tra, đặt `EXPO_PUBLIC_USE_DELETE_FUNCTIONS=true` để chọn luồng máy chủ. Luồng này xóa theo từng đợt tối đa 200 lịch và ghi tác vụ thông báo cùng giao dịch xóa; thao tác xóa lại cùng lịch không tạo tác vụ mới. Tác vụ tự dọn lịch cũ không phát chuông xóa.
- Android dùng `app/custom/_sound.wav` trên kênh `hen-ca-deletion-v2`. iOS dùng `event_deleted.wav`. [Apple](https://developer.apple.com/documentation/usernotifications/unnotificationsound), [Expo](https://docs.expo.dev/versions/v54.0.0/sdk/notifications/).
- Ứng dụng hủy nhắc cục bộ khi nhận thông tin xóa hoặc đồng bộ lại lúc mở app. Khi máy ngoại tuyến hoặc app bị hệ điều hành đóng, nhắc cục bộ đã lưu có thể vẫn reo trước lần đồng bộ tiếp theo. Push phụ thuộc quyền thông báo, chế độ im lặng và kết nối thiết bị; tác vụ gửi lại sau lỗi có thể làm lặp thông báo.

Để thử luồng Spark trên Android, triển khai Rules/chỉ mục và tạo **bản cài mới** có AsyncStorage cùng âm thanh:

```bash
npx firebase-tools deploy --only firestore:rules,firestore:indexes
npx eas build --profile preview --platform android
```

Với iOS, tạo bản build bằng profile phân phối nội bộ phù hợp và cài bản cập nhật. Khi có thể, cập nhật đè lên ứng dụng hiện có thay vì xóa dữ liệu/gỡ ứng dụng để tránh mất hồ sơ ẩn danh. Mỗi người cần mở bản mới ít nhất một lần để đăng ký kênh âm thanh và token. Lệnh deploy thay đổi dự án Firebase đang chọn; kiểm tra project trước khi chạy.

Kiểm tra bằng hai thiết bị: người tạo xóa một lịch → cả hai nhận đúng âm thanh → lịch biến mất → không còn bình luận; chủ dự án xóa tất cả → các lịch bị xóa nhưng dự án/trò chuyện chung giữ nguyên. Dùng `npm test` và `npm run firebase:test` để kiểm tra logic và Rules, bao gồm quyền xóa trực tiếp và việc chặn tạo tác vụ thông báo giả. Kiểm thử tự động không thay thế kiểm thử push và lưu phiên trên điện thoại thật.

## Bản web cài trên màn hình chính (PWA)

Ứng dụng có thêm bản web tĩnh, cài được lên màn hình chính iPhone/iPad và nhận thông báo đầy đủ. Bản web dùng chung Firebase project, chung dữ liệu và chung tài khoản với app di động.

### Yêu cầu bắt buộc để có thông báo trên iOS

- iOS **chỉ** gửi Web Push cho PWA đã **Thêm vào màn hình chính**. Mở bằng tab Safari sẽ không nhận được thông báo.
- Trang phải chạy trên **HTTPS**. `localhost` cũng được coi là an toàn khi phát triển.
- Cần **khoá VAPID** của Firebase Cloud Messaging cho Web Push. Lấy tại Firebase Console → Project Settings → Cloud Messaging → Web Push certificates, rồi thêm vào `.env`:

```bash
EXPO_PUBLIC_FIREBASE_VAPID_KEY=<khoá VAPID>
```

Nếu chưa có khoá, app web vẫn chạy bình thường; chỉ phần push bị tắt và app hiện băng nhắc cấu hình.

### Dựng và triển khai

```bash
npm run web          # dựng dist/ cho hosting
npm run serve:web    # xem thử cục bộ tại http://127.0.0.1:4180
npm run deploy:web   # dựng rồi deploy lên Firebase Hosting
```

`npm run web` gọi `expo export --platform web`, sau đó sao chép `public/` (manifest, service worker, icon) vào `dist/` và gắn đúng tên bundle đã băm vào `dist/service-worker-boot.js`. Service worker đăng ký ở phạm vi `/` nên nhận được push khi PWA đã đóng. Web Push được gửi bởi callable Function `sendWebPush` qua Firebase Admin SDK, không dùng FCM legacy/API key trong trình duyệt.

`npm run deploy:web` deploy cả Hosting và Functions để endpoint gửi Web Push luôn đồng bộ. Firestore rules và indexes không bị thay đổi.

### Đăng ký nhận thông báo

- Sau khi đăng nhập, app web hiện băng **Bật thông báo**; người dùng bấm một lần để cấp quyền.
- Trên iPhone, băng này hướng dẫn thao tác **Chia sẻ → Thêm vào màn hình chính** trước, vì Safari không cho phép yêu cầu quyền thông báo khi chưa cài.
- Token web được lưu vào `/users/{uid}/pushTokens` với `platform: 'web'`, cạnh token Expo của app di động. Thông báo lịch hẹn mới, khách hủy, khách trở lại và tin nhắn riêng đều được gửi tới cả hai loại thiết bị.
- Token web được làm mới khi mở app và định kỳ 12 giờ, vì iOS có thể hết hạn đăng ký push.
- Thông báo xoá lịch (`event-deleted`) dùng `event_deleted.wav` trên iOS và `app/custom/_sound.wav` trên Android; các thông báo khác dùng `app/custom/_sound.wav`.

### Khác biệt so với app di động

- Bản web không có nhắc cục bộ trước 20 phút (hệ điều hành không cho phép hẹn giờ khi tab đã đóng). Thông báo vẫn đến qua push khi có người tạo, huỷ hoặc đổi lịch.
- PWA dùng IndexedDB để giữ phiên và dữ liệu khi tải lại hoặc mở offline. Chỉ nên dùng một tab một lúc; mở nhiều tab có thể phải tải lại một lần.
- `Alert.alert` của react-native-web bỏ qua nút bấm, nên app web dùng `src/lib/alerts.ts` để hộp thoại xác nhận hoạt động đúng.

### Kiểm thử trên iPhone thật

1. Deploy bản web, mở địa chỉ bằng Safari trên iPhone.
2. Chia sẻ → **Thêm vào màn hình chính**, rồi mở app từ biểu tượng vừa tạo.
3. Đăng nhập và bấm **Bật thông báo** khi được hỏi.
4. Từ app di động hoặc máy khác, tạo một lịch hẹn mới để kiểm tra thông báo.
## Thông báo qua Telegram

- Trong webapp, vào **Cài đặt → Nhắc lịch qua Telegram → Liên kết Telegram**. Mở bot và bấm **Start**; quay lại webapp để kiểm tra liên kết. Mã liên kết dùng một lần, hết hạn sau 15 phút.
- Telegram gửi các thông báo tạo lịch, nhắc lịch 20 phút trước giờ hẹn, hủy/khôi phục và xóa lịch, kể cả khi webapp đã đóng. Thông báo tin nhắn trong webapp không gửi qua Telegram. Người dùng có thể tự chọn âm thanh cho cuộc trò chuyện với bot trong cài đặt thông báo Telegram; Bot API không chọn âm thanh thay người dùng.
- Trước khi triển khai Functions, tạo bot riêng cho Hẹn Ca bằng `@BotFather` (liên kết sẽ đăng ký webhook cho bot), sau đó cấu hình hai Firebase secrets:

```bash
npx firebase-tools functions:secrets:set TELEGRAM_BOT_TOKEN
npx firebase-tools functions:secrets:set TELEGRAM_WEBHOOK_SECRET
npx firebase-tools deploy --only functions
```

`TELEGRAM_WEBHOOK_SECRET` cần chuỗi ngẫu nhiên tối thiểu 32 ký tự. Khi người dùng tạo liên kết, backend tự đăng ký webhook với Telegram. Bot token chỉ được lưu trong Firebase Secret Manager; dữ liệu liên kết Telegram chỉ được đọc/ghi bởi Functions. Cloud Functions và Cloud Tasks cần dự án Firebase có billing phù hợp.

## Giới hạn MVP

Việc phân phối App Store/Play Store cần tài khoản nhà phát triển tương ứng; profile `preview` dùng để chia sẻ bản thử nội bộ.
