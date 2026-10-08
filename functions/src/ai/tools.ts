import {FieldPath, getFirestore, Timestamp} from 'firebase-admin/firestore';
import type {ToolDefinition} from './gemini.js';

const VIETNAM_TIME_ZONE = 'Asia/Ho_Chi_Minh';
export const RECORDERS = ['Duy Anh', 'Duy', 'Sơn'] as const;
export const PAID_RECORDERS = ['Duy Anh', 'Duy'] as const;
export const ERROR_PENALTY = 50;
const QUICK_TAKE_SONG_BONUS = 15;

export const EVENT_LABELS: Record<string, string> = {solo: 'Đơn ca', duet: 'Song ca', spoken: 'Thu đọc', group: 'Tốp ca'};

export type AiFieldOption = {value: string; label: string};
export type AiField = {
  key: string;
  label: string;
  value: string;
  type?: 'text' | 'number' | 'datetime' | 'enum';
  options?: AiFieldOption[];
};

export type AiProposal = {
  id: string;
  kind: string;
  projectId: string;
  eventId?: string;
  summary: string;
  params: Record<string, unknown>;
  fields?: AiField[];
};

export type AiMode = 'schedule' | 'payroll';

const EVENT_STATUS_LABELS: Record<string, string> = {
  scheduled: 'đã lên lịch', cancelled: 'khách hủy', recording: 'đang thu',
  'not-arrived': 'khách chưa tới', completed: 'đã hoàn tất',
};

function toDate(value: unknown): Date | null {
  if (value instanceof Timestamp) return value.toDate();
  if (typeof value === 'string') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

function formatViDate(date: Date) {
  const day = date.toLocaleDateString('en-GB', {timeZone: VIETNAM_TIME_ZONE, day: '2-digit', month: '2-digit'});
  const time = date.toLocaleTimeString('en-GB', {timeZone: VIETNAM_TIME_ZONE, hour: '2-digit', minute: '2-digit', hour12: false});
  return `${day} ${time}`;
}

// Editable datetime shown in the confirmation form: "dd/mm/yyyy HH:mm".
function formatViDateTime(date: Date) {
  const dateText = date.toLocaleDateString('en-GB', {timeZone: VIETNAM_TIME_ZONE, day: '2-digit', month: '2-digit', year: 'numeric'});
  const time = date.toLocaleTimeString('en-GB', {timeZone: VIETNAM_TIME_ZONE, hour: '2-digit', minute: '2-digit', hour12: false});
  return `${dateText} ${time}`;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

// Range of a "YYYY-MM" month in Vietnam local time.
function monthRange(monthKey: string) {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) throw new Error('monthKey phải có dạng YYYY-MM.');
  const year = Number(match[1]);
  const month = Number(match[2]);
  const offsetMs = 7 * 60 * 60 * 1000;
  const start = new Date(Date.UTC(year, month - 1, 1) - offsetMs);
  const end = new Date(Date.UTC(year, month, 1) - offsetMs);
  return {start, end};
}

async function loadEvents(projectId: string, from?: Date, to?: Date, limit = 200) {
  const db = getFirestore();
  let query = db.collection('projects').doc(projectId).collection('events') as FirebaseFirestore.Query;
  if (from) query = query.where('startsAt', '>=', Timestamp.fromDate(from));
  if (to) query = query.where('startsAt', '<', Timestamp.fromDate(to));
  query = query.orderBy('startsAt').limit(limit);
  const snapshot = await query.get();
  return snapshot.docs.map(doc => ({id: doc.id, ...doc.data()}) as Record<string, unknown> & {id: string});
}

type ReadTool = (args: Record<string, unknown>) => Promise<unknown>;

function jsonDates(value: unknown): unknown {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (Array.isArray(value)) return value.map(jsonDates);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, jsonDates(item)]));
  return value;
}

function completedDetail(event: Record<string, unknown> & {id: string}, settings: Record<string, Record<string, unknown>>) {
  const name = asString(event.recordingBy);
  const percent = settings[name]?.commissionPercent;
  const paid = (PAID_RECORDERS as readonly string[]).includes(name);
  const configured = typeof percent === 'number' && Number.isFinite(percent) && percent >= 0 && percent <= 100;
  const revenue = asNumber(event.completedAmount);
  const quickTakeBonus = name === 'Duy Anh' ? asNumber(event.quickTakeDoneSongCount) * QUICK_TAKE_SONG_BONUS : 0;
  const commissionAmount = paid && configured ? revenue * percent / 100 : null;
  const startsAt = toDate(event.startsAt);
  return {
    eventId: event.id, title: asString(event.title), phoneNumber: asString(event.phoneNumber), description: asString(event.description),
    startsAt: startsAt?.toISOString() ?? null, startsAtVietnam: startsAt ? formatViDateTime(startsAt) : null,
    status: asString(event.status), type: asString(event.type), typeLabel: EVENT_LABELS[asString(event.type)], groupSize: event.groupSize ?? null,
    recordingBy: name, completedAmount: revenue, completedSongCount: event.completedSongCount ?? 1,
    quickTakeSongCount: event.quickTakeSongCount ?? null, quickTakeDoneSongCount: event.quickTakeDoneSongCount ?? null,
    completionNotes: asString(event.completionNotes), completedAt: jsonDates(event.completedAt ?? null),
    commissionPercent: paid && configured ? percent : null, commissionAmount, quickTakeBonus,
    incomeContribution: commissionAmount === null ? null : commissionAmount + quickTakeBonus,
    incomeMeaning: 'completedAmount là doanh thu của lịch. incomeContribution là hoa hồng cộng thưởng làm nhanh của lịch, chưa cộng lương CB hoặc trừ lỗi/ứng trước theo tháng. Sơn chỉ thống kê doanh thu, không tính lương.',
    history: jsonDates({amount: event.completionEditHistory ?? [], songCount: event.completionSongEditHistory ?? [], quickTakeSongs: event.quickTakeSongEditHistory ?? [], recorder: event.recorderEditHistory ?? []}),
  };
}

const readTools: Record<string, ReadTool> = {
  async get_payroll_events(args) {
    const projectId = asString(args.projectId);
    const monthKey = asString(args.monthKey);
    if (!projectId) throw new Error('Thiếu projectId.');
    const {start, end} = monthRange(monthKey);
    let query = getFirestore().collection('projects').doc(projectId).collection('events')
      .where('startsAt', '>=', Timestamp.fromDate(start)).where('startsAt', '<', Timestamp.fromDate(end))
      .orderBy('startsAt').orderBy(FieldPath.documentId());
    if (args.cursor) {
      let cursor: {startsAt?: unknown; eventId?: unknown};
      try { cursor = JSON.parse(asString(args.cursor)); } catch { throw new Error('Con trỏ trang không hợp lệ.'); }
      const date = toDate(cursor.startsAt);
      if (!date || typeof cursor.eventId !== 'string' || !cursor.eventId || cursor.eventId.includes('/')) throw new Error('Con trỏ trang không hợp lệ.');
      query = query.startAfter(Timestamp.fromDate(date), cursor.eventId);
    }
    const [page, payroll] = await Promise.all([query.limit(101).get(), getFirestore().collection('projects').doc(projectId).collection('payroll').doc(monthKey).get()]);
    const docs = page.docs.slice(0, 100);
    const name = asString(args.recordingBy);
    const day = asString(args.day);
    if (day && !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('Ngày phải có dạng YYYY-MM-DD.');
    const settings = (payroll.get('recorders') ?? {}) as Record<string, Record<string, unknown>>;
    const events = docs.map(doc => ({id: doc.id, ...doc.data()}) as Record<string, unknown> & {id: string})
      .filter(event => event.status === 'completed' && (!name || event.recordingBy === name))
      .filter(event => !day || toDate(event.startsAt)?.toLocaleDateString('sv-SE', {timeZone: VIETNAM_TIME_ZONE}) === day)
      .map(event => completedDetail(event, settings));
    const last = docs[docs.length - 1];
    return {projectId, monthKey, currencyUnit: 'k (nghìn đồng)', events, hasMore: page.size > 100,
      nextCursor: page.size > 100 && last ? JSON.stringify({startsAt: toDate(last.get('startsAt'))?.toISOString(), eventId: last.id}) : null,
      note: 'Đây là một trang dữ liệu. Nếu hasMore=true, gọi tiếp với nextCursor và giữ nguyên bộ lọc trước khi kết luận đã xem toàn bộ.',
    };
  },

  async get_payroll_event(args) {
    const projectId = asString(args.projectId);
    const eventId = asString(args.eventId);
    if (!projectId || !eventId || eventId.includes('/')) throw new Error('Thiếu dự án hoặc eventId hợp lệ.');
    const event = await getFirestore().collection('projects').doc(projectId).collection('events').doc(eventId).get();
    if (!event.exists || event.get('status') !== 'completed') throw new Error('Không tìm thấy lịch đã hoàn thành.');
    const date = toDate(event.get('startsAt'));
    if (!date) throw new Error('Lịch không có thời gian hợp lệ.');
    const monthKey = date.toLocaleDateString('sv-SE', {timeZone: VIETNAM_TIME_ZONE}).slice(0, 7);
    const payroll = await getFirestore().collection('projects').doc(projectId).collection('payroll').doc(monthKey).get();
    return {projectId, monthKey, currencyUnit: 'k (nghìn đồng)', event: completedDetail({id: event.id, ...event.data()}, (payroll.get('recorders') ?? {}) as Record<string, Record<string, unknown>>)};
  },
  async list_projects() {
    const snapshot = await getFirestore().collection('projects').get();
    return snapshot.docs.map(doc => ({projectId: doc.id, name: asString(doc.get('name')), ownerId: asString(doc.get('ownerId'))}));
  },

  async list_recorders() {
    return {recorders: RECORDERS, paidRecorders: PAID_RECORDERS, eventTypes: EVENT_LABELS};
  },

  async find_events(args) {
    const projectId = asString(args.projectId);
    if (!projectId) throw new Error('Thiếu projectId.');
    const from = toDate(args.from) ?? undefined;
    const to = toDate(args.to) ?? undefined;
    const keyword = asString(args.keyword).trim().toLowerCase();
    const status = asString(args.status);
    const events = await loadEvents(projectId, from, to);
    return events
      .filter(event => !status || asString(event.status ?? 'scheduled') === status)
      .filter(event => !keyword
        || asString(event.title).toLowerCase().includes(keyword)
        || asString(event.phoneNumber).includes(keyword))
      .map(event => {
        const startsAt = toDate(event.startsAt);
        return {
          eventId: event.id,
          title: asString(event.title),
          phoneNumber: asString(event.phoneNumber),
          description: asString(event.description),
          startsAt: startsAt ? startsAt.toISOString() : null,
          startsAtVietnam: startsAt ? formatViDate(startsAt) : null,
          status: asString(event.status ?? 'scheduled'),
          type: asString(event.type ?? 'solo'),
          recordingBy: asString(event.recordingBy),
          completedAmount: event.completedAmount ?? null,
          completedSongCount: event.completedSongCount ?? null,
        };
      });
  },

  async get_month_summary(args) {
    const projectId = asString(args.projectId);
    const monthKey = asString(args.monthKey);
    if (!projectId) throw new Error('Thiếu projectId.');
    const {start, end} = monthRange(monthKey);
    const events = await loadEvents(projectId, start, end, 500);
    const completed = events.filter(event => event.status === 'completed');
    const byRecorder: Record<string, {amount: number; songCount: number; quickTakeDoneSongCount: number}> = {};
    let totalAmount = 0;
    let totalSongs = 0;
    for (const event of completed) {
      const amount = asNumber(event.completedAmount);
      const songs = asNumber(event.completedSongCount ?? 1);
      totalAmount += amount;
      totalSongs += songs;
      const name = asString(event.recordingBy) || 'Không rõ';
      const bucket = byRecorder[name] ?? {amount: 0, songCount: 0, quickTakeDoneSongCount: 0};
      bucket.amount += amount;
      bucket.songCount += songs;
      bucket.quickTakeDoneSongCount += asNumber(event.quickTakeDoneSongCount);
      byRecorder[name] = bucket;
    }
    return {monthKey, completedCount: completed.length, totalAmount, totalSongs, byRecorder, totalsComplete: events.length < 500, amountMeaning: 'Doanh thu thu âm, không phải lương cơ bản hoặc lương thực nhận'};
  },

  async get_payroll(args) {
    const projectId = asString(args.projectId);
    const monthKey = asString(args.monthKey);
    if (!projectId || !monthKey) throw new Error('Thiếu projectId hoặc monthKey.');
    monthRange(monthKey);
    const [snapshot, monthly] = await Promise.all([
      getFirestore().collection('projects').doc(projectId).collection('payroll').doc(monthKey).get(),
      readTools.get_month_summary(args),
    ]);
    const summary = monthly as {totalsComplete: boolean; byRecorder: Record<string, {amount: number; quickTakeDoneSongCount: number}>};
    const stored = (snapshot.get('recorders') ?? {}) as Record<string, Record<string, unknown>>;
    const names = [...new Set([...RECORDERS, ...Object.keys(stored)])];
    const recorders = Object.fromEntries(names.map(name => {
      const entry = stored[name] ?? {};
      const settings = {
        configured: Object.prototype.hasOwnProperty.call(stored, name),
        salaryEnabled: (PAID_RECORDERS as readonly string[]).includes(name),
        quickTakeBonusPerSong: name === 'Duy Anh' ? QUICK_TAKE_SONG_BONUS : 0,
        commissionPercent: typeof entry.commissionPercent === 'number' && Number.isFinite(entry.commissionPercent) && entry.commissionPercent >= 0 && entry.commissionPercent <= 100 ? entry.commissionPercent : 0,
        baseSalary: typeof entry.baseSalary === 'number' && Number.isFinite(entry.baseSalary) && entry.baseSalary >= 0 ? entry.baseSalary : 0,
        errors: typeof entry.errors === 'number' && Number.isInteger(entry.errors) && entry.errors >= 0 ? entry.errors : 0,
        advance: typeof entry.advance === 'number' && Number.isFinite(entry.advance) && entry.advance >= 0 ? entry.advance : 0,
        absenceDays: typeof entry.absenceDays === 'number' && Number.isInteger(entry.absenceDays) && entry.absenceDays >= 0 && entry.absenceDays <= 31 ? entry.absenceDays : 0,
      };
      const activity = summary.byRecorder[name];
      const revenue = activity?.amount ?? 0;
      const commissionAmount = revenue * settings.commissionPercent / 100;
      const quickTakeBonus = (activity?.quickTakeDoneSongCount ?? 0) * settings.quickTakeBonusPerSong;
      const errorDeduction = settings.errors * ERROR_PENALTY;
      const totalSalary = settings.salaryEnabled && settings.configured && summary.totalsComplete
        ? commissionAmount + settings.baseSalary + quickTakeBonus - errorDeduction - settings.advance : null;
      return [name, {...settings, revenue, commissionAmount, quickTakeBonus, errorDeduction, totalSalary,
        salaryLabels: {baseSalary: 'Lương cơ bản (Lương CB)', totalSalary: 'Lương tổng/thực nhận (ô Lương)', revenue: 'Doanh thu, không phải lương'},
        totalSalaryStatus: !settings.salaryEnabled ? 'Không tính lương cho người này' : !settings.configured ? 'Chưa lưu cấu hình lương' : !summary.totalsComplete ? 'Dữ liệu tháng vượt giới hạn, chưa thể tính tổng chính xác' : 'Đã tính theo công thức của trang bảng lương',
      }];
    }));
    return {projectId, monthKey, exists: snapshot.exists, currencyUnit: 'k (nghìn đồng)', errorPenaltyPerError: ERROR_PENALTY, salaryFormula: 'doanh thu × commissionPercent / 100 + baseSalary - errors × 50 - advance + quickTakeDoneSongCount × quickTakeBonusPerSong; absenceDays không tự trừ lương; chỉ tính lương khi salaryEnabled=true', recorders};
  },
};

const BASE_PROPS = {type: 'object', additionalProperties: false} as const;

export const TOOL_DEFINITIONS: ToolDefinition[] = [
  {type: 'function', function: {name: 'get_payroll_events', description: 'Đọc từng lịch đã hoàn thành trên bảng lương theo tháng/ngày/người thu: doanh thu, hoa hồng, thu nhập từ lịch, số bài, lấy nhanh/đã làm, ghi chú, hình thức thu, lịch sử sửa. Có phân trang; luôn đọc tiếp nextCursor khi cần kiểm tra toàn bộ.', parameters: {...BASE_PROPS, properties: {projectId: {type: 'string'}, monthKey: {type: 'string', description: 'YYYY-MM theo giờ Việt Nam.'}, recordingBy: {type: 'string', description: 'Duy Anh, Duy hoặc Sơn; để trống để xem tất cả.'}, day: {type: 'string', description: 'Ngày YYYY-MM-DD, không bắt buộc.'}, cursor: {type: 'string', description: 'nextCursor từ trang trước, không tự tạo.'}}, required: ['projectId', 'monthKey']}}},
  {type: 'function', function: {name: 'get_payroll_event', description: 'Đọc đầy đủ một lịch đã hoàn thành và lịch sử sửa tiền, số bài, lấy nhanh, người thu trên bảng lương. Dùng eventId từ kết quả tra cứu, không tự bịa.', parameters: {...BASE_PROPS, properties: {projectId: {type: 'string'}, eventId: {type: 'string'}}, required: ['projectId', 'eventId']}}},
  {
    type: 'function',
    function: {
      name: 'list_projects',
      description: 'Liệt kê các dự án (project) hiện có kèm projectId.',
      parameters: {...BASE_PROPS, properties: {}},
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_recorders',
      description: 'Danh sách người thu hợp lệ, người được tính lương và các hình thức thu.',
      parameters: {...BASE_PROPS, properties: {}},
    },
  },
  {
    type: 'function',
    function: {
      name: 'find_events',
      description: 'Tìm lịch hẹn trong một dự án theo khoảng thời gian và/hoặc từ khóa tên khách.',
      parameters: {
        ...BASE_PROPS,
        properties: {
          projectId: {type: 'string', description: 'Mã dự án. Lấy từ list_projects nếu chưa biết.'},
          from: {type: 'string', description: 'ISO 8601 mốc bắt đầu (tùy chọn).'},
          to: {type: 'string', description: 'ISO 8601 mốc kết thúc (tùy chọn).'},
          keyword: {type: 'string', description: 'Từ khóa tên khách hoặc số điện thoại (tùy chọn).'},
          status: {type: 'string', enum: ['scheduled', 'cancelled', 'recording', 'not-arrived', 'completed']},
        },
        required: ['projectId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_month_summary',
      description: 'Tổng thu và số bài đã hoàn tất theo tháng, tách theo người thu.',
      parameters: {...BASE_PROPS, properties: {projectId: {type: 'string'}, monthKey: {type: 'string', description: 'Dạng YYYY-MM.'}}, required: ['projectId', 'monthKey']},
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_payroll',
      description: 'Đọc chi tiết lương từng người. baseSalary chỉ là LƯƠNG CƠ BẢN; totalSalary là LƯƠNG TỔNG/THỰC NHẬN đã tính đúng theo trang bảng lương. Có doanh thu, tiền hoa hồng, thưởng làm nhanh và các khoản trừ. configured=false là chưa lưu; totalSalary=null nghĩa là chưa tính được, không phải 0.',
      parameters: {...BASE_PROPS, properties: {projectId: {type: 'string'}, monthKey: {type: 'string', description: 'Tháng dạng YYYY-MM. Mặc định tháng hiện tại theo giờ Việt Nam.'}}, required: ['projectId', 'monthKey']},
    },
  },
  // ---- Write tools: the server never executes these; it records a proposal ----
  {
    type: 'function',
    function: {
      name: 'create_event',
      description: 'Hiển thị bản nháp lịch hẹn mới hoặc cập nhật bản nháp chưa xác nhận, với đủ 4 trường có thể sửa và nút Xác nhận/Hủy. Luôn gọi khi nhận nội dung lịch mới, kể cả còn thiếu thông tin. Không tạo ngay.',
      parameters: {
        ...BASE_PROPS,
        properties: {
          projectId: {type: 'string'},
          title: {type: 'string', description: 'Tên khách hàng.'},
          phoneNumber: {type: 'string'},
          startsAt: {type: 'string', description: 'ISO 8601 thời điểm bắt đầu (giờ Việt Nam).'},
          description: {type: 'string'},
        },
        required: ['projectId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'edit_event',
      description: 'Đề xuất sửa lịch hẹn (tên, SĐT, giờ, mô tả, hình thức). Cần xác nhận.',
      parameters: {
        ...BASE_PROPS,
        properties: {
          projectId: {type: 'string'},
          eventId: {type: 'string'},
          title: {type: 'string'},
          phoneNumber: {type: 'string'},
          startsAt: {type: 'string', description: 'ISO 8601 thời điểm mới.'},
          description: {type: 'string'},
        },
        required: ['projectId', 'eventId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'cancel_event',
      description: 'Đề xuất hủy lịch hẹn (khách hủy). Cần xác nhận.',
      parameters: {...BASE_PROPS, properties: {projectId: {type: 'string'}, eventId: {type: 'string'}, note: {type: 'string'}}, required: ['projectId', 'eventId']},
    },
  },
  {
    type: 'function',
    function: {
      name: 'restore_event',
      description: 'Đề xuất khôi phục lịch đã hủy. Cần xác nhận.',
      parameters: {...BASE_PROPS, properties: {projectId: {type: 'string'}, eventId: {type: 'string'}}, required: ['projectId', 'eventId']},
    },
  },
  {
    type: 'function',
    function: {
      name: 'delete_event',
      description: 'Đề xuất xóa lịch hẹn (chuyển vào thùng rác). Cần xác nhận.',
      parameters: {...BASE_PROPS, properties: {projectId: {type: 'string'}, eventId: {type: 'string'}, note: {type: 'string', description: 'Lý do/chú thích xóa (không bắt buộc).'}}, required: ['projectId', 'eventId']},
    },
  },
  {
    type: 'function',
    function: {
      name: 'start_recording',
      description: 'Đề xuất bắt đầu thu cho một lịch hẹn. Cần xác nhận.',
      parameters: {
        ...BASE_PROPS,
        properties: {
          projectId: {type: 'string'}, eventId: {type: 'string'},
          recordingBy: {type: 'string', enum: ['Sơn', 'Duy Anh', 'Duy']},
          type: {type: 'string', enum: ['solo', 'duet', 'spoken', 'group']},
          description: {type: 'string'},
        },
        required: ['projectId', 'eventId', 'recordingBy'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'complete_event',
      description: 'Đề xuất hoàn tất thu cho lịch hẹn. Cần xác nhận.',
      parameters: {
        ...BASE_PROPS,
        properties: {
          projectId: {type: 'string'}, eventId: {type: 'string'},
          amount: {type: 'number', description: 'Số tiền (đơn vị k, tức nghìn đồng).'},
          songCount: {type: 'integer'},
          note: {type: 'string'},
          type: {type: 'string', enum: ['solo', 'duet', 'spoken', 'group']},
          description: {type: 'string'},
          recordingBy: {type: 'string', enum: ['Sơn', 'Duy Anh', 'Duy']},
          quickTakeSongCount: {type: 'integer'},
          groupSize: {type: 'integer'},
        },
        required: ['projectId', 'eventId', 'amount', 'songCount', 'type', 'recordingBy'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'edit_completed_amount',
      description: 'Đề xuất sửa số tiền của lịch đã hoàn tất (kèm lý do). Cần xác nhận.',
      parameters: {...BASE_PROPS, properties: {projectId: {type: 'string'}, eventId: {type: 'string'}, amount: {type: 'number'}, reason: {type: 'string'}}, required: ['projectId', 'eventId', 'amount', 'reason']},
    },
  },
  {
    type: 'function',
    function: {
      name: 'edit_completed_song_count',
      description: 'Đề xuất sửa số bài của lịch đã hoàn tất (kèm lý do). Cần xác nhận.',
      parameters: {...BASE_PROPS, properties: {projectId: {type: 'string'}, eventId: {type: 'string'}, songCount: {type: 'integer'}, reason: {type: 'string'}}, required: ['projectId', 'eventId', 'songCount', 'reason']},
    },
  },
  {
    type: 'function',
    function: {
      name: 'edit_completed_recorder',
      description: 'Đề xuất đổi người thu của lịch đã hoàn tất (kèm lý do). Cần xác nhận.',
      parameters: {...BASE_PROPS, properties: {projectId: {type: 'string'}, eventId: {type: 'string'}, recordingBy: {type: 'string', enum: ['Sơn', 'Duy Anh', 'Duy']}, reason: {type: 'string'}}, required: ['projectId', 'eventId', 'recordingBy', 'reason']},
    },
  },
  {
    type: 'function',
    function: {
      name: 'save_payroll',
      description: 'Đề xuất lưu cấu hình lương tháng cho một người thu. Cần xác nhận.',
      parameters: {
        ...BASE_PROPS,
        properties: {
          projectId: {type: 'string'}, monthKey: {type: 'string', description: 'Dạng YYYY-MM.'},
          name: {type: 'string', enum: ['Duy Anh', 'Duy']},
          commissionPercent: {type: 'number', description: '0-100.'},
          baseSalary: {type: 'number', description: 'Chỉ LƯƠNG CƠ BẢN (Lương CB), không phải lương tổng/thực nhận. Đơn vị k, tối đa 1000000.'},
          errors: {type: 'integer', description: 'Số lỗi, mỗi lỗi trừ 50k.'},
          advance: {type: 'number', description: 'Ứng trước, đơn vị k.'},
          absenceDays: {type: 'integer', description: '0-31.'},
        },
        required: ['projectId', 'monthKey', 'name'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'send_notification',
      description: 'Đề xuất gửi thông báo (push) cho mọi thiết bị. Cần xác nhận.',
      parameters: {...BASE_PROPS, properties: {projectId: {type: 'string'}, title: {type: 'string'}, body: {type: 'string'}}, required: ['title', 'body']},
    },
  },
];

const WRITE_TOOLS = new Set([
  'create_event', 'edit_event', 'cancel_event', 'restore_event', 'delete_event', 'start_recording',
  'complete_event', 'edit_completed_amount', 'edit_completed_song_count',
  'edit_completed_recorder', 'save_payroll', 'send_notification',
]);

export function isWriteTool(name: string) {
  return WRITE_TOOLS.has(name);
}

export async function runReadTool(name: string, args: Record<string, unknown>): Promise<string> {
  const tool = readTools[name];
  if (!tool) throw new Error(`Không có công cụ đọc ${name}.`);
  const result = await tool(args);
  return JSON.stringify(result);
}

function scheduleFields(args: Record<string, unknown>): AiField[] {
  const startsAt = toDate(args.startsAt);
  return [
    {key: 'title', label: 'Tên khách hàng', value: asString(args.title), type: 'text'},
    {key: 'phoneNumber', label: 'Số điện thoại', value: asString(args.phoneNumber), type: 'text'},
    {key: 'startsAt', label: 'Giờ hẹn', value: startsAt ? formatViDateTime(startsAt) : '', type: 'datetime'},
    {key: 'description', label: 'Mô tả', value: asString(args.description), type: 'text'},
  ];
}

function payrollFields(args: Record<string, unknown>): AiField[] {
  return [
    {key: 'name', label: 'Người thu', value: asString(args.name), type: 'enum', options: PAID_RECORDERS.map(value => ({value, label: value}))},
    {key: 'monthKey', label: 'Tháng (YYYY-MM)', value: asString(args.monthKey), type: 'text'},
    {key: 'commissionPercent', label: 'Hoa hồng (%)', value: args.commissionPercent == null ? '' : String(args.commissionPercent), type: 'number'},
    {key: 'baseSalary', label: 'Lương CB (k)', value: args.baseSalary == null ? '' : String(args.baseSalary), type: 'number'},
    {key: 'errors', label: 'Số lỗi', value: args.errors == null ? '' : String(args.errors), type: 'number'},
    {key: 'advance', label: 'Ứng trước (k)', value: args.advance == null ? '' : String(args.advance), type: 'number'},
    {key: 'absenceDays', label: 'Buổi nghỉ', value: args.absenceDays == null ? '' : String(args.absenceDays), type: 'number'},
  ];
}

export const MODE_TOOLS: Record<AiMode, string[]> = {
  schedule: ['list_projects', 'find_events', 'list_recorders', 'get_payroll', 'get_month_summary', 'get_payroll_events', 'get_payroll_event', 'create_event', 'edit_event', 'cancel_event', 'restore_event', 'delete_event', 'start_recording', 'complete_event'],
  payroll: ['list_projects', 'find_events', 'get_payroll', 'get_month_summary', 'get_payroll_events', 'get_payroll_event', 'list_recorders', 'save_payroll'],
};

export function toolsForMode(mode: AiMode): ToolDefinition[] {
  const allowed = MODE_TOOLS[mode] ?? MODE_TOOLS.schedule;
  return TOOL_DEFINITIONS.filter(tool => allowed.includes(tool.function.name));
}

let proposalSeq = 0;

function money(value: unknown) {
  return `${asNumber(value)}k`;
}

export function buildProposal(name: string, args: Record<string, unknown>): AiProposal {
  proposalSeq += 1;
  const id = `${Date.now().toString(36)}-${proposalSeq}`;
  const projectId = asString(args.projectId);
  const eventId = asString(args.eventId) || undefined;
  const type = asString(args.type);
  const base = {id, kind: name, projectId, eventId, params: {...args}};
  switch (name) {
    case 'create_event': {
      const startsAt = toDate(args.startsAt);
      return {...base, fields: scheduleFields(args), summary: `Tạo lịch hẹn "${asString(args.title)}" lúc ${startsAt ? formatViDate(startsAt) : '?'}${type ? ` (${EVENT_LABELS[type] ?? type})` : ''}.`};
    }
    case 'edit_event': {
      const startsAt = toDate(args.startsAt);
      const parts = [args.title ? `tên: ${asString(args.title)}` : ''];
      if (startsAt) parts.push(`giờ: ${formatViDate(startsAt)}`);
      return {...base, fields: scheduleFields(args), summary: `Sửa lịch ${eventId ?? ''}: ${parts.filter(Boolean).join(', ') || 'cập nhật thông tin'}.`};
    }
    case 'cancel_event':
      return {...base, summary: `Hủy lịch ${eventId ?? ''}${asString(args.note) ? ` (lý do: ${asString(args.note)})` : ''}.`};
    case 'restore_event':
      return {...base, summary: `Khôi phục lịch ${eventId ?? ''} về trạng thái đã lên lịch.`};
    case 'delete_event':
      return {...base, summary: `Xóa lịch ${eventId ?? ''}${asString(args.note) ? ` (lý do: ${asString(args.note)})` : ''} — chuyển vào thùng rác.`};
    case 'start_recording':
      return {...base, summary: `Bắt đầu thu lịch ${eventId ?? ''} với người thu ${asString(args.recordingBy)}.`};
    case 'complete_event':
      return {...base, summary: `Hoàn tất thu lịch ${eventId ?? ''}: ${money(args.amount)}, ${asNumber(args.songCount)} bài, người thu ${asString(args.recordingBy)}.`};
    case 'edit_completed_amount':
      return {...base, summary: `Sửa số tiền lịch ${eventId ?? ''} thành ${money(args.amount)}. Lý do: ${asString(args.reason)}.`};
    case 'edit_completed_song_count':
      return {...base, summary: `Sửa số bài lịch ${eventId ?? ''} thành ${asNumber(args.songCount)}. Lý do: ${asString(args.reason)}.`};
    case 'edit_completed_recorder':
      return {...base, summary: `Đổi người thu lịch ${eventId ?? ''} thành ${asString(args.recordingBy)}. Lý do: ${asString(args.reason)}.`};
    case 'save_payroll':
      return {...base, fields: payrollFields(args), summary: `Lưu cấu hình lương tháng ${asString(args.monthKey)} cho ${asString(args.name)}.`};
    case 'send_notification':
      return {...base, summary: `Gửi thông báo "${asString(args.title)}": ${asString(args.body)}.`};
    default:
      return {...base, summary: `Thao tác ${name}.`};
  }
}
