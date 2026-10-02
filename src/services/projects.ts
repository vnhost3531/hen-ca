import {addDoc, collection, deleteDoc, doc, onSnapshot, serverTimestamp} from 'firebase/firestore';
import {db} from '@/lib/firebase';
import {Project} from '@/lib/types';

export async function createProject(uid: string, ownerName: string, name: string) {
  const trimmed = name.trim();
  const creator = ownerName.trim();
  if (!trimmed || trimmed.length > 100) throw new Error('Tên dự án cần từ 1 đến 100 ký tự.');
  if (!creator || creator.length > 50) throw new Error('Không tìm thấy tên người tạo dự án.');
  const ref = await addDoc(collection(db, 'projects'), {name: trimmed, ownerId: uid, ownerName: creator, createdAt: serverTimestamp()});
  return ref.id;
}

export async function deleteProject(projectId: string) {
  await deleteDoc(doc(db, 'projects', projectId));
}

export function subscribeProjects(cb: (value: Project[]) => void, onError?: (error: Error) => void) {
  return onSnapshot(collection(db, 'projects'), snapshot => {
    cb(snapshot.docs.map(d => ({id: d.id, ...d.data()} as Project)).sort((a, b) => {
      const newest = b.createdAt?.toMillis() ?? Number.MAX_SAFE_INTEGER;
      const oldest = a.createdAt?.toMillis() ?? Number.MAX_SAFE_INTEGER;
      return newest - oldest;
    }));
  }, onError);
}
