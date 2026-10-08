import React, {useRef, useState} from 'react';
import {View} from 'react-native';
import {Button, Card, Field} from '@/components/ui';
import {EventDateRangeFields, EventLengthToggle} from './EventDateRangeFields';
import {EventJourney} from './EventJourney';
import {multiDayInput} from '@/lib/multiDayEvents';
import {useAuth} from '@/context/AuthContext';
import {createEvent} from '@/services/events';
import {validateEvent} from '@/lib/validation';
import {instantToVietnamPickerDate, vietnamDayNumber, vietnamPickerDateAfterMonths, vietnamPickerDateToInstant} from '@/lib/vietnamTime';
import {isAppointmentTimeAllowed, normalizeAppointmentHour} from '@/lib/appointmentTime';
import {showAlert} from '@/lib/alerts';

type Props={projectId:string;dayNumber:number;onCancel:()=>void;onCreated:()=>void};
const fieldStyle={paddingVertical:7,paddingHorizontal:9,borderWidth:0,borderColor:'transparent',borderRadius:0,backgroundColor:'transparent',fontSize:13,marginBottom:5};

function pickerDateForDay(dayNumber:number){
  const utcDate=new Date(dayNumber*86400000);
  const date=new Date(utcDate.getUTCFullYear(),utcDate.getUTCMonth(),utcDate.getUTCDate(),9,0,0,0);
  if(dayNumber===vietnamDayNumber(new Date())){
    const now=instantToVietnamPickerDate(new Date());
    date.setHours(now.getHours(),now.getMinutes()+1,0,0);
  }
  return date;
}

export function InlineEventCreateForm({projectId,dayNumber,onCancel,onCreated}:Props){
  const {user}=useAuth();
  const [time,setTime]=useState('');
  const [multiDay,setMultiDay]=useState(false);
  const [firstDate,setFirstDate]=useState(()=>pickerDateForDay(dayNumber));
  const [lastDate,setLastDate]=useState(()=>pickerDateForDay(dayNumber+1));
  const [title,setTitle]=useState('');
  const [phoneNumber,setPhoneNumber]=useState('');
  const [description,setDescription]=useState('');
  const [creating,setCreating]=useState(false);
  const submitting=useRef(false);

  function updateTime(input:string){
    const digits=input.replace(/\D/g,'').slice(0,4);
    const hour=digits.slice(0,2);
    const minute=digits.slice(2);
    if(hour.length===2&&Number(hour)>23)return;
    if(minute.length===2&&Number(minute)>59)return;
    setTime(digits.length>2?`${hour}:${minute}`:hour);
  }

  async function save(){
    if(!user||submitting.current)return;
    const [hourText,enteredMinuteText='']=time.split(':');
    const minuteText=enteredMinuteText.padStart(2,'0');
    const enteredHour=Number(hourText);
    const hour=normalizeAppointmentHour(enteredHour);
    const minute=Number(minuteText);
    if(!multiDay&&(!/^\d{1,2}$/.test(hourText)||!Number.isInteger(enteredHour)||enteredHour<0||enteredHour>23))return showAlert('Kiểm tra lại','Nhập giờ hợp lệ từ 00 đến 23.');
    if(!multiDay&&(!Number.isInteger(minute)||minute<0||minute>59))return showAlert('Kiểm tra lại','Nhập phút từ 00 đến 59.');
    if(!multiDay&&!isAppointmentTimeAllowed(hour,minute))return showAlert('Kiểm tra lại','Chỉ đặt lịch hẹn trong khoảng 08:30 đến 19:30. Giờ nhập từ 1 đến 7 được hiểu là 13 đến 19.');
    const appointmentDate=pickerDateForDay(dayNumber);
    appointmentDate.setHours(hour,minute,0,0);
    const range=multiDayInput(firstDate,lastDate);
    const startsAt=multiDay?range.startsAt:vietnamPickerDateToInstant(appointmentDate);
    if(vietnamDayNumber(startsAt)>vietnamDayNumber(vietnamPickerDateToInstant(vietnamPickerDateAfterMonths(2))))return showAlert('Kiểm tra lại','Không thể tạo lịch hẹn quá hai tháng kể từ hôm nay.');
    if(multiDay?vietnamDayNumber(startsAt)<vietnamDayNumber(new Date()):startsAt.getTime()<Date.now())return showAlert('Kiểm tra lại','Ngày giờ hẹn phải ở hiện tại hoặc trong tương lai.');
    const input={title,phoneNumber,startsAt,description,...(multiDay?range:{})};
    const errors=validateEvent(input);
    if(errors.length)return showAlert('Kiểm tra lại',errors.join('\n'));
    submitting.current=true;
    setCreating(true);
    try{
      await createEvent(projectId,user.uid,input);
      onCreated();
      showAlert('Đã tạo','Lịch hẹn đã hiển thị cho mọi người trong app.');
    }catch(error){
      submitting.current=false;
      setCreating(false);
      showAlert('Chưa tạo được lịch hẹn',error instanceof Error?error.message:'Hãy thử lại.');
    }
  }

  const range=multiDayInput(firstDate,lastDate);
  return <Card style={{width:'100%',maxWidth:680,alignSelf:'center',padding:10,marginTop:2,marginBottom:8}}>
    <EventLengthToggle multiDay={multiDay} onChange={setMultiDay} disabled={creating}/>
    {multiDay&&<EventDateRangeFields first={firstDate} last={lastDate} onFirstChange={next=>{setFirstDate(next);setLastDate(current=>{if(next<current)return current;const end=new Date(next);end.setDate(end.getDate()+1);return end;});}} onLastChange={setLastDate} minimumDate={instantToVietnamPickerDate(new Date())} maximumDate={vietnamPickerDateAfterMonths(2)} disabled={creating}/>}
    <View style={{flexDirection:'row',alignItems:'center',gap:6,marginBottom:2}}>
      {!multiDay&&<Field style={[fieldStyle,{flex:1,minWidth:0}]} placeholder="Giờ" accessibilityLabel="Giờ hẹn từ 08:30 đến 19:30; nhập giờ 1–7 để đặt 13–19" value={time} onChangeText={updateTime} onBlur={()=>{const digits=time.replace(/\D/g,'');if(digits){const enteredHour=Number(digits.slice(0,2));const hour=normalizeAppointmentHour(enteredHour);const minute=digits.slice(2,4);setTime(`${String(hour).padStart(2,'0')}:${minute.padStart(2,'0')}`);}}} selectTextOnFocus keyboardType="number-pad" maxLength={5} editable={!creating}/>}
      <Field style={[fieldStyle,{flex:2,minWidth:0}]} placeholder="Tên khách hàng" accessibilityLabel="Tên khách hàng" value={title} onChangeText={setTitle} editable={!creating}/>
      <Field style={[fieldStyle,{flex:1.4,minWidth:0}]} placeholder="Số điện thoại" accessibilityLabel="Số điện thoại" value={phoneNumber} onChangeText={setPhoneNumber} keyboardType="phone-pad" maxLength={20} editable={!creating}/>
    </View>
    <Field style={[fieldStyle,{height:34,textAlignVertical:'top',marginTop:4}]} placeholder="Mô tả (không bắt buộc)" accessibilityLabel="Mô tả lịch hẹn" value={description} onChangeText={setDescription} multiline maxLength={100} editable={!creating}/>
    {multiDay&&range.endsAt.getTime()-range.startsAt.getTime()>=2*86400000&&<EventJourney title={title} startsAt={range.startsAt} endsAt={range.endsAt} compact/>}
    <View style={{flexDirection:'row',gap:7,marginTop:3}}>
      <Button compact style={{flex:1,paddingVertical:8}} title={creating?'Đang tạo…':'Tạo và thông báo'} onPress={()=>void save()} disabled={creating}/>
      <Button compact secondary style={{flex:1,paddingVertical:8}} title="Đóng" onPress={onCancel} disabled={creating}/>
    </View>
  </Card>;
}
