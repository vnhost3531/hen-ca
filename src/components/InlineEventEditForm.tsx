import React, {useRef, useState} from 'react';
import {Pressable, Text, View, type TextInput} from 'react-native';
import {Field} from '@/components/ui';
import {Ionicons} from '@expo/vector-icons';
import {EventDateRangeFields} from './EventDateRangeFields';
import {isMultiDayEvent,multiDayInput} from '@/lib/multiDayEvents';
import {useAuth} from '@/context/AuthContext';
import {ProjectEvent} from '@/lib/types';
import {validateEvent} from '@/lib/validation';
import {instantToVietnamPickerDate, vietnamPickerDateToInstant,vietnamDayNumber,vietnamPickerDateAfterMonths} from '@/lib/vietnamTime';
import {isAppointmentTimeAllowed, normalizeAppointmentHour} from '@/lib/appointmentTime';
import {showAlert} from '@/lib/alerts';
import {editScheduledEvent} from '@/services/events';
import {useTheme} from '@/context/ThemeContext';

type FooterAction={label:string;onPress:()=>void;disabled?:boolean};
type Props={projectId:string;event:ProjectEvent;onCancel:()=>void;onUpdated:()=>void;titleColor:string;statusContent?:React.ReactNode;customerCancelAction?:FooterAction;deleteAction?:FooterAction};
const fieldStyle={paddingVertical:3,paddingHorizontal:7,borderWidth:0,borderColor:'transparent',borderRadius:0,backgroundColor:'transparent',outlineStyle:'none' as any,fontSize:14,marginBottom:0,minHeight:34};
const pad=(value:number)=>String(value).padStart(2,'0');

export function InlineEventEditForm({projectId,event,onCancel,onUpdated,titleColor,statusContent,customerCancelAction,deleteAction}:Props){
  const {user}=useAuth();
  const {colors}=useTheme();
  const [appointmentDate,setAppointmentDate]=useState(()=>instantToVietnamPickerDate(event.startsAt.toDate()));
  const multiDay=isMultiDayEvent(event);
  const [endDate,setEndDate]=useState(()=>instantToVietnamPickerDate(new Date((event.endsAt?.toMillis()??event.startsAt.toMillis()+2*86400000)-1)));
  const [hour,setHour]=useState(()=>pad(instantToVietnamPickerDate(event.startsAt.toDate()).getHours()));
  const [minute,setMinute]=useState(()=>pad(instantToVietnamPickerDate(event.startsAt.toDate()).getMinutes()));
  const [title,setTitle]=useState(event.title);
  const [phoneNumber,setPhoneNumber]=useState(event.phoneNumber??'');
  const [description,setDescription]=useState(event.description??'');
  const [descriptionHeight,setDescriptionHeight]=useState(34);
  const [saving,setSaving]=useState(false);
  const submitting=useRef(false);
  const hourInputRef=useRef<TextInput|null>(null);
  const minuteInputRef=useRef<TextInput|null>(null);
  const titleInputRef=useRef<TextInput|null>(null);
  const phoneInputRef=useRef<TextInput|null>(null);
  const descriptionInputRef=useRef<TextInput|null>(null);

  function updateHour(input:string){
    const next=input.replace(/\D/g,'').slice(0,2);
    if(next!==''&&Number(next)>23)return;
    setHour(next);
    if(next.length===2)requestAnimationFrame(()=>minuteInputRef.current?.focus());
  }
  function updateMinute(input:string){
    const next=input.replace(/\D/g,'').slice(0,2);
    if(next!==''&&Number(next)>59)return;
    setMinute(next);
  }

  async function save(){
    if(!user||submitting.current)return;
    const enteredHour=Number(hour);
    const minuteValue=minute.trim()===''?0:Number(minute);
    if(!multiDay&&(hour.trim()===''||!Number.isInteger(enteredHour)||enteredHour<0||enteredHour>23))return showAlert('Kiểm tra lại','Giờ hẹn cần nằm trong khoảng 00–23.');
    const hourValue=normalizeAppointmentHour(enteredHour);
    if(!multiDay&&(!Number.isInteger(minuteValue)||minuteValue<0||minuteValue>59))return showAlert('Kiểm tra lại','Phút cần nằm trong khoảng 00–59.');
    if(!multiDay&&!isAppointmentTimeAllowed(hourValue,minuteValue))return showAlert('Kiểm tra lại','Chỉ đặt lịch hẹn trong khoảng 08:30 đến 19:30. Giờ nhập từ 1 đến 7 được hiểu là 13 đến 19.');
    setHour(pad(hourValue));
    setMinute(pad(minuteValue));
    const editedDate=new Date(appointmentDate);
    editedDate.setHours(hourValue,minuteValue,0,0);
    const range=multiDayInput(appointmentDate,endDate);
    const startsAt=multiDay?range.startsAt:vietnamPickerDateToInstant(editedDate);
    const startsAtChanged=event.startsAt.toDate().getTime()!==startsAt.getTime();
    if(startsAtChanged&&(multiDay?vietnamDayNumber(startsAt)<vietnamDayNumber(new Date()):startsAt.getTime()<Date.now()))return showAlert('Kiểm tra lại','Ngày giờ hẹn phải ở hiện tại hoặc trong tương lai.');
    const input={title,phoneNumber,startsAt,description,type:event.type??'solo',...(multiDay?range:{})};
    const errors=validateEvent(input);
    if(errors.length)return showAlert('Kiểm tra lại',errors.join('\n'));
    submitting.current=true;
    setSaving(true);
    try{
      await editScheduledEvent(projectId,event.id,{...input,startsAtChanged});
      onUpdated();
      showAlert('Đã cập nhật','Thông tin lịch hẹn đã được áp dụng.');
    }catch(error){
      submitting.current=false;
      showAlert('Chưa sửa được lịch hẹn',error instanceof Error?error.message:'Hãy thử lại.');
    }finally{setSaving(false);}
  }

  const activeFieldStyle={...fieldStyle,flex:1,minWidth:0,color:titleColor,fontSize:16,fontWeight:'800' as const};
  return <View>
    {multiDay&&<EventDateRangeFields first={appointmentDate} last={endDate} onFirstChange={setAppointmentDate} onLastChange={setEndDate} maximumDate={vietnamPickerDateAfterMonths(2)} disabled={saving}/>}
    <View>
      <View style={{flexDirection:'row',alignItems:'center',gap:5,flexWrap:'nowrap'}}>
          {!multiDay&&<View style={{flexDirection:'row',alignItems:'center',gap:2}}>
            <Field ref={hourInputRef} autoFocus underlineColorAndroid="transparent" style={{...fieldStyle,width:42,color:titleColor,fontSize:16,fontWeight:'800',textAlign:'center'}} placeholder="HH" accessibilityLabel="Giờ hẹn; nhập từ 00 đến 23, giờ 1 đến 7 được hiểu là 13 đến 19" value={hour} onChangeText={updateHour} onBlur={()=>hour!==''&&setHour(pad(normalizeAppointmentHour(Number(hour))))} onSubmitEditing={()=>minuteInputRef.current?.focus()} keyboardType="number-pad" maxLength={2} returnKeyType="next" blurOnSubmit editable={!saving}/>
            <Text style={{fontSize:16,fontWeight:'800',color:titleColor}}>:</Text>
            <Field ref={minuteInputRef} underlineColorAndroid="transparent" style={{...fieldStyle,width:42,color:titleColor,fontSize:16,fontWeight:'800',textAlign:'center'}} placeholder="MM" accessibilityLabel="Phút hẹn từ 00 đến 59" value={minute} onChangeText={updateMinute} onBlur={()=>{if(minute===''){if(hour!=='')setMinute('00');}else setMinute(minute.padStart(2,'0'));}} onSubmitEditing={()=>titleInputRef.current?.focus()} selectTextOnFocus keyboardType="number-pad" maxLength={2} returnKeyType="next" blurOnSubmit editable={!saving}/>
          </View>}
          {!multiDay&&<Text style={{fontSize:16,fontWeight:'800',color:titleColor}}> | </Text>}
          <Field ref={titleInputRef} underlineColorAndroid="transparent" style={activeFieldStyle} placeholder="Tên khách hàng" accessibilityLabel="Tên khách hàng" value={title} onChangeText={setTitle} editable={!saving} onSubmitEditing={()=>phoneInputRef.current?.focus()} returnKeyType="next" blurOnSubmit/>
      </View>
        <View style={{flexDirection:'row',alignItems:'flex-start',gap:6,marginTop:3}}>
        <Field ref={phoneInputRef} underlineColorAndroid="transparent" style={{...fieldStyle,flex:1,minWidth:0,color:colors.ink}} placeholder="Số điện thoại" accessibilityLabel="Số điện thoại" value={phoneNumber} onChangeText={setPhoneNumber} keyboardType="phone-pad" maxLength={20} editable={!saving} onSubmitEditing={()=>descriptionInputRef.current?.focus()} returnKeyType="next" blurOnSubmit/>
        <Field ref={descriptionInputRef} underlineColorAndroid="transparent" multiline onContentSizeChange={event=>{const next=Math.max(34,Math.ceil(event.nativeEvent.contentSize.height));setDescriptionHeight(current=>current===next?current:next);}} style={[fieldStyle,{flex:1,minWidth:0,height:descriptionHeight,minHeight:34,textAlignVertical:'top',marginTop:0}]} placeholder="Mô tả / ghi chú" accessibilityLabel="Mô tả lịch hẹn" value={description} onChangeText={setDescription} maxLength={100} editable={!saving} onSubmitEditing={()=>void save()} returnKeyType="done" blurOnSubmit/>
      </View>
      {statusContent&&<View style={{alignItems:'flex-end',marginTop:3}}>{statusContent}</View>}
    </View>
    <View style={{flexDirection:'row',gap:4,marginTop:6}}>
      <Pressable accessibilityRole="button" accessibilityLabel={'\u00c1p d\u1ee5ng'} disabled={saving} onPress={()=>void save()} style={{flex:1,minWidth:0,height:28,alignItems:'center',justifyContent:'center',borderRadius:6,backgroundColor:colors.infoButton,opacity:saving?0.5:1}}><Ionicons name="checkmark" size={14} color={colors.onInfo}/></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={'H\u1ee7y ch\u1ec9nh s\u1eeda'} disabled={saving} onPress={onCancel} style={{flex:1,minWidth:0,height:28,alignItems:'center',justifyContent:'center',borderRadius:6,backgroundColor:'#FFFFFF',opacity:saving?0.5:1}}><Ionicons name="close" size={14} color="#000000"/></Pressable>
      {customerCancelAction&&<Pressable accessibilityRole="button" accessibilityLabel={customerCancelAction.label} disabled={saving||!!customerCancelAction.disabled} onPress={customerCancelAction.onPress} style={{flex:1,minWidth:0,height:28,alignItems:'center',justifyContent:'center',borderRadius:6,backgroundColor:colors.secondary,opacity:saving||customerCancelAction.disabled?0.5:1}}><Ionicons name="close-circle-outline" size={14} color={colors.mutedButtonText}/></Pressable>}
      {deleteAction&&<Pressable accessibilityRole="button" accessibilityLabel={deleteAction.label} disabled={saving||!!deleteAction.disabled} onPress={deleteAction.onPress} style={{flex:1,minWidth:0,height:28,alignItems:'center',justifyContent:'center',borderRadius:6,backgroundColor:colors.dangerButton,opacity:saving||deleteAction.disabled?0.5:1}}><Ionicons name="trash-outline" size={14} color={colors.onDanger}/></Pressable>}
    </View>
  </View>;
}
