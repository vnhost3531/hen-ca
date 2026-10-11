import {EventType} from './types';
import {startOfVietnamDay} from './vietnamTime';

export type EventInput = {title: string; phoneNumber?: string; startsAt: Date; allDay?: boolean; endsAt?: Date; description: string; type?: EventType};

export function validateEvent(value: EventInput): string[] {
  const errors: string[] = [];
  const phoneNumber = value.phoneNumber?.replace(/\s+/g, '') ?? '';
  const validStart = value.startsAt instanceof Date && Number.isFinite(value.startsAt.getTime());
  if (!value.title.trim()) errors.push('Tên khách hàng là bắt buộc');
  if (phoneNumber && !/^[+0-9][0-9 .()\-]{5,19}$/.test(phoneNumber)) errors.push('Số điện thoại không hợp lệ');
  if (!validStart) errors.push('Ngày giờ không hợp lệ');
  if (value.description.trim().length > 100) errors.push('Mô tả tối đa 100 ký tự');
  if (value.type !== undefined && !['solo', 'duet', 'spoken', 'group'].includes(value.type)) errors.push('Loại lịch hẹn không hợp lệ');
  if (value.allDay) {
    const validEnd = value.endsAt instanceof Date && Number.isFinite(value.endsAt.getTime());
    if (!validStart || !validEnd) {
      errors.push('Chọn ngày bắt đầu và ngày kết thúc hợp lệ');
    } else {
      const start = value.startsAt.getTime(), end = value.endsAt!.getTime();
      if (end - start < 2 * 86400000 || end - start > 63 * 86400000
        || startOfVietnamDay(value.startsAt).getTime() !== start || startOfVietnamDay(value.endsAt!).getTime() !== end) {
        errors.push('Chọn khoảng ngày liên tục từ 2 ngày trở lên, tối đa hai tháng');
      }
    }
  } else if (value.endsAt) errors.push('Ngày kết thúc chỉ dành cho lịch nhiều ngày');
  return errors;
}

export function validateRecordingForm(type: EventType, description: string): string[] {
  const errors: string[] = [];
  if (!['solo', 'duet', 'spoken', 'group'].includes(type)) errors.push('Hình thức không hợp lệ');
  if (description.trim().length > 100) errors.push('Chú thích tốp ca tối đa 100 ký tự');
  return errors;
}

export const normalizeEvent = (value: EventInput) => ({...value, title: value.title.trim(), phoneNumber: value.phoneNumber?.replace(/\s+/g, '') ?? '', description: value.description.trim()});
export function validateMessage(body: string) {return body.trim().length > 0 && body.trim().length <= 1000;}
