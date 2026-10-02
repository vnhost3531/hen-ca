import { useRef, useState } from 'react';
import { Alert, Platform, Pressable, StyleProp, Text, useWindowDimensions, View, ViewStyle } from 'react-native';
import {SafeAreaModal as Modal} from '@/components/SafeAreaModal';
import { deleteAllEvents, deleteEvent } from '@/services/events';
import { cancelEventReminderLocally, reconcileDeletedReminders } from '@/lib/notifications';
import { Button, DesktopCompactProvider, Field, useAppStyles } from './ui';
import {useTheme} from '@/context/ThemeContext';
import {ConfirmDialog} from './ConfirmDialog';
import {KeyboardModalContent} from './KeyboardModalContent';
import {showAlert} from '@/lib/alerts';

export function DeleteEventButton({projectId, eventId, title, onDeleted, date, inline=false, compact=false, style}: {
  projectId: string; eventId?: string; title?: string; onDeleted?: () => void; date?:Date; inline?:boolean; compact?:boolean; style?: StyleProp<ViewStyle>;
}) {
  const s=useAppStyles();
  const {colors}=useTheme();
  const {width}=useWindowDimensions();
  const desktopWeb=Platform.OS==='web'&&width>=1024;
  const [busy, setBusy] = useState(false);
  const [confirming,setConfirming]=useState(false);
  const [pin,setPin]=useState('');
  const pending = useRef(false);
  const label = eventId ? 'Xóa lịch hẹn' : 'Xóa tất cả lịch hẹn';
  const eventIcon = Boolean(eventId);
  async function removeEvent() {
    if (pending.current) return;
    pending.current = true; setBusy(true);
    try {
      await deleteEvent(projectId, eventId!);
      setConfirming(false);
      // Notification cleanup must not make a successful server deletion look failed.
      if (eventId) void cancelEventReminderLocally(projectId, eventId).catch(error=>console.info('Bỏ qua lỗi đồng bộ nhắc cục bộ sau khi xóa.', error));
      else void reconcileDeletedReminders().catch(error=>console.info('Bỏ qua lỗi đồng bộ nhắc cục bộ sau khi xóa.', error));
      onDeleted?.();
    } catch (error) {
      showAlert('Chưa hoàn tất xóa lịch', error instanceof Error ? error.message : 'Hãy kiểm tra kết nối và thử lại.');
    } finally { pending.current = false; setBusy(false); }
  }
  async function removeAll() {
    if(pending.current)return;
    if(pin!=='030601'){showAlert('Mã PIN không đúng');return;}
    pending.current=true;setBusy(true);
    try {
      const result=await deleteAllEvents(projectId);
      void reconcileDeletedReminders().catch(error=>console.info('Bỏ qua lỗi đồng bộ nhắc cục bộ sau khi xóa.', error));
      setConfirming(false);setPin('');
      showAlert('Đã xóa lịch hẹn',`Đã xóa ${result.deletedCount} lịch hẹn.`);
    } catch(error) {
      showAlert('Chưa hoàn tất xóa lịch',error instanceof Error?error.message:'Hãy kiểm tra kết nối và thử lại.');
    } finally {pending.current=false;setBusy(false);}
  }
  return <><Pressable accessibilityRole="button" accessibilityState={{disabled:busy}} disabled={busy}
    style={[s.button, compact&&!eventIcon&&{paddingVertical:8,paddingHorizontal:8,marginVertical:3,borderRadius:8}, eventIcon?(inline?{width:24,height:24,padding:0,marginVertical:0,borderRadius:6,justifyContent:'center',backgroundColor:colors.dangerButton,opacity:busy?0.5:1}:{position:'absolute',top:8,left:8,zIndex:2,width:24,height:24,padding:0,marginVertical:0,borderRadius:6,justifyContent:'center',backgroundColor:colors.dangerButton,opacity:busy?0.5:1}):{backgroundColor:colors.deleteBg,opacity:busy?0.5:1}, style]}
    onPress={() => setConfirming(true)}>
    <Text style={eventIcon?[s.bt,{color:'#FFFFFF',fontSize:14,lineHeight:16}]:[s.bt,{color:colors.danger},compact&&{fontSize:10}]}>{eventIcon?(busy?'…':'🗑︎'):(busy?'Đang xóa…':label)}</Text>
  </Pressable>{eventId?<ConfirmDialog visible={confirming} title={label+'?'} message={`Xóa “${title ?? 'lịch hẹn này'}” và các bình luận? Không thể hoàn tác.`} actions={[{title:busy?'Đang xóa…':label,danger:true,disabled:busy,onPress:()=>void removeEvent()}]} onCancel={()=>setConfirming(false)} cancelDisabled={busy}/>:<Modal visible={confirming} transparent animationType="fade" onRequestClose={()=>!busy&&setConfirming(false)}><KeyboardModalContent active={confirming} style={{flex:1,justifyContent:'center',padding:desktopWeb?16:24,backgroundColor:'#00000066'}}><DesktopCompactProvider enabled={desktopWeb}><View style={[{backgroundColor:colors.card,borderRadius:12,padding:16},desktopWeb&&{width:'100%',maxWidth:440,alignSelf:'center',padding:14}]}><Text style={{fontSize:18,fontWeight:'800',color:colors.ink}}>Xóa tất cả lịch hẹn?</Text><Field placeholder="Mã PIN" value={pin} onChangeText={setPin} secureTextEntry keyboardType="number-pad" editable={!busy}/><Button danger title={busy?'Đang xóa…':'Xác nhận xóa'} onPress={()=>void removeAll()} disabled={busy}/><Button secondary title="Hủy" onPress={()=>setConfirming(false)} disabled={busy}/></View></DesktopCompactProvider></KeyboardModalContent></Modal>}</>;
}
