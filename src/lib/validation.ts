import { EventType } from './types';
export type EventInput={title:string;phoneNumber?:string;startsAt:Date;description:string;type?:EventType};
export function validateEvent(v:EventInput):string[] { const e:string[]=[]; if(!v.title.trim())e.push('Tên khách hàng là bắt buộc'); if(v.phoneNumber?.trim()&&!/^[+0-9][0-9 .()\-]{5,19}$/.test(v.phoneNumber.trim()))e.push('Số điện thoại không hợp lệ'); if(!(v.startsAt instanceof Date)||Number.isNaN(v.startsAt.getTime()))e.push('Ngày giờ không hợp lệ'); if(v.description.trim().length>100)e.push('Mô tả tối đa 100 ký tự'); if(v.type!==undefined&&!['solo','duet','spoken','group'].includes(v.type))e.push('Loại lịch hẹn không hợp lệ'); return e; }
export function validateRecordingForm(type:EventType,description:string):string[] { const e:string[]=[]; if(!['solo','duet','spoken','group'].includes(type))e.push('Hình thức không hợp lệ'); if(description.trim().length>100)e.push('Chú thích tốp ca tối đa 100 ký tự'); return e; }
export const normalizeEvent=(v:EventInput)=>({...v,title:v.title.trim(),description:v.description.trim()});
export function validateMessage(body:string){return body.trim().length>0&&body.trim().length<=1000}
