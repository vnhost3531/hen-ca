import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {appPushTokens, sendAppPush} from '../src/lib/appPush';

const mocks=vi.hoisted(() => ({db:{}, collectionGroup:vi.fn(), getDocs:vi.fn(), fetch:vi.fn()}));
vi.mock('../src/lib/firebase', () => ({db:mocks.db}));
vi.mock('firebase/firestore', () => ({collectionGroup:mocks.collectionGroup, getDocs:mocks.getDocs}));

const tokenA='ExpoPushToken[aaaaaaaaaaaaaaaaaaaaaa]';
const tokenB='ExponentPushToken[bbbbbbbbbbbbbbbbbbbbbb]';
const device=(uid: string, token: unknown) => ({ref:{parent:{parent:{id:uid}}}, get:() => token});
const message=(index: number) => ({
  to:`ExpoPushToken[device-${index}]`, title:'Lịch hẹn', body:'Thông báo', sound:'test.mp3',
  channelId:'hen-ca-alarm-v1', data:{projectId:'shared-project',eventId:`event-${index}`},
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.collectionGroup.mockReturnValue('all-device-query');
  mocks.getDocs.mockResolvedValue({docs:[]});
  mocks.fetch.mockImplementation(async (_url, options) => ({
    ok:true, json:async () => ({data:(JSON.parse(options.body) as unknown[]).map(() => ({status:'ok'}))}),
  }));
  vi.stubGlobal('fetch', mocks.fetch);
});
afterEach(() => vi.unstubAllGlobals());

describe('shared app push recipients', () => {
  it('queries all devices across user IDs without reading project memberships', async () => {
    mocks.getDocs.mockResolvedValue({docs:[device('legacy-user',tokenA),device('new-anonymous-user',tokenB)]});
    expect(await appPushTokens()).toEqual([tokenA,tokenB]);
    expect(mocks.collectionGroup).toHaveBeenCalledExactlyOnceWith(mocks.db,'pushTokens');
    expect(mocks.getDocs).toHaveBeenCalledExactlyOnceWith('all-device-query');
  });
  it('excludes every device belonging to the creator, but includes other app users', async () => {
    mocks.getDocs.mockResolvedValue({docs:[device('creator',tokenA),device('creator',tokenB),device('other','ExpoPushToken[cccccccccccccccccccccc]')]});
    expect(await appPushTokens('creator')).toEqual(['ExpoPushToken[cccccccccccccccccccccc]']);
  });
  it('deduplicates tokens and excludes empty, malformed and non-string values', async () => {
    const values=[tokenA,tokenB,tokenA,'invalid','ExpoPushToken[]','ExpoPushToken[missing-end',' ExpoPushToken[spaces]',null,undefined,123];
    mocks.getDocs.mockResolvedValue({docs:values.map(value => device('person',value))});
    expect(await appPushTokens()).toEqual([tokenA,tokenB]);
  });
  it('returns an empty list when no devices have registered', async () => {
    expect(await appPushTokens()).toEqual([]);
  });
  it('propagates a token-query failure rather than claiming delivery succeeded', async () => {
    const error=new Error('permission denied');
    mocks.getDocs.mockRejectedValue(error);
    await expect(appPushTokens()).rejects.toBe(error);
  });
});

describe('Expo push request batching', () => {
  it.each([0,1,100,101,205])('sends %i messages in batches of no more than 100', async count => {
    const messages=Array.from({length:count},(_,index) => message(index));
    await sendAppPush(messages);
    expect(mocks.fetch).toHaveBeenCalledTimes(Math.ceil(count/100));
    const batches=mocks.fetch.mock.calls.map(([,options]) => JSON.parse(options.body) as typeof messages);
    expect(batches.flat()).toEqual(messages);
    expect(batches.every(batch => batch.length > 0 && batch.length <= 100)).toBe(true);
    for(const [url,options] of mocks.fetch.mock.calls) {
      expect(url).toBe('https://exp.host/--/api/v2/push/send');
      expect(options).toMatchObject({method:'POST',headers:{Accept:'application/json','Content-Type':'application/json'}});
    }
  });
  it('reports HTTP rejection and does not attempt later batches', async () => {
    mocks.fetch.mockResolvedValueOnce({ok:false,status:429});
    await expect(sendAppPush(Array.from({length:101},(_,index) => message(index)))).rejects.toThrow('Expo Push lỗi: 429');
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });
  it.each([
    {errors:[{code:'PUSH_TOO_MANY_NOTIFICATIONS',message:'Rejected'}]},
    {data:[{status:'error',details:{error:'DeviceNotRegistered'}}]},
  ])('reports Expo API/ticket errors even for HTTP 200: %j', async result => {
    mocks.fetch.mockResolvedValueOnce({ok:true,json:async () => result});
    await expect(sendAppPush([message(0)])).rejects.toThrow('Một số thiết bị chưa nhận được thông báo từ Expo.');
  });
  it.each([
    null, {}, {data:null}, {data:{status:'ok'}}, {data:[]},
    {data:[{status:'ok'},{status:'ok'}]}, {data:[null]}, {data:['ok']},
    {data:[{}]}, {data:[{status:'unknown'}]},
  ])('rejects a missing, malformed or incorrectly sized ticket response: %j', async result => {
    mocks.fetch.mockResolvedValueOnce({ok:true,json:async () => result});
    await expect(sendAppPush([message(0)])).rejects.toThrow('Một số thiết bị chưa nhận được thông báo từ Expo.');
  });
  it('rejects a mixed success/error batch even when the ticket count is correct', async () => {
    mocks.fetch.mockResolvedValueOnce({ok:true,json:async () => ({data:[{status:'ok'},{status:'error'}]})});
    await expect(sendAppPush([message(0),message(1)])).rejects.toThrow('Một số thiết bị chưa nhận được thông báo từ Expo.');
  });
  it('propagates a transport failure without sending extra batches', async () => {
    const error=new Error('offline');
    mocks.fetch.mockRejectedValueOnce(error);
    await expect(sendAppPush([message(0)])).rejects.toBe(error);
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });
  it('reports a later batch failure after earlier batches were accepted', async () => {
    mocks.fetch.mockResolvedValueOnce({ok:true,json:async () => ({data:Array.from({length:100},() => ({status:'ok'}))})});
    mocks.fetch.mockResolvedValueOnce({ok:false,status:503});
    await expect(sendAppPush(Array.from({length:205},(_,index) => message(index)))).rejects.toThrow('Expo Push lỗi: 503');
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
  });
});
