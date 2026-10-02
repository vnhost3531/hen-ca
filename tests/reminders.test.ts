import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

const mocks=vi.hoisted(()=>({
  storage:new Map<string,string>(),
  getItem:vi.fn(),
  setItem:vi.fn(),
  cancelAllEventRemindersLocally:vi.fn(),
  ensure:vi.fn(),
  httpsCallable:vi.fn(),
  getFunctions:vi.fn(),
}));

vi.mock('@react-native-async-storage/async-storage',()=>({default:{getItem:mocks.getItem,setItem:mocks.setItem}}));
vi.mock('react-native',()=>({Platform:{OS:'android'}}));
vi.mock('firebase/functions',()=>({httpsCallable:mocks.httpsCallable,getFunctions:mocks.getFunctions}));
vi.mock('@/lib/firebase',()=>({firebaseApp:{}}));
vi.mock('@/lib/notifications',()=>({cancelAllEventRemindersLocally:mocks.cancelAllEventRemindersLocally}));

async function flushAsyncWork(){await new Promise(resolve=>setTimeout(resolve,0));}

beforeEach(()=>{
  vi.resetModules();
  mocks.storage.clear();
  mocks.getItem.mockImplementation(async(key:string)=>mocks.storage.get(key)??null);
  mocks.setItem.mockImplementation(async(key:string,value:string)=>{mocks.storage.set(key,value);});
  mocks.cancelAllEventRemindersLocally.mockResolvedValue(undefined);
  mocks.ensure.mockResolvedValue(undefined);
  mocks.httpsCallable.mockReturnValue(mocks.ensure);
  mocks.getFunctions.mockReturnValue({});
});
afterEach(()=>vi.clearAllMocks());

describe('app-level reminder migration',()=>{
  it('clears old local alarms once and no longer subscribes to projects or events',async()=>{
    const {subscribeAppReminders}=await import('../src/services/reminders');
    const stopFirst=subscribeAppReminders();
    const stopSecond=subscribeAppReminders();
    await flushAsyncWork();
    expect(mocks.cancelAllEventRemindersLocally).toHaveBeenCalledTimes(1);
    expect(mocks.setItem).toHaveBeenCalledExactlyOnceWith('hen-ca:legacy-event-reminders-cleared:v1','1');
    stopFirst();
    stopSecond();
  });

  it('does not clear alarms again after the device migration flag is saved',async()=>{
    mocks.storage.set('hen-ca:legacy-event-reminders-cleared:v1','1');
    const {subscribeAppReminders}=await import('../src/services/reminders');
    subscribeAppReminders();
    await flushAsyncWork();
    expect(mocks.cancelAllEventRemindersLocally).not.toHaveBeenCalled();
    expect(mocks.setItem).not.toHaveBeenCalled();
  });

  it('retries cleanup when cancelling old alarms fails',async()=>{
    mocks.cancelAllEventRemindersLocally.mockRejectedValueOnce(new Error('offline'));
    const {subscribeAppReminders}=await import('../src/services/reminders');
    subscribeAppReminders();
    await flushAsyncWork();
    subscribeAppReminders();
    await flushAsyncWork();
    expect(mocks.cancelAllEventRemindersLocally).toHaveBeenCalledTimes(2);
    expect(mocks.storage.get('hen-ca:legacy-event-reminders-cleared:v1')).toBe('1');
  });
});
