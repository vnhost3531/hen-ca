import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, ScrollView, Text, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import {useBottomTabBarHeight} from 'expo-router/js-tabs';
import { Button, Field, useAppStyles } from '@/components/ui';
import {EventDateRangeFields, EventLengthToggle} from '@/components/EventDateRangeFields';
import {EventJourney} from '@/components/EventJourney';
import {multiDayInput} from '@/lib/multiDayEvents';
import AppointmentDateTimePicker from '@/components/AppointmentDateTimePicker';
import {useTheme} from '@/context/ThemeContext';
import { validateEvent } from '@/lib/validation';
import {COMMON_EVENTS_PROJECT_ID, createEvent} from '@/services/events';
import { useAuth } from '@/context/AuthContext';
import {doc,onSnapshot} from 'firebase/firestore';
import {db} from '@/lib/firebase';
import {getTabBarContentBottomPadding, ScrollToTopButton, useScrollMemory} from '@/lib/useScrollMemory';
import {showAlert} from '@/lib/alerts';
import {instantToVietnamPickerDate,vietnamPickerDateToInstant,vietnamDayNumber,vietnamPickerDateAfterMonths} from '@/lib/vietnamTime';
let lastCreatedPickerDate: Date | undefined;

const compactFieldStyle={paddingVertical:10,paddingHorizontal:12,borderRadius:10,fontSize:14,marginBottom:8};
export default function NewEvent() {
  const s=useAppStyles();
  const tabBarHeight=useBottomTabBarHeight();
  const {colors}=useTheme();
  const {width}=useWindowDimensions();
  const isDesktopWeb=Platform.OS==='web'&&width>=1024;
  const centeredDesktopFormStyle:ViewStyle|undefined=isDesktopWeb?{width:'100%',maxWidth:680,alignSelf:'center'}:undefined;
  const { projectId:routeProjectId } = useLocalSearchParams<{ projectId?: string }>();
  const projectId=routeProjectId??COMMON_EVENTS_PROJECT_ID;
  const { user } = useAuth();
  const [ownerId, setOwnerId] = useState<string>();
  const [title, setTitle] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [date, setDate] = useState(() => {
    const initial=lastCreatedPickerDate?new Date(lastCreatedPickerDate):instantToVietnamPickerDate(new Date());
    if(vietnamPickerDateToInstant(initial).getTime()<=Date.now())initial.setMinutes(initial.getMinutes()+1,0,0);
    return initial;
  });
  const [multiDay,setMultiDay]=useState(false);
  const [endDate,setEndDate]=useState(()=>{const end=new Date(date);end.setDate(end.getDate()+1);return end;});
  const range=multiDayInput(date,endDate);
  function changeFirst(next:Date){setDate(next);setEndDate(current=>{if(next.getTime()<current.getTime())return current;const end=new Date(next);end.setDate(end.getDate()+1);return end;});}
  const minimumDate = instantToVietnamPickerDate(new Date());
  minimumDate.setHours(0, 0, 0, 0);
  const [description, setDescription] = useState('');
  const [creating, setCreating] = useState(false);
  const submitting = useRef(false);
  const {ref:scrollRef,onScroll,onScrollBeginDrag,onTouchStart,onTouchMove,onTouchEnd,commitScroll,onContentSizeChange,onLayout,showTop,scrollToTop}=useScrollMemory(`new-event:${projectId}`,true);
  useEffect(() => projectId===COMMON_EVENTS_PROJECT_ID?undefined:onSnapshot(doc(db,'projects',projectId), snapshot => setOwnerId(snapshot.data()?.ownerId), error => console.info('Chưa tải được dự án.',error)), [projectId]);

  const save=useCallback(async () => {
    if (!user || submitting.current) return;
    const appointmentDate = new Date(date);
    appointmentDate.setSeconds(0,0);
    const startsAt=multiDay?range.startsAt:vietnamPickerDateToInstant(appointmentDate);
    if(multiDay?vietnamDayNumber(startsAt)<vietnamDayNumber(new Date()):startsAt.getTime()<Date.now())return showAlert('Kiểm tra lại','Ngày giờ hẹn phải ở hiện tại hoặc trong tương lai.');
    const input = { title, phoneNumber, startsAt, description, ...(multiDay?range:{}) };
    const errors = validateEvent(input);
    if (errors.length) return showAlert('Kiểm tra lại', errors.join('\n'));
    submitting.current=true;
    setCreating(true);
    try {
await createEvent(
  projectId,
  user.uid,
  input
);
lastCreatedPickerDate = new Date(appointmentDate);


showAlert('Đã tạo', 'Lịch hẹn đã hiển thị cho mọi người trong app.');
router.replace(routeProjectId?`/(app)/projects/${projectId}`:'/(app)/schedule');
    } catch (error) {
      submitting.current=false;
      setCreating(false);
      showAlert('Chưa tạo được lịch hẹn',error instanceof Error?error.message:'Hãy thử lại.');
    }
  },[user,date,multiDay,range,title,phoneNumber,description,projectId,routeProjectId]);

  if (ownerId && user?.uid !== ownerId) return <View style={s.page}><View style={centeredDesktopFormStyle}><Text style={s.subtitle}>Chỉ người tạo dự án mới có thể tạo hoặc xóa lịch hẹn trong dự án này.</Text></View></View>;
  return <View style={s.page}><ScrollView ref={scrollRef as React.RefObject<ScrollView>} showsVerticalScrollIndicator={false} contentContainerStyle={[{flexGrow:1,paddingBottom:getTabBarContentBottomPadding(tabBarHeight,isDesktopWeb)},centeredDesktopFormStyle]} onScroll={onScroll} onScrollBeginDrag={onScrollBeginDrag} onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onTouchCancel={onTouchEnd} onScrollEndDrag={commitScroll} onMomentumScrollEnd={commitScroll} onContentSizeChange={onContentSizeChange} onLayout={onLayout} scrollEventThrottle={16}>
    <EventLengthToggle multiDay={multiDay} onChange={setMultiDay} disabled={creating}/>
    {multiDay?<>
      <EventDateRangeFields first={date} last={endDate} onFirstChange={changeFirst} onLastChange={setEndDate} minimumDate={minimumDate} maximumDate={vietnamPickerDateAfterMonths(2)} disabled={creating}/>
      {range.endsAt.getTime()-range.startsAt.getTime()>=2*86400000&&<View style={{marginBottom:14}}><Text style={{fontSize:11,color:colors.muted,marginBottom:6}}>XEM TRƯỚC</Text><EventJourney title={title} startsAt={range.startsAt} endsAt={range.endsAt}/></View>}
    </>:<>
      <Text style={[s.subtitle,{fontSize:14,marginBottom:6}]}>Ngày và giờ hẹn (giờ Việt Nam)</Text>
      <AppointmentDateTimePicker value={date} minimumDate={minimumDate} clearTimeOnOpen onConfirm={setDate} onError={error=>showAlert('Kiểm tra lại',error instanceof Error?error.message:'Ngày giờ không hợp lệ.')}/>
    </>}
    <Text style={[s.subtitle,{fontSize:14,marginTop:8,marginBottom:6}]}>Tên khách hàng</Text>
    <Field style={compactFieldStyle} placeholder="Tên khách hàng" accessibilityLabel="Tên khách hàng" value={title} onChangeText={setTitle}/>
    <Field style={compactFieldStyle} placeholder="Số điện thoại (không bắt buộc)" accessibilityLabel="Số điện thoại (không bắt buộc)" value={phoneNumber} onChangeText={setPhoneNumber} keyboardType="phone-pad" maxLength={20}/>
    <Field style={[compactFieldStyle,{minHeight:72,textAlignVertical:'top'}]} multiline placeholder="Mô tả" maxLength={100} value={description} onChangeText={setDescription}/>
    <Text style={{textAlign:'right',fontSize:12,color:colors.muted,marginTop:-4}}>{description.length}/100</Text>
    <Button compact style={{paddingVertical:10}} labelStyle={{fontSize:12}} title={creating?'Đang tạo…':'Tạo và thông báo'} onPress={save} disabled={creating}/><View style={{height:24}}/>
  </ScrollView><ScrollToTopButton visible={showTop} onPress={scrollToTop}/></View>;
}
