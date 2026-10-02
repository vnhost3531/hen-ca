import { Timestamp } from 'firebase-admin/firestore';
export function reminderWindow(now:number) { return {start:Timestamp.fromMillis(now+19*60000),end:Timestamp.fromMillis(now+21*60000)}; }
