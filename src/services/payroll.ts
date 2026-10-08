import {doc, onSnapshot, runTransaction, serverTimestamp, setDoc} from 'firebase/firestore';
import {db} from '@/lib/firebase';

export const RECORDERS = ['Duy Anh', 'Duy', 'Sơn'] as const;
// Sơn chỉ hiện tổng thu, không tính lương.
export const PAID_RECORDERS = ['Duy Anh', 'Duy'] as const;
// Mỗi lỗi trừ 50k.
export const ERROR_PENALTY = 50;

export type RecorderPayroll = {commissionPercent: number; baseSalary: number; errors: number; advance?: number; absenceDays?: number};
export type PayrollSettings = {recorders: Record<string, RecorderPayroll>};

export const EMPTY_PAYROLL: PayrollSettings = {recorders: {}};

export const EMPTY_RECORDER_PAYROLL: RecorderPayroll = {commissionPercent: 0, baseSalary: 0, errors: 0, advance: 0, absenceDays: 0};

function normalizeEntry(value: unknown): RecorderPayroll {
  const entry = (value ?? {}) as Record<string, unknown>;
  const percent = entry.commissionPercent;
  const baseSalary = entry.baseSalary;
  const errors = entry.errors;
  const advance = entry.advance;
  const absenceDays = entry.absenceDays;
  return {
    commissionPercent: typeof percent === 'number' && Number.isFinite(percent) && percent >= 0 && percent <= 100 ? percent : 0,
    baseSalary: typeof baseSalary === 'number' && Number.isFinite(baseSalary) && baseSalary >= 0 ? baseSalary : 0,
    errors: typeof errors === 'number' && Number.isInteger(errors) && errors >= 0 ? errors : 0,
    advance: typeof advance === 'number' && Number.isFinite(advance) && advance >= 0 ? advance : 0,
    absenceDays: typeof absenceDays === 'number' && Number.isInteger(absenceDays) && absenceDays >= 0 && absenceDays <= 31 ? absenceDays : 0,
  };
}

function normalizePayroll(data: Record<string, unknown>): PayrollSettings {
  const recorders = data.recorders;
  const parsed: Record<string, RecorderPayroll> = {};
  if (recorders && typeof recorders === 'object') {
    for (const [name, value] of Object.entries(recorders as Record<string, unknown>)) parsed[name] = normalizeEntry(value);
  }
  return {recorders: parsed};
}

export function subscribePayrollSettings(projectId: string, monthKey: string, cb: (value: PayrollSettings) => void, onError?: (error: Error) => void) {
  return onSnapshot(doc(db, 'projects', projectId, 'payroll', monthKey), snapshot => cb(normalizePayroll(snapshot.data() ?? {})), onError);
}

export function savePayrollSettings(projectId: string, monthKey: string, patch: Partial<PayrollSettings>) {
  return setDoc(doc(db, 'projects', projectId, 'payroll', monthKey), {...patch, updatedAt: serverTimestamp()}, {merge: true});
}

export function adjustPayrollAbsenceDays(projectId: string, monthKey: string, name: string, delta: -1 | 1) {
  const reference = doc(db, 'projects', projectId, 'payroll', monthKey);
  return runTransaction(db, async transaction => {
    const snapshot = await transaction.get(reference);
    const recorders = (snapshot.data()?.recorders ?? {}) as Record<string, unknown>;
    const entry = normalizeEntry(recorders[name]);
    const absenceDays = Math.min(31, Math.max(0, (entry.absenceDays ?? 0) + delta));
    transaction.set(reference, {
      recorders: {[name]: {...entry, absenceDays}},
      updatedAt: serverTimestamp(),
    }, {merge: true});
    return absenceDays;
  });
}
