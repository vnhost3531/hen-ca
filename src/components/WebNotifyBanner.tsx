import React, {useEffect, useState} from 'react';
import {Pressable, Text, View} from 'react-native';
import {useAuth} from '@/context/AuthContext';
import {useTheme} from '@/context/ThemeContext';
import {
  isIosBrowser,
  isIosHomeScreen,
  registerWebPushToken,
  requestWebNotificationPermission,
  webPushConfigured,
  webPushState,
} from '@/lib/webNotifications';

// iOS Safari never shows the install prompt programmatically, so the banner
// explains the Share > Add to Home Screen step users must take before push works.
export function WebNotifyBanner() {
  const {colors}=useTheme();
  const {user}=useAuth();
  const [state,setState]=useState<'hidden'|'install'|'enable'|'blocked'|'no-vapid'>('hidden');
  const [busy,setBusy]=useState(false);

  useEffect(() => {
    const uid=user?.uid;
    if(!uid)return;
    let active=true;
    const key=`hen-ca:web-push-banner:${uid}`;
    Promise.all([webPushState(),isIosHomeScreen()]).then(([push,installed])=>{
      if(!active)return;
      if(push==='unsupported')return setState('hidden');
      if(push==='needs-vapid')return setState(localStorage.getItem(key)==='dismissed-vapid'?'hidden':'no-vapid');
      if(push==='denied')return setState(localStorage.getItem(key)==='dismissed-blocked'?'hidden':'blocked');
      if(push==='granted'){void registerWebPushToken(uid).catch(()=>{});return setState(localStorage.getItem(key)==='dismissed-enabled'?'hidden':'hidden');}
      if(isIosBrowser()&&!installed)return setState('install');
      setState('enable');
    }).catch(()=>{});
    return()=>{active=false;};
  },[user?.uid]);

  function dismiss(uid:string|undefined){
    if(uid)localStorage.setItem(`hen-ca:web-push-banner:${uid}`,state==='install'?'dismissed-install':state==='blocked'?'dismissed-blocked':state==='no-vapid'?'dismissed-vapid':'dismissed-enabled');
    setState('hidden');
  }

  async function enable(){
    if(busy||!user?.uid)return;
    setBusy(true);
    try{
      const granted=await requestWebNotificationPermission();
      if(!granted)return setState('blocked');
      await registerWebPushToken(user.uid);
      setState('hidden');
    }catch(error){
      console.info('Chưa bật được thông báo trên web.',error);
    }finally{
      setBusy(false);
    }
  }

  if(state==='hidden')return null;

  const message=state==='install'?'Để nhận thông báo trên iPhone: bấm Chia sẻ, chọn “Thêm vào màn hình chính”, rồi mở Hẹn Ca từ biểu tượng đó.'
    :state==='blocked'?'Thông báo đang bị chặn. Mở Cài đặt trình duyệt để cho phép thông báo cho trang này.'
    :state==='no-vapid'?'Chưa cấu hình khoá web push cho bản web này.'
    :'Bật thông báo để nhận lịch hẹn, tin nhắn và nhắc trước giờ hẹn.';

  return <View style={{backgroundColor:colors.secondary,borderWidth:1,borderColor:colors.border,borderRadius:12,padding:10,marginBottom:8,gap:8}}>
    <Text style={{color:colors.ink,fontSize:13}}>{message}</Text>
    <View style={{flexDirection:'row',gap:8,alignItems:'center'}}>
      {state==='enable'&&<Pressable accessibilityRole="button" disabled={busy} onPress={()=>void enable()} style={{paddingHorizontal:14,paddingVertical:8,borderRadius:8,backgroundColor:colors.brand,opacity:busy?0.5:1}}><Text style={{color:'#FFFFFF',fontWeight:'700'}}>{busy?'Đang bật…':'Bật thông báo'}</Text></Pressable>}
      <Pressable accessibilityRole="button" onPress={()=>dismiss(user?.uid)} style={{paddingHorizontal:12,paddingVertical:8,borderRadius:8,backgroundColor:colors.card}}><Text style={{color:colors.brand,fontWeight:'700'}}>Để sau</Text></Pressable>
    </View>
  </View>;
}