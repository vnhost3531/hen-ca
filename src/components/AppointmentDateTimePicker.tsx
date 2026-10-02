import React, {forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState} from 'react';
import {Platform, Text, TextInput, View} from 'react-native';
import {SafeAreaModal as Modal} from '@/components/SafeAreaModal';
import DateTimePicker, {DateTimePickerAndroid} from '@react-native-community/datetimepicker';
import {Button, Card, Field, useAppStyles} from '@/components/ui';
import {DatePickerField} from '@/components/DatePickerField';
import {KeyboardModalContent} from '@/components/KeyboardModalContent';
import {useTheme} from '@/context/ThemeContext';
import {formatVietnamDate, formatVietnamDateTime, vietnamPickerDateAfterMonths, vietnamPickerDateToInstant} from '@/lib/vietnamTime';
import {isAppointmentTimeAllowed, normalizeAppointmentHour} from '@/lib/appointmentTime';

export type AppointmentDateTimePickerHandle={open:(value?:Date)=>void};
type Props={value:Date;minimumDate:Date;onConfirm:(value:Date)=>void|Promise<void>;onError?:(error:unknown)=>void;title?:string;subtitle?:string;confirmTitle?:string;showButton?:boolean;clearTimeOnOpen?:boolean};

function pad(value:number){return String(value).padStart(2,'0');}

const AppointmentDateTimePicker=forwardRef<AppointmentDateTimePickerHandle,Props>(function AppointmentDateTimePicker({value,minimumDate,onConfirm,onError,title='Ngày và giờ hẹn',subtitle,confirmTitle='Xong',showButton=true,clearTimeOnOpen=false},ref){
  const s=useAppStyles();
  const {colors}=useTheme();
  const maximumDate=vietnamPickerDateAfterMonths(2);
  maximumDate.setHours(23,59,59,999);
  const [visible,setVisible]=useState(false);
  const [draftDate,setDraftDate]=useState(()=>new Date(value));
  const [hour,setHour]=useState(()=>pad(value.getHours()));
  const [minute,setMinute]=useState(()=>pad(value.getMinutes()));
  const [hasTime,setHasTime]=useState(!clearTimeOnOpen);
  const [saving,setSaving]=useState(false);
  const hourInputRef=useRef<TextInput|null>(null);
  const minuteInputRef=useRef<TextInput|null>(null);

  useEffect(()=>{
    if(!visible)return;
    const timer=setTimeout(()=>hourInputRef.current?.focus(),350);
    return()=>clearTimeout(timer);
  },[visible]);

  const open=useCallback((initial=value)=>{
    const next=new Date(initial);
    setDraftDate(next);
    setHour(clearTimeOnOpen?'':pad(next.getHours()));
    setMinute(clearTimeOnOpen?'':pad(next.getMinutes()));
    setHasTime(!clearTimeOnOpen);
    setVisible(true);
  },[clearTimeOnOpen,value]);
  useImperativeHandle(ref,()=>({open}),[open]);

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
  function updateDate(next:Date){
    const date=new Date(draftDate);
    date.setFullYear(next.getFullYear(),next.getMonth(),next.getDate());
    setDraftDate(date);
    if(Platform.OS!=='ios')setTimeout(()=>hourInputRef.current?.focus(),100);
  }
  function openAndroidDatePicker(){
    DateTimePickerAndroid.open({value:draftDate,mode:'date',minimumDate,maximumDate,onChange:(event,next)=>{
      if(event.type==='set'&&next)updateDate(next);
    }});
  }
  async function confirm(){
    if(saving)return;
    const enteredHour=Number(hour);
    const minuteValue=minute.trim()===''?0:Number(minute);
    if(hour.trim()===''||!Number.isInteger(enteredHour)||enteredHour<0||enteredHour>23)return onError?.(new Error('Giờ hẹn cần nằm trong khoảng 00–23.'));
    const hourValue=normalizeAppointmentHour(enteredHour);
    setHour(pad(hourValue));
    if(minute.trim()==='')setMinute('00');
    if(!Number.isInteger(minuteValue)||minuteValue<0||minuteValue>59)return onError?.(new Error('Phút cần nằm trong khoảng 00–59.'));
    if(!isAppointmentTimeAllowed(hourValue,minuteValue))return onError?.(new Error('Chỉ đặt lịch hẹn trong khoảng 08:30 đến 19:30. Giờ nhập từ 1 đến 7 được hiểu là 13 đến 19.'));
    const next=new Date(draftDate);
    next.setHours(hourValue,minuteValue,0,0);
    setSaving(true);
    let saveTimeout:ReturnType<typeof setTimeout>|undefined;
    try{
      await Promise.race([
        Promise.resolve().then(()=>onConfirm(next)),
        new Promise<never>((_,reject)=>{saveTimeout=setTimeout(()=>reject(new Error('Máy chủ chưa xác nhận lưu. Kiểm tra kết nối rồi thử lại.')),15000);}),
      ]);
      setHasTime(true);
      setVisible(false);
    }catch(error){onError?.(error);}
    finally{if(saveTimeout)clearTimeout(saveTimeout);setSaving(false);}
  }

  return <>
    {showButton&&<Button info title={hasTime?formatVietnamDateTime(vietnamPickerDateToInstant(value)):`${formatVietnamDate(vietnamPickerDateToInstant(value))} --:--`} onPress={()=>open(value)}/>}
    <Modal visible={visible} transparent animationType="fade" onRequestClose={()=>!saving&&setVisible(false)}>
      <KeyboardModalContent active={visible} style={{flex:1,justifyContent:'center',padding:24,backgroundColor:'#00000066'}}>
        <Card style={{width:'100%',maxWidth:460,alignSelf:'center'}}>
          <Text style={[s.title,{fontSize:22}]}>{title}</Text>
          {!!subtitle&&<Text style={{fontSize:14,lineHeight:20,color:colors.muted,textAlign:'center',marginBottom:8}}>{subtitle}</Text>}
          {Platform.OS==='ios'
            ? <DateTimePicker value={draftDate} mode="date" display="spinner" minimumDate={minimumDate} maximumDate={maximumDate} onChange={(_,next)=>next&&updateDate(next)}/>
            : Platform.OS==='web'
              ? <DatePickerField mode="date" value={draftDate} minimumDate={minimumDate} maximumDate={maximumDate} onDismiss={()=>{}} onPick={updateDate}/>
              : <Button info title={formatVietnamDate(vietnamPickerDateToInstant(draftDate))} onPress={openAndroidDatePicker}/>
          }
          <Text style={{fontSize:14,fontWeight:'700',color:colors.ink,marginTop:8,marginBottom:6}}>HH:MM · giờ Việt Nam (08:30–19:30; giờ 1–7 hiểu là 13–19)</Text>
          <View style={{flexDirection:'row',alignItems:'center',gap:6}}>
            <Field ref={hourInputRef} style={{width:72,textAlign:'center'}} placeholder="HH" accessibilityLabel="Giờ hẹn từ 08:30 đến 19:30; giờ 1 đến 7 được hiểu là 13 đến 19" value={hour} onChangeText={updateHour} onBlur={()=>hour!==''&&setHour(pad(normalizeAppointmentHour(Number(hour))))} keyboardType="number-pad" maxLength={2} editable={!saving}/>
            <Text style={{fontSize:22,fontWeight:'700',color:colors.ink}}>:</Text>
            <Field ref={minuteInputRef} style={{width:72,textAlign:'center'}} placeholder="MM" accessibilityLabel="Phút hẹn từ 00 đến 59" value={minute} onChangeText={updateMinute} onBlur={()=>{if(minute===''){if(hour!=='')setMinute('00');}else setMinute(minute.padStart(2,'0'));}} selectTextOnFocus keyboardType="number-pad" maxLength={2} editable={!saving}/>
          </View>
          <Button title={saving?'Đang lưu…':confirmTitle} onPress={()=>void confirm()} disabled={saving}/>
          <Button secondary title="Hủy" onPress={()=>setVisible(false)} disabled={saving}/>
        </Card>
      </KeyboardModalContent>
    </Modal>
  </>;
});

AppointmentDateTimePicker.displayName='AppointmentDateTimePicker';
export default AppointmentDateTimePicker;
