import {doc, getDoc} from 'firebase/firestore';
import {db} from '@/lib/firebase';
import {vietnamPickerDateToInstant} from '@/lib/vietnamTime';
import type {AiField, AiProposal} from '@/services/ai';
import {
  completeEvent, createEvent, editCompletedEvent, editCompletedRecorder,
  editCompletedSongCount, editScheduledEvent, deleteEvent, restoreCancelledEvent,
  setEventStatus, startRecording,
} from '@/services/events';
import {savePayrollSettings} from '@/services/payroll';
import {appPushTokens, sendAppPush} from '@/lib/appPush';
import type {EventType} from '@/lib/types';

const EVENT_TYPES: EventType[] = ['solo', 'duet', 'spoken', 'group'];

function num(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value.replace(',', '.'));
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function int(value: unknown, fallback = 0): number {
  const parsed = Math.trunc(num(value, fallback));
  return Number.isFinite(parsed) ? parsed : fallback;
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function eventType(value: unknown): EventType {
  return EVENT_TYPES.includes(value as EventType) ? value as EventType : 'solo';
}

async function loadEvent(projectId: string, eventId: string) {
  const snapshot = await getDoc(doc(db, 'projects', projectId, 'events', eventId));
  if (!snapshot.exists()) throw new Error('Không tìm thấy lịch hẹn.');
  return snapshot.data();
}

export async function isProjectOwner(uid: string, projectId: string): Promise<boolean> {
  if (!projectId || projectId === '_common') return true;
  const snapshot = await getDoc(doc(db, 'projects', projectId));
  return snapshot.exists() && snapshot.get('ownerId') === uid;
}

// Runs a confirmed proposal through the same services the UI uses, so all
// validation, Firestore rules and side-effects (push, reminders) still apply.
// Merge the confirmation-form values back into the proposal params, converting
// by field type. Datetime is edited as "dd/mm/yyyy HH:mm" in Vietnam time.
export function proposalParamsFromFields(proposal: AiProposal, values: Record<string, string>): Record<string, unknown> {
  const params: Record<string, unknown> = {...proposal.params};
  for (const field of proposal.fields ?? []) {
    const raw = values[field.key] ?? field.value;
    params[field.key] = coerceField(field, raw);
  }
  return params;
}

function coerceField(field: AiField, raw: string): unknown {
  const text = raw.trim();
  if (field.type === 'number') return text === '' ? undefined : num(text);
  if (field.type === 'datetime') return parseVietnamDateTime(text);
  return text;
}

function parseVietnamDateTime(text: string): string {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})$/.exec(text);
  if (match) {
    const local = new Date(Number(match[3]), Number(match[2]) - 1, Number(match[1]), Number(match[4]), Number(match[5]));
    return vietnamPickerDateToInstant(local).toISOString();
  }
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? text : parsed.toISOString();
}

export async function executeAiProposal(proposal: AiProposal, uid: string): Promise<string> {
  const {kind, projectId, eventId} = proposal;
  const params = proposal.params ?? {};
  switch (kind) {
    case 'create_event': {
      await createEvent(projectId, uid, {
        title: str(params.title),
        phoneNumber: str(params.phoneNumber) || undefined,
        startsAt: new Date(str(params.startsAt)),
        description: str(params.description),
        type: eventType(params.type),
      });
      return 'Đã tạo lịch hẹn.';
    }
    case 'edit_event': {
      if (!eventId) throw new Error('Thiếu lịch hẹn để sửa.');
      const current = await loadEvent(projectId, eventId);
      const nextStartsAt = params.startsAt ? new Date(str(params.startsAt)) : (current.startsAt?.toDate?.() ?? new Date());
      await editScheduledEvent(projectId, eventId, {
        title: params.title !== undefined ? str(params.title) : str(current.title),
        phoneNumber: params.phoneNumber !== undefined ? str(params.phoneNumber) : str(current.phoneNumber),
        startsAt: nextStartsAt,
        startsAtChanged: params.startsAt !== undefined,
        description: params.description !== undefined ? str(params.description) : str(current.description),
        type: params.type !== undefined ? eventType(params.type) : eventType(current.type),
      });
      return 'Đã sửa lịch hẹn.';
    }
    case 'cancel_event': {
      if (!eventId) throw new Error('Thiếu lịch hẹn để hủy.');
      await setEventStatus(projectId, eventId, 'cancelled', str(params.note));
      return 'Đã hủy lịch hẹn.';
    }
    case 'restore_event': {
      if (!eventId) throw new Error('Thiếu lịch hẹn để khôi phục.');
      await restoreCancelledEvent(projectId, eventId);
      return 'Đã khôi phục lịch hẹn.';
    }
    case 'delete_event': {
      if (!eventId) throw new Error('Thiếu lịch hẹn để xóa.');
      await deleteEvent(projectId, eventId, str(params.note));
      return 'Đã xóa lịch hẹn (chuyển vào thùng rác).';
    }
    case 'start_recording': {
      if (!eventId) throw new Error('Thiếu lịch hẹn để bắt đầu thu.');
      const current = await loadEvent(projectId, eventId);
      await startRecording(projectId, eventId, str(params.recordingBy), {
        type: params.type !== undefined ? eventType(params.type) : eventType(current.type),
        description: params.description !== undefined ? str(params.description) : str(current.description),
      });
      return 'Đã bắt đầu thu.';
    }
    case 'complete_event': {
      if (!eventId) throw new Error('Thiếu lịch hẹn để hoàn tất.');
      const type = eventType(params.type);
      await completeEvent(projectId, eventId, num(params.amount), str(params.note), int(params.songCount, 1), {
        type,
        description: str(params.description),
        recordingBy: str(params.recordingBy),
        quickTakeSongCount: params.quickTakeSongCount == null ? null : int(params.quickTakeSongCount),
        groupSize: type === 'group' ? int(params.groupSize, 3) : null,
      });
      return 'Đã hoàn tất thu.';
    }
    case 'edit_completed_amount': {
      if (!eventId) throw new Error('Thiếu lịch hẹn.');
      await editCompletedEvent(projectId, eventId, num(params.amount), str(params.reason));
      return 'Đã sửa số tiền.';
    }
    case 'edit_completed_song_count': {
      if (!eventId) throw new Error('Thiếu lịch hẹn.');
      await editCompletedSongCount(projectId, eventId, int(params.songCount, 1), str(params.reason));
      return 'Đã sửa số bài.';
    }
    case 'edit_completed_recorder': {
      if (!eventId) throw new Error('Thiếu lịch hẹn.');
      await editCompletedRecorder(projectId, eventId, str(params.recordingBy), str(params.reason));
      return 'Đã đổi người thu.';
    }
    case 'save_payroll': {
      const monthKey = str(params.monthKey);
      const name = str(params.name);
      if (!monthKey || !name) throw new Error('Thiếu tháng hoặc người thu.');
      const snapshot = await getDoc(doc(db, 'projects', projectId, 'payroll', monthKey));
      const existing = (snapshot.data()?.recorders?.[name] ?? {}) as Record<string, unknown>;
      const entry = {
        commissionPercent: params.commissionPercent !== undefined ? num(params.commissionPercent) : num(existing.commissionPercent),
        baseSalary: params.baseSalary !== undefined ? num(params.baseSalary) : num(existing.baseSalary),
        errors: params.errors !== undefined ? int(params.errors) : int(existing.errors),
        advance: params.advance !== undefined ? num(params.advance) : num(existing.advance),
        absenceDays: params.absenceDays !== undefined ? int(params.absenceDays) : int(existing.absenceDays),
      };
      await savePayrollSettings(projectId, monthKey, {recorders: {[name]: entry}});
      return `Đã lưu cấu hình lương tháng ${monthKey} cho ${name}.`;
    }
    case 'send_notification': {
      const tokens = await appPushTokens();
      if (tokens.length) {
        await sendAppPush(tokens.map(to => ({
          to,
          title: str(params.title),
          body: str(params.body),
          sound: 'custom_sound.wav',
          channelId: 'hen-ca-alarm-v4',
          data: {kind: 'ai-notification', projectId: projectId || '_common'},
        })));
      }
      return 'Đã gửi thông báo.';
    }
    default:
      throw new Error(`Thao tác ${kind} chưa được hỗ trợ.`);
  }
}

// Best-effort audit trail. Never blocks the action if the collection/rules are
// not available yet.
export async function logAiAction(uid: string, proposal: AiProposal, result: string, failed: boolean) {
  try {
    const {addDoc, collection, serverTimestamp} = await import('firebase/firestore');
    const projectId = proposal.projectId || '_common';
    await addDoc(collection(db, 'projects', projectId, 'aiActionLogs'), {
      uid, kind: proposal.kind, summary: proposal.summary, failed, result, at: serverTimestamp(),
    });
  } catch {
    // ignore
  }
}
