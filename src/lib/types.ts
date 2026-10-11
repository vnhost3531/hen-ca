import type { Timestamp } from 'firebase/firestore';
export type EventType = 'solo' | 'duet' | 'spoken' | 'group';
export type EventStatus = 'scheduled' | 'cancelled' | 'recording' | 'not-arrived' | 'completed';
export interface CompletionEdit {previousAmount:number; updatedAmount:number; reason:string; editedAt:Timestamp}
export interface CompletionSongEdit {previousSongCount:number; updatedSongCount:number; reason:string; editedAt:Timestamp}
export interface CompletionQuickTakeSongEdit {previousSongCount:number|null; updatedSongCount:number; reason:string; editedAt:Timestamp}
export interface RecorderEdit {previousRecorder:string; updatedRecorder:string; reason:string; editedAt:Timestamp}
export interface ScheduleEdit {editedAt:Timestamp}
export const EVENT_LABELS: Record<EventType,string> = { solo:'Đơn ca', duet:'Song ca', spoken:'Thu đọc', group:'Tốp ca' };
export interface Project { id:string; name:string; ownerId:string; ownerName?:string; createdAt?:Timestamp }
export interface ProjectEvent { id:string; title:string; phoneNumber?:string; startsAt:Timestamp; allDay?:boolean; endsAt?:Timestamp; description:string; type:EventType; createdBy:string; createdAt?:Timestamp; reminderSentAt?:Timestamp|null; status?:EventStatus; recordingStartedAt?:Timestamp; recordingBy?:string; completedAmount?:number; completedSongCount?:number;groupSize?:number|null; quickTakeSongCount?:number|null; quickTakeDoneSongCount?:number|null; completionNotes?:string; completedAt?:Timestamp; completionEditHistory?:CompletionEdit[]; completionSongEditHistory?:CompletionSongEdit[]; quickTakeSongEditHistory?:CompletionQuickTakeSongEdit[]; recorderEditHistory?:RecorderEdit[]; scheduleEditHistory?:ScheduleEdit[]; cancellationNotes?:string; cancelledAt?:Timestamp }
export interface ChatMessage { id:string; body:string; authorId:string; authorName:string; createdAt?:Timestamp }
