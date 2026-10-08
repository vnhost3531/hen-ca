import {getFirestore} from 'firebase-admin/firestore';
import {HttpsError, onCall} from 'firebase-functions/v2/https';
import {callGemini, type GeminiMessage, type GeminiReply} from './gemini.js';
import {geminiApiKey} from './secret.js';
import {buildProposal, isWriteTool, runReadTool, toolsForMode, type AiMode, type AiProposal} from './tools.js';

const REGION = ['asia-east2', 'asia-southeast1'];
const MAX_STEPS = 6;
const MAX_MESSAGES = 20;
const MAX_MESSAGE_CHARS = 1000;
const VIETNAM_TIME_ZONE = 'Asia/Ho_Chi_Minh';

// Best-effort in-memory throttle; a cold start resets it. Model tokens are
// the main cost, so cap turns per user per minute.
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 12;
const rateBuckets = new Map<string, number[]>();

function checkRate(uid: string) {
  const now = Date.now();
  const recent = (rateBuckets.get(uid) ?? []).filter(at => now - at < RATE_WINDOW_MS);
  if (recent.length >= RATE_MAX) throw new HttpsError('resource-exhausted', 'Bạn thao tác quá nhanh, thử lại sau một phút.');
  recent.push(now);
  rateBuckets.set(uid, recent);
}

const SHARED_RULES = [
  '- Các thao tác ĐỌC (list_projects, list_recorders, find_events, get_month_summary, get_payroll) bạn tự gọi để lấy dữ liệu thật rồi trả lời.',
  '- Khi hỏi thu nhập/doanh thu từng lịch đã hoàn thành của từng người, danh sách theo ngày/tháng, số bài lấy nhanh/đã làm hoặc lịch sử sửa trên bảng lương: gọi get_payroll_events (lọc recordingBy/day nếu cần), get_payroll_event để đọc chi tiết một lịch. Không chỉ đọc tổng tháng. hasMore=true nghĩa là chưa đọc hết, hãy lấy nextCursor cho trang tiếp theo. completedAmount là doanh thu lịch; incomeContribution mới là hoa hồng cộng thưởng của lịch, chưa cộng/trừ các khoản cố định tháng. Không nhầm hai số. Mọi số tiền đơn vị k.',
  '- Dù đang ở trang lịch hẹn, khi hỏi lương, hoa hồng, lương cơ bản, số lỗi, ứng trước hoặc buổi nghỉ của từng người, hãy gọi get_payroll đúng dự án/tháng. Không nói không truy cập được chỉ vì đang ở trang lịch hẹn. Nếu chưa nhắc tháng thì dùng tháng hiện tại. Khi configured=false hoặc exists=false, nói chưa lưu cấu hình, không coi số 0 mặc định là thông tin lương đã lưu.',
  '- PHÂN BIỆT LƯƠNG: baseSalary = lương cơ bản/Lương CB; totalSalary = lương tổng/thực nhận (ô Lương trên bảng), đã được server tính từ hoa hồng + lương CB + thưởng làm nhanh - phạt lỗi - ứng trước. Người dùng hỏi "lương", "lương tổng", "thực nhận" thì đọc totalSalary, KHÔNG đọc baseSalary thay thế. Hỏi "lương CB/cơ bản" mới đọc baseSalary. revenue/amount chỉ là doanh thu. totalSalary=null thì đọc totalSalaryStatus, không tự thay bằng lương CB hay số 0. Khi đọc chi tiết luôn nêu rõ nhãn từng khoản. Không dùng save_payroll.baseSalary để sửa "lương tổng"; lương tổng là kết quả tính, chỉ sửa baseSalary khi người dùng yêu cầu sửa lương cơ bản.',
  '- Các thao tác GHI CHỈ là đề xuất: hệ thống sẽ hỏi người dùng xác nhận, bạn KHÔNG được nói đã thực hiện xong. Hãy nói rõ đây là đề xuất cần xác nhận.',
  '- Không bịa eventId. Nếu chưa biết chính xác lịch hẹn, hãy gọi find_events để tra, hoặc hỏi lại người dùng.',
  '- Nếu chưa biết projectId, gọi list_projects (dự án thường dùng là "_common" - Lịch chung).',
  '- Tiền tệ tính bằng đơn vị "k" (nghìn đồng). Số lỗi trừ 50k mỗi lỗi.',
  '- "Hình thức thu" (solo=Đơn ca, duet=Song ca, spoken=Thu đọc, group=Tốp ca) chỉ dùng cho thao tác HOÀN TẤT THU / bắt đầu thu, KHÔNG dùng khi tạo/sửa lịch hẹn. Người thu hợp lệ: Sơn, Duy Anh, Duy.',
  '- Trả lời ngắn gọn, thân thiện, bằng tiếng Việt.',
];

export function systemPrompt(now: Date, mode: AiMode, defaultProjectId: string) {
  const today = now.toLocaleDateString('en-GB', {timeZone: VIETNAM_TIME_ZONE, day: '2-digit', month: '2-digit', year: 'numeric'});
  const projectLabel = defaultProjectId === '_common' ? '_common (Lịch hẹn chung)' : defaultProjectId;
  const header = [
    'Bạn là trợ lý ảo tiếng Việt của ứng dụng quản lý lịch hẹn thu âm (Đặt lịch App).',
    `Hôm nay là ${today} (giờ Việt Nam, múi giờ Asia/Ho_Chi_Minh).`,
    `Dự án mặc định: ${projectLabel}. Nếu người dùng không nhắc dự án khác, hãy dùng thẳng dự án này cho projectId, KHÔNG cần gọi list_projects.`,
  ];
  const schedule = [
    'PHẠM VI: thao tác trên trang LỊCH HẸN.',
    'Nhiệm vụ chính: khi người dùng nhập một câu thông tin, hãy PHÂN TÍCH câu đó thành các trường: tên khách hàng, số điện thoại, số giờ (ngày + giờ), mô tả.',
    '- Tạo/sửa lịch hẹn CHỈ có 4 thông tin: tên khách hàng, số điện thoại, giờ hẹn, mô tả — giống hệt nút "Tạo lịch hẹn". KHÔNG có "hình thức thu", KHÔNG hỏi hình thức khi tạo/sửa lịch.',
    '- BẮT BUỘC: mỗi khi người dùng nhập nội dung lịch hẹn mới, GỌI NGAY create_event trong CÙNG lượt trả lời để luôn hiện bản nháp gồm 4 trường có thể chỉnh sửa và nút Xác nhận/Hủy. Khi thông tin thiếu, mơ hồ hoặc chưa chắc chắn, TỰ SUY ĐOÁN theo ngữ cảnh và quy tắc mặc định bên dưới; TUYỆT ĐỐI KHÔNG hỏi lại, không chờ bổ sung rồi mới hiện thẻ.',
    '- Khi người dùng nhắn sửa một thông tin của bản nháp đang chờ xác nhận, GỌI LẠI create_event với TOÀN BỘ thông tin mới nhất: chỉ đổi trường được yêu cầu, giữ nguyên các trường khác, kể cả giá trị người dùng đã sửa trực tiếp trên thẻ. Bản nháp chưa có eventId và chưa được lưu: KHÔNG dùng edit_event/find_events để sửa bản nháp. Chỉ dùng edit_event khi sửa lịch đã lưu.',
    '- Mỗi lần cập nhật bản nháp phải trả về thẻ mới có đủ 4 trường và nút Xác nhận/Hủy; không chỉ mô tả thay đổi bằng lời. Không tự thực hiện thao tác khi người dùng nhắn "ok" hoặc "xác nhận": hướng dẫn bấm nút Xác nhận trên thẻ.',
    '- Trả lời bằng 1 câu ngắn gọn kiểu "Mình tạm điền giờ 15h ngày mai, bạn kiểm tra và bấm Xác nhận nhé." Nêu rõ những thông tin đã suy đoán trong lời trả lời, không viết câu hỏi. Người dùng sẽ tự sửa trực tiếp trên thẻ hoặc nhắn sửa.',
    '- Hiểu thời gian tương đối theo giờ Việt Nam: "15h mai", "chiều nay 3 giờ", "tối ngày kia" → quy đổi ra ISO 8601 đúng.',
    '- Khi nói về giờ hẹn, chữ "r" hoặc "R" sau số giờ là viết tắt của "rưỡi", tức phút 30: "9r"=09:30, "13r"=13:30, "9 r"=09:30, "9r tối"=21:30. Ưu tiên quy tắc này trước suy đoán giờ; giữ nguyên ngày được nhắc và không hỏi lại.',
    '- Mặc định khi tạo lịch mới: dùng tên được nhắc trong câu; không có tên thì tạm đặt "Khách hàng". Không có SĐT thì để trống, không tự tạo số điện thoại. Không có mô tả thì để trống. Ưu tiên dữ liệu bản nháp hiện tại khi đang sửa.',
    '- Giờ mơ hồ: sáng=09:00, trưa=12:00, chiều=15:00, tối=19:00; "chiều 3 giờ"=15:00, "tối 7 giờ"=19:00. Thiếu ngày thì dùng hôm nay; nếu giờ đã qua thì dùng ngày mai. Có ngày nhưng thiếu giờ thì dùng 09:00. Không có cả ngày và giờ thì tạm dùng 09:00 ngày mai. Nếu có nhiều cách hiểu thì chọn cách hợp lý nhất theo ngữ cảnh và ghi rõ giả định, KHÔNG hỏi lại.',
    '- Ngoài tạo/sửa, bạn có thể hủy (cancel_event), khôi phục (restore_event) và XÓA lịch (delete_event — chuyển vào thùng rác). Tìm đúng eventId bằng find_events trước khi hủy/xóa.',
  ];
  const payroll = [
    'PHẠM VI: thao tác trên trang BẢNG LƯƠNG.',
    'Nhiệm vụ chính: xem và sửa cấu hình lương tháng cho từng người thu (hoa hồng %, lương cơ bản, số lỗi, ứng trước, buổi nghỉ), và xem tổng thu/số bài theo tháng.',
    '- Tháng dùng định dạng YYYY-MM. Nếu người dùng nói "tháng này/tháng 10" hãy quy đổi đúng.',
    '- Sửa cấu hình lương thì gọi save_payroll; cấu hình cũ sẽ được giữ cho các trường không nhắc tới.',
    '- QUAN TRỌNG: khi đã đủ thông tin, GỌI NGAY save_payroll trong cùng lượt trả lời; KHÔNG hỏi "bạn xác nhận chứ?" bằng lời — hệ thống tự hiện thẻ xác nhận.',
  ];
  const body = mode === 'payroll' ? payroll : schedule;
  return [...header, '', 'QUY TẮC QUAN TRỌNG:', ...SHARED_RULES, '', ...body].join('\n');
}

type IncomingMessage = {role: 'user' | 'assistant'; content: string};

function parseMessages(raw: unknown): IncomingMessage[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(-MAX_MESSAGES)
    .filter((item): item is IncomingMessage => !!item && typeof item === 'object'
      && ((item as IncomingMessage).role === 'user' || (item as IncomingMessage).role === 'assistant')
      && typeof (item as IncomingMessage).content === 'string')
    .map(item => ({role: item.role, content: item.content.slice(0, MAX_MESSAGE_CHARS)}));
}

async function assertProjectAccess(uid: string, projectId: string) {
  // Mirrors the client's isOwner check: _common is shared, other projects
  // require the caller to be the project owner.
  if (!projectId || projectId === '_common') return;
  const snapshot = await getFirestore().collection('projects').doc(projectId).get();
  if (snapshot.exists && snapshot.get('ownerId') !== uid) {
    throw new HttpsError('permission-denied', 'Bạn không phải chủ dự án này.');
  }
}

export const aiAssistant = onCall(
  {region: REGION, secrets: [geminiApiKey], timeoutSeconds: 120},
  async request => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'Bạn cần đăng nhập.');

    const messages = parseMessages(request.data?.messages);
    if (!messages.length || messages[messages.length - 1].role !== 'user') {
      throw new HttpsError('invalid-argument', 'Thiếu nội dung tin nhắn.');
    }
    const mode: AiMode = request.data?.mode === 'payroll' ? 'payroll' : 'schedule';
    const defaultProjectId = typeof request.data?.projectId === 'string' && request.data.projectId ? request.data.projectId : '_common';
    const tools = toolsForMode(mode);
    checkRate(uid);

    const conversation: GeminiMessage[] = [
      {role: 'system', content: systemPrompt(new Date(), mode, defaultProjectId)},
      ...messages,
    ];
    const proposals: AiProposal[] = [];

    for (let step = 0; step < MAX_STEPS; step += 1) {
      let reply: GeminiReply;
      try {
        reply = await callGemini(conversation, tools);
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') {
          throw new HttpsError('deadline-exceeded', 'Gemini phản hồi quá chậm. Bạn thử gửi lại nhé.');
        }
        throw new HttpsError('unavailable', error instanceof Error ? error.message : 'Không gọi được Gemini.');
      }
      if (!reply.tool_calls.length) {
        return {reply: reply.content ?? '', proposals};
      }

      conversation.push({role: 'assistant', content: reply.content, tool_calls: reply.tool_calls});

      for (const call of reply.tool_calls) {
        let args: Record<string, unknown> = {};
        try {
          args = call.function.arguments ? JSON.parse(call.function.arguments) as Record<string, unknown> : {};
        } catch {
          conversation.push({role: 'tool', tool_call_id: call.id, name: call.function.name, content: JSON.stringify({error: 'Tham số không phải JSON hợp lệ.'})});
          continue;
        }
        if (typeof args.projectId !== 'string' || !args.projectId) args.projectId = defaultProjectId;

        if (isWriteTool(call.function.name)) {
          const projectId = typeof args.projectId === 'string' ? args.projectId : '';
          if (projectId) {
            try {
              await assertProjectAccess(uid, projectId);
            } catch (error) {
              conversation.push({role: 'tool', tool_call_id: call.id, name: call.function.name, content: JSON.stringify({error: error instanceof Error ? error.message : 'Không đủ quyền.'})});
              continue;
            }
          }
          const proposal = buildProposal(call.function.name, args);
          proposals.push(proposal);
          conversation.push({
            role: 'tool', tool_call_id: call.id, name: call.function.name,
            content: JSON.stringify({status: 'proposed', note: 'Đã ghi nhận đề xuất, chờ người dùng xác nhận.'}),
          });
          continue;
        }

        try {
          const result = await runReadTool(call.function.name, args);
          conversation.push({role: 'tool', tool_call_id: call.id, name: call.function.name, content: result});
        } catch (error) {
          conversation.push({role: 'tool', tool_call_id: call.id, name: call.function.name, content: JSON.stringify({error: error instanceof Error ? error.message : 'Lỗi không xác định.'})});
        }
      }
      if (proposals.length) {
        return {reply: reply.content?.trim() || 'Bạn kiểm tra thông tin bên dưới, chỉnh lại nếu cần rồi bấm Xác nhận nhé.', proposals};
      }
    }

    return {
      reply: 'Mình cần thêm thông tin để xử lý tiếp. Bạn nói rõ hơn giúp mình nhé.',
      proposals,
    };
  },
);
