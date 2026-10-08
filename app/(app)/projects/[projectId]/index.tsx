import React, {useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState} from 'react';
import {ActivityIndicator, Animated, AppState, Easing, Image, Linking, NativeScrollEvent, NativeSyntheticEvent, Platform, Pressable,  SectionList, StyleSheet, Text, useWindowDimensions, View, type LayoutChangeEvent, type StyleProp, type ViewStyle} from 'react-native';
import {SafeAreaModal as Modal} from '@/components/SafeAreaModal';
import {router, useFocusEffect, useIsFocused, useLocalSearchParams} from 'expo-router';
import {useBottomTabBarHeight} from 'expo-router/js-tabs';
import {Button, Card, DesktopCompactProvider, Field, useAppStyles} from '@/components/ui';
import {KeyboardModalContent} from '@/components/KeyboardModalContent';
import {EventJourney} from '@/components/EventJourney';
import {eventDateLabel,eventDayRange,eventOccursOnDay,eventDeadline,isMultiDayEvent} from '@/lib/multiDayEvents';
import {MonthGrid} from '@/components/MonthGrid';
import {useTheme} from '@/context/ThemeContext';
import {COMMON_EVENTS_PROJECT_ID, completeEvent, createEvent, deleteEvent, getEventCounts, restoreCancelledEvent, setEventStatus, startRecording, subscribeMultiDayEvents, subscribeEventsInRange, subscribeOverdueEvents, subscribePinnedEvents} from '@/services/events';
import {EVENT_LABELS, EventStatus, EventType, ProjectEvent} from '@/lib/types';
import {validateRecordingForm} from '@/lib/validation';
import {useAuth} from '@/context/AuthContext';
import {doc, onSnapshot} from 'firebase/firestore';
import {db} from '@/lib/firebase';
import {ConfirmDialog} from '@/components/ConfirmDialog';
import {formatVietnamDate, formatVietnamDayMonth, formatVietnamTime, formatVietnamWeekday, instantToVietnamPickerDate, startOfVietnamDay, vietnamDayNumber, vietnamPickerDateAfterMonths, vietnamPickerDateToInstant} from '@/lib/vietnamTime';
import {appointmentTimeColor,nextAppointmentColorChangeAt} from '@/lib/eventPresentation';
import {cancelEventReminderLocally} from '@/lib/notifications';
import {showAlert} from '@/lib/alerts';
import {getTabBarContentBottomPadding, ScrollToTopButton, usePullToRefresh, useScrollMemory, useScrollToTopButtonBottom} from '@/lib/useScrollMemory';
import {Ionicons} from '@expo/vector-icons';
import {BlurView} from 'expo-blur';
import {useAppBlurTarget} from '@/components/AppBlurTargetScreen';
import {InlineEventCreateForm} from '@/components/InlineEventCreateForm';
import {InlineEventEditForm} from '@/components/InlineEventEditForm';
import {useAppHeaderToolbar} from '@/components/AppHeaderBar';

const Alert={alert:showAlert};

function formatSectionDate(date: Date) {
  const stamped = `${formatVietnamDayMonth(date)}-${formatVietnamWeekday(date)}`;
  const difference = vietnamDayNumber(date) - vietnamDayNumber(new Date());
  if(difference === 0)return `Hôm nay - ${stamped}`;
  if(difference === 1)return `Ngày mai - ${stamped}`;
  if(difference === 2)return `Ngày kia - ${stamped}`;
  return stamped;
}

function colorWithOpacity(color:string,opacity:number){
  const match=/^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(color);
  if(!match)return color;
  return `rgba(${parseInt(match[1],16)},${parseInt(match[2],16)},${parseInt(match[3],16)},${opacity})`;
}

const statusLabel: Partial<Record<EventStatus,string>> = {cancelled:'Khách hủy', recording:'Đang thu', 'not-arrived':'Chưa tới'};
type StatusColors={dangerText:string;successText:string;notArrived:string;ink:string};
const statusColor=(colors:StatusColors,status:EventStatus)=>status==='cancelled'?colors.dangerText:status==='recording'?colors.successText:status==='not-arrived'?colors.notArrived:colors.ink;
const isOverdueEvent=(event:ProjectEvent,now:number)=>!isMultiDayEvent(event)&&eventDeadline(event)<now&&(event.status??'scheduled')==='scheduled';
type ScheduleTopButtonHandle={setVisible:(visible:boolean)=>void};
type ScheduleFormItem={kind:'form';dayNumber:number};
type ScheduleEmptyItem={kind:'empty';dayNumber:number};
type ScheduleListItem=ProjectEvent|ProjectEvent[]|ScheduleFormItem|ScheduleEmptyItem;
type ScheduleSection={title:string;data:ScheduleListItem[];dayNumber?:number};
type EventRangeSubscription={startDay:number;endDay:number;unsubscribe:()=>void;active:boolean;retainData:boolean;lastUsedAt:number};
const MAX_ACTIVE_EVENT_RANGES=3;
function isScheduleControl(item:ScheduleListItem):item is ScheduleFormItem|ScheduleEmptyItem{return !Array.isArray(item)&&'kind' in item;}
const MemoScheduleEvent=React.memo(({item,renderEventItem,selectionMode,selected,dayNumber}:{item:ProjectEvent;renderEventItem:(item:ProjectEvent,selectionMode:boolean,selected:boolean,dayNumber?:number)=>React.ReactNode;selectionMode:boolean;selected:boolean;dayNumber?:number})=>renderEventItem(item,selectionMode,selected,dayNumber));
MemoScheduleEvent.displayName='MemoScheduleEvent';
const WEB_EVENT_CARD_WIDTH=360;
const SCHEDULE_ACCENT_BLUE='#0B4A8A';
const SCHEDULE_ACCENT_BLUE_DARK_THEME='#4A8CCB';
type ScheduleActionOption={label:string;icon:keyof typeof Ionicons.glyphMap;color:string;onPress:()=>void;disabled?:boolean};
type ScheduleCardPressSurfaceProps={children:React.ReactNode;onPress?:()=>void;onPressIn?:()=>void;onLongPress?:()=>void;selectionMode?:boolean;selected?:boolean;style?:StyleProp<ViewStyle>};
function ScheduleCardPressSurface({children,onPress,onPressIn,onLongPress,selectionMode=false,selected=false,style}:ScheduleCardPressSurfaceProps){
  const {colors,isDark}=useTheme();
  const [progress]=useState(()=>new Animated.Value(0));
  const [opacity]=useState(()=>new Animated.Value(0));
  const rippleTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  const [size,setSize]=useState({width:0,height:0});
  useEffect(()=>()=>{if(rippleTimer.current)clearTimeout(rippleTimer.current);},[]);
  const handleLayout=(event:LayoutChangeEvent)=>setSize({width:event.nativeEvent.layout.width,height:event.nativeEvent.layout.height});
  const cancelRipple=()=>{if(rippleTimer.current)clearTimeout(rippleTimer.current);rippleTimer.current=undefined;};
  const startRipple=()=>{
    onPressIn?.();
    if(!onLongPress)return;
    cancelRipple();
    rippleTimer.current=setTimeout(()=>{
      rippleTimer.current=undefined;
      progress.stopAnimation();
      opacity.stopAnimation();
      progress.setValue(0);
      opacity.setValue(0.38);
      Animated.parallel([
        Animated.timing(progress,{toValue:1,duration:700,easing:Easing.out(Easing.cubic),useNativeDriver:Platform.OS!=='web'}),
        Animated.sequence([
          Animated.timing(opacity,{toValue:0.2,duration:200,easing:Easing.out(Easing.quad),useNativeDriver:Platform.OS!=='web'}),
          Animated.delay(500),
          Animated.timing(opacity,{toValue:0,duration:300,easing:Easing.in(Easing.quad),useNativeDriver:Platform.OS!=='web'}),
        ]),
      ]).start();
    },300);
  };
  const webInteractionStyle=Platform.OS==='web'?{userSelect:'none' as const}:undefined;
  const diameter=Math.max(size.width,size.height,80)*2;
  const scale=progress.interpolate({inputRange:[0,1],outputRange:[0.04,1]});
  if(!onPress&&!onLongPress)return <View style={[style,{overflow:'hidden'}]}>{children}</View>;
  return <Pressable
    accessibilityRole={onPress?'button':undefined}
    accessibilityLabel="Mở thao tác lịch hẹn"
    accessibilityHint={selectionMode?'Chạm để chọn hoặc bỏ chọn lịch hẹn':'Nhấn giữ để chọn nhiều lịch hẹn xóa cùng lúc'}
    accessibilityState={{selected}}
    delayLongPress={520}
    onPressIn={startRipple}
    onPress={onPress}
    onLongPress={onLongPress}
    onPressOut={cancelRipple}
    onLayout={handleLayout}
    style={[style,{overflow:'hidden'},webInteractionStyle]}
  >
    <View style={{pointerEvents:'box-none',flex:1}}>{children}</View>
    {size.width>0&&<Animated.View style={{pointerEvents:'none',position:'absolute',width:diameter,height:diameter,left:size.width/2-diameter/2,top:size.height/2-diameter/2,borderRadius:999,backgroundColor:isDark?'#FFFFFF':colors.brand,opacity,transform:[{scale}]}}/>}
  </Pressable>;
}
const ScheduleScrollToTopButton=React.forwardRef<ScheduleTopButtonHandle,{onPress:()=>void}>(({onPress},ref)=>{
  const {colors}=useTheme();
  const bottom=useScrollToTopButtonBottom();
  const [visible,setVisible]=useState(false);
  useImperativeHandle(ref,()=>({setVisible}),[]);
  if(!visible)return null;
  return <Pressable accessibilityRole="button" accessibilityLabel="Lên đầu trang" onPress={onPress} style={{position:'absolute',right:18,bottom,width:48,height:48,borderRadius:24,alignItems:'center',justifyContent:'center',backgroundColor:colors.brand,...(Platform.OS==='web'?{boxShadow:'0 3px 8px rgba(0,0,0,0.25)'}:{elevation:6,shadowColor:'#000',shadowOpacity:.25,shadowRadius:6})}}><Text style={{fontSize:25,fontWeight:'800',color:'#fff'}}>↑</Text></Pressable>;
});
ScheduleScrollToTopButton.displayName='ScheduleScrollToTopButton';

function StatusIndicator({color}:{color:string}) {
  const [opacity]=useState(()=>new Animated.Value(1));
  useEffect(()=>{const animation=Animated.loop(Animated.sequence([Animated.timing(opacity,{toValue:0.2,duration:650,useNativeDriver:Platform.OS!=='web'}),Animated.timing(opacity,{toValue:1,duration:650,useNativeDriver:Platform.OS!=='web'})]));animation.start();return()=>animation.stop();},[opacity]);
  return <Animated.View style={{width:8,height:8,borderRadius:4,backgroundColor:color,opacity}}/>;
}

function OverdueLabel({opacity}:{opacity:Animated.Value}){
  const {colors}=useTheme();
  return <Animated.Text style={{fontSize:13,lineHeight:18,fontWeight:'800',color:colors.dangerText,opacity,flexShrink:0}}>Quá giờ</Animated.Text>;
}

function completionBaseAmount(type:EventType,groupSize:string){
  if(type==='duet')return 500;
  if(type==='group')return 300+(Number(groupSize)||0)*100;
  return 400;
}
function completionAutoAmount(type:EventType,groupSize:string,recorder:string){
  const base=completionBaseAmount(type,groupSize);
  return String(recorder==='Duy'&&type!=='spoken'?Math.max(0,base-100):base);
}

type EventActionModalHandle={
  openRecording:(event:ProjectEvent)=>void;
  openCancellation:(event:ProjectEvent)=>void;
  openCompletion:(event:ProjectEvent)=>void;
};

const EventActionModals=React.forwardRef<EventActionModalHandle,{projectId:string}>(({projectId},ref)=>{
  const s=useAppStyles();
  const {colors}=useTheme();
  const {width:windowWidth}=useWindowDimensions();
  const isDesktopWeb=Platform.OS==='web'&&windowWidth>=1024;
  const [finishing,setFinishing]=useState<ProjectEvent|null>(null);
  const [amount,setAmount]=useState('');
  const [songCount,setSongCount]=useState('1');
  const [quickTakeEnabled,setQuickTakeEnabled]=useState(false);
  const [quickTakeSongCount,setQuickTakeSongCount]=useState<number|null>(null);
  const [notes,setNotes]=useState('');
  const [savingCompletion,setSavingCompletion]=useState(false);
  const [completionRecorder,setCompletionRecorder]=useState('');
  const [cancelling,setCancelling]=useState<ProjectEvent|null>(null);
  const [cancellationNotes,setCancellationNotes]=useState('');
  const [savingCancellation,setSavingCancellation]=useState(false);
  const [selectingRecording,setSelectingRecording]=useState<ProjectEvent|null>(null);
  const [recordingType,setRecordingType]=useState<EventType>('solo');
  const [recordingNotes,setRecordingNotes]=useState('');
  const [groupSize,setGroupSize]=useState('3');
  const [groupCustom,setGroupCustom]=useState(false);
  const [startingRecording,setStartingRecording]=useState(false);
  const cancellationSubmitting=useRef(false);
  const completionSubmitting=useRef(false);
  const recordingSubmitting=useRef(false);

  useImperativeHandle(ref,()=>({
    openRecording:event=>{setSelectingRecording(event);},
    openCancellation:event=>{setCancelling(event);setCancellationNotes('');},
    openCompletion:event=>{const type=event.type??'solo';const recorder=event.recordingBy??'';setFinishing(event);setSongCount('1');setQuickTakeEnabled(false);setQuickTakeSongCount(null);setNotes('');setCompletionRecorder(recorder);setRecordingType(type);setRecordingNotes(type==='group'?event.description:'');setGroupSize('3');setGroupCustom(false);setAmount(completionAutoAmount(type,'3',recorder));},
  }),[]);
  const selectRecordingType=(type:EventType)=>{const nextGroupSize=type==='group'&&!(Number(groupSize)>=1)?'3':groupSize;if(nextGroupSize!==groupSize)setGroupSize(nextGroupSize);setRecordingType(type);setAmount(completionAutoAmount(type,nextGroupSize,completionRecorder));};
  const selectRecorder=(name:string)=>{setCompletionRecorder(name);setAmount(completionAutoAmount(recordingType,groupSize,name));};
  const selectGroupSize=(value:number)=>{setGroupCustom(false);setGroupSize(String(value));setAmount(completionAutoAmount(recordingType,String(value),completionRecorder));};
  const enterGroupSizeCustom=()=>{setGroupCustom(true);setAmount(completionAutoAmount(recordingType,groupSize,completionRecorder));};
  const changeGroupSizeInput=(value:string)=>{const digits=value.replace(/\D/g,'').slice(0,3);setGroupSize(digits);const count=Number(digits);if(Number.isInteger(count)&&count>=1)setAmount(completionAutoAmount(recordingType,digits,completionRecorder));};

  async function cancelEvent(){
    if(!cancelling||savingCancellation||cancellationSubmitting.current)return;
    cancellationSubmitting.current=true;setSavingCancellation(true);
    try{await setEventStatus(projectId,cancelling.id,'cancelled',cancellationNotes,{title:cancelling.title,startsAt:cancelling.startsAt.toDate(),dateLabel:isMultiDayEvent(cancelling)?eventDateLabel(cancelling):undefined});setCancelling(null);setCancellationNotes('');}
    catch(error){Alert.alert('Chưa cập nhật được lịch',error instanceof Error?error.message:'Hãy thử lại.');}
    finally{cancellationSubmitting.current=false;setSavingCancellation(false);}
  }

  async function beginRecording(event:ProjectEvent,recordingBy:string){
    if(recordingSubmitting.current)return;
    recordingSubmitting.current=true;setStartingRecording(true);
    try{await startRecording(projectId,event.id,recordingBy);setSelectingRecording(null);}
    catch(error){Alert.alert('Chưa thể bắt đầu thu',error instanceof Error?error.message:'Hãy thử lại.');}
    finally{recordingSubmitting.current=false;setStartingRecording(false);}
  }

  async function finishRecording(){
    if(!finishing||savingCompletion||completionSubmitting.current)return;
    const parsedAmount=Number(amount.trim());
    const parsedSongCount=Number(songCount.trim());
    const parsedQuickTakeSongCount=quickTakeSongCount;
    if(!Number.isFinite(parsedAmount)||parsedAmount<0)return Alert.alert('Kiểm tra lại','Số tiền phải là số từ 0 trở lên.');
    if(!Number.isInteger(parsedSongCount)||parsedSongCount<1)return Alert.alert('Kiểm tra lại','Số bài phải là số nguyên từ 1 trở lên.');
    if(quickTakeEnabled&&(!Number.isInteger(parsedQuickTakeSongCount)||parsedQuickTakeSongCount===null||parsedQuickTakeSongCount<1||parsedQuickTakeSongCount>parsedSongCount))return Alert.alert('Kiểm tra lại','Vui lòng chọn số bài lấy nhanh từ 1 đến số bài đã nhập.');
    if(!['S\u01a1n','Duy Anh','Duy'].includes(completionRecorder))return Alert.alert('Ch\u1ECDn ng\u01B0\u1EDDi thu','Vui l\u00F2ng ch\u1ECDn ng\u01B0\u1EDDi thu tr\u01B0\u1EDBc khi ho\u00E0n t\u1EA5t.');
    if(recordingType==='group'&&(!Number.isInteger(Number(groupSize))||Number(groupSize)<3))return Alert.alert('Ki\u1EC3m tra l\u1EA1i','S\u1ED1 ng\u01B0\u1EDDi trong t\u1ED1p ca ph\u1EA3i l\u00E0 s\u1ED1 nguy\u00EAn t\u1EEB 3 tr\u1EDF l\u00EAn.');
    const formDescription=recordingType==='group'?recordingNotes:finishing.description??'';
    const formErrors=validateRecordingForm(recordingType,formDescription);
    if(formErrors.length)return Alert.alert('Kiểm tra lại',formErrors.join('\n'));
    completionSubmitting.current=true;setSavingCompletion(true);
    try{await completeEvent(projectId,finishing.id,parsedAmount,notes,parsedSongCount,{type:recordingType,description:formDescription,recordingBy:completionRecorder,quickTakeSongCount:quickTakeEnabled?parsedQuickTakeSongCount:null,groupSize:recordingType==='group'?Number(groupSize):null});setFinishing(null);setAmount('');setSongCount('1');setQuickTakeEnabled(false);setQuickTakeSongCount(null);setNotes('');setRecordingNotes('');setCompletionRecorder('');setGroupSize('3');setGroupCustom(false);}
    catch(error){Alert.alert('Chưa hoàn tất thu',error instanceof Error?error.message:'Hãy thử lại.');}
    finally{completionSubmitting.current=false;setSavingCompletion(false);}
  }

  return <DesktopCompactProvider enabled={isDesktopWeb}><>
    <Modal visible={!!finishing} transparent animationType="fade" onRequestClose={()=>!savingCompletion&&setFinishing(null)}>
      <KeyboardModalContent active={!!finishing} style={{flex:1,justifyContent:'center',padding:isDesktopWeb?16:24,backgroundColor:'#00000066'}}>
        <Card style={isDesktopWeb?{width:'100%',maxWidth:820,alignSelf:'center',padding:20,marginBottom:0}:undefined}>
          <View style={isDesktopWeb?{flexDirection:'row',alignItems:'stretch',gap:18}:undefined}>
            <View style={isDesktopWeb?{width:260,alignItems:'center'}:undefined}>
              <Text style={[s.title,{fontSize:isDesktopWeb?20:22,marginBottom:isDesktopWeb?4:undefined}]}>Hoàn tất thu</Text>
              <Text style={[s.subtitle,isDesktopWeb?{marginBottom:8,textAlign:'center'}:undefined]}>{finishing?.title}</Text>
              <Image source={require('../../../../assets/QR.jpg')} accessibilityLabel="Mã QR" resizeMode="contain" style={{width:isDesktopWeb?240:120,height:isDesktopWeb?240:120,alignSelf:'center',marginVertical:isDesktopWeb?0:4}}/>
            </View>
            <View style={isDesktopWeb?{flex:1,minWidth:0}:undefined}>
          <Text style={{fontSize:isDesktopWeb?12:14,fontWeight:'700',color:colors.ink,marginTop:4,marginBottom:6}}>Hình thức</Text>
          <View style={isDesktopWeb?{flexDirection:'row',alignItems:'center',gap:8,marginBottom:8}:undefined}>
          <View style={{flexDirection:'row',flexWrap:'wrap',gap:isDesktopWeb?4:6,marginBottom:isDesktopWeb?0:8}}>{(Object.keys(EVENT_LABELS) as EventType[]).map(k=><Pressable key={k} onPress={()=>selectRecordingType(k)} style={{paddingHorizontal:isDesktopWeb?9:12,paddingVertical:isDesktopWeb?6:9,borderRadius:9,backgroundColor:recordingType===k?colors.infoButton:colors.secondary}}><Text style={{fontSize:isDesktopWeb?12:13,color:recordingType===k?colors.onInfo:colors.ink,fontWeight:recordingType===k?'700':'400'}}>{EVENT_LABELS[k]}</Text></Pressable>)}</View>
          {isDesktopWeb&&recordingType==='group'&&<View style={{flex:1,minWidth:0,flexDirection:'row',alignItems:'center',gap:6}}><Field placeholder="Chú thích cho tốp ca (không bắt buộc)" value={recordingNotes} onChangeText={setRecordingNotes} multiline maxLength={100} editable={!savingCompletion} style={{flex:1,marginBottom:0}}/><Text style={{color:colors.muted}}>{recordingNotes.length}/100</Text></View>}
          </View>
          {!isDesktopWeb&&recordingType==='group'&&<><Field placeholder="Chú thích cho tốp ca (không bắt buộc)" value={recordingNotes} onChangeText={setRecordingNotes} multiline maxLength={100} editable={!savingCompletion}/><Text style={{textAlign:'right',color:colors.muted}}>{recordingNotes.length}/100</Text></>}
          {recordingType==='group'&&<>
          <Text style={{fontSize:isDesktopWeb?12:14,fontWeight:'700',color:colors.ink,marginTop:4,marginBottom:6}}>Số người</Text>
          <View style={{flexDirection:'row',flexWrap:'wrap',gap:isDesktopWeb?4:6,marginBottom:8}}>
            {[3,4,5,6,7,8,9,10].map(value=>{const active=!groupCustom&&Number(groupSize)===value;return <Pressable key={value} accessibilityRole="button" accessibilityState={{selected:active,disabled:savingCompletion}} disabled={savingCompletion} onPress={()=>selectGroupSize(value)} style={{minWidth:isDesktopWeb?32:38,alignItems:'center',paddingHorizontal:isDesktopWeb?8:11,paddingVertical:isDesktopWeb?6:8,borderRadius:9,backgroundColor:active?colors.infoButton:colors.secondary,opacity:savingCompletion?0.5:1}}><Text style={{fontSize:isDesktopWeb?12:13,color:active?colors.onInfo:colors.ink,fontWeight:active?'700':'400'}}>{value}</Text></Pressable>;})}
            <Pressable accessibilityRole="button" accessibilityState={{selected:groupCustom,disabled:savingCompletion}} disabled={savingCompletion} onPress={enterGroupSizeCustom} style={{alignItems:'center',paddingHorizontal:isDesktopWeb?8:11,paddingVertical:isDesktopWeb?6:8,borderRadius:9,backgroundColor:groupCustom?colors.infoButton:colors.secondary,opacity:savingCompletion?0.5:1}}><Text style={{fontSize:isDesktopWeb?12:13,color:groupCustom?colors.onInfo:colors.ink,fontWeight:groupCustom?'700':'400'}}>Khác</Text></Pressable>
          </View>
          {groupCustom&&<Field placeholder="Số người khác" value={groupSize} onChangeText={changeGroupSizeInput} keyboardType="number-pad" editable={!savingCompletion} style={isDesktopWeb?{maxWidth:200,marginBottom:6}:undefined}/>}
          </>}
          <Text style={{fontSize:isDesktopWeb?12:14,fontWeight:'700',color:colors.ink,marginTop:4,marginBottom:6}}>Ng&#432;&#7901;i thu</Text>
          <View style={{flexDirection:'row',flexWrap:'wrap',gap:isDesktopWeb?4:6,marginBottom:8}}>{(['S\u01A1n','Duy Anh','Duy'] as const).map(name=>{const selected=completionRecorder===name;const recorderColor=name==='Duy Anh'?colors.amount:name==='Duy'?colors.dangerButton:colors.successButton;return <Pressable key={name} accessibilityRole="button" accessibilityState={{selected,disabled:savingCompletion}} disabled={savingCompletion} onPress={()=>selectRecorder(name)} style={{paddingHorizontal:isDesktopWeb?9:12,paddingVertical:isDesktopWeb?6:8,borderRadius:9,backgroundColor:recorderColor,borderWidth:selected?2:0,borderColor:colors.ink,opacity:savingCompletion?0.5:1}}><Text style={{fontSize:isDesktopWeb?12:13,color:'#FFFFFF',fontWeight:selected?'800':'600'}}>{name}</Text></Pressable>;})}</View>
          <View style={isDesktopWeb?{flexDirection:'row',gap:8}:undefined}>
            <Field placeholder="Số tiền (k)" value={amount} onChangeText={setAmount} keyboardType="numeric" editable={!savingCompletion} style={isDesktopWeb?{flex:1,marginBottom:4}:undefined}/>
            <Field placeholder="Số bài" value={songCount} onChangeText={value=>{setSongCount(value);const count=Number(value.trim());if(Number.isInteger(count)&&quickTakeSongCount!==null&&quickTakeSongCount>count)setQuickTakeSongCount(null);}} keyboardType="number-pad" editable={!savingCompletion} style={isDesktopWeb?{flex:1,marginBottom:4}:undefined}/>
          </View>
          <Pressable accessibilityRole="checkbox" accessibilityState={{checked:quickTakeEnabled,disabled:savingCompletion}} disabled={savingCompletion} onPress={()=>{const enabled=!quickTakeEnabled;setQuickTakeEnabled(enabled);if(!enabled)setQuickTakeSongCount(null);}} style={{flexDirection:'row',alignItems:'center',alignSelf:'flex-start',gap:8,paddingVertical:7}}>
            <View style={{width:20,height:20,borderWidth:1.5,borderColor:quickTakeEnabled?colors.infoButton:colors.muted,borderRadius:4,backgroundColor:quickTakeEnabled?colors.infoButton:'transparent',alignItems:'center',justifyContent:'center'}}>{quickTakeEnabled&&<Text style={{color:colors.onInfo,fontSize:14,fontWeight:'800',lineHeight:17}}>✓</Text>}</View>
            <Text style={{color:colors.ink,fontWeight:'600'}}>Lấy nhanh</Text>
          </Pressable>
          {quickTakeEnabled&&(()=>{const count=Number(songCount.trim());const optionCount=Number.isSafeInteger(count)&&count>0?count:0;return optionCount>0?<View style={{flexDirection:'row',flexWrap:'wrap',gap:6,marginBottom:8}}>{Array.from({length:optionCount},(_,index)=>index+1).map(value=><Pressable key={value} accessibilityRole="button" accessibilityState={{selected:quickTakeSongCount===value,disabled:savingCompletion}} disabled={savingCompletion} onPress={()=>setQuickTakeSongCount(value)} style={{minWidth:38,alignItems:'center',paddingHorizontal:10,paddingVertical:7,borderRadius:8,backgroundColor:quickTakeSongCount===value?colors.infoButton:colors.secondary}}><Text style={{fontSize:13,color:quickTakeSongCount===value?colors.onInfo:colors.ink,fontWeight:quickTakeSongCount===value?'700':'400'}}>{value}</Text></Pressable>)}</View>:<Text style={{fontSize:12,color:colors.muted,marginBottom:8}}>Nhập số bài hợp lệ để chọn số bài lấy nhanh.</Text>;})()}
          <Field placeholder="Chú thích" value={notes} onChangeText={setNotes} multiline maxLength={500} editable={!savingCompletion} style={isDesktopWeb?{marginBottom:6}:undefined}/>
          <View style={isDesktopWeb?{flexDirection:'row',gap:8,marginTop:4}:undefined}>
            <Button danger title={savingCompletion?'Đang lưu…':'Thu xong'} onPress={()=>void finishRecording()} disabled={savingCompletion} style={isDesktopWeb?{flex:1,marginVertical:0}:undefined}/>
            <Button secondary title="Hủy" onPress={()=>setFinishing(null)} disabled={savingCompletion} style={isDesktopWeb?{flex:1,marginVertical:0}:undefined}/>
          </View>
            </View>
          </View>
        </Card>
      </KeyboardModalContent>
    </Modal>
    <Modal visible={!!cancelling} transparent animationType="fade" onRequestClose={()=>!savingCancellation&&setCancelling(null)}>
      <KeyboardModalContent active={!!cancelling} style={{flex:1,justifyContent:'center',padding:isDesktopWeb?16:24,backgroundColor:'#00000066'}}><Card style={isDesktopWeb?{width:"100%",maxWidth:480,alignSelf:"center",marginBottom:0}:undefined}><Text style={[s.title,{fontSize:22}]}>Khách hủy lịch</Text><Text style={s.subtitle}>{cancelling?.title}</Text><Field placeholder="Chú thích hủy" value={cancellationNotes} onChangeText={setCancellationNotes} multiline maxLength={500} editable={!savingCancellation}/><Text style={{textAlign:'right',color:colors.muted}}>{cancellationNotes.length}/500</Text><Button danger title={savingCancellation?'Đang lưu…':'Xác nhận hủy'} onPress={()=>void cancelEvent()} disabled={savingCancellation}/><Button secondary title="Quay lại" onPress={()=>setCancelling(null)} disabled={savingCancellation}/></Card></KeyboardModalContent>
    </Modal>
    <Modal visible={!!selectingRecording} transparent animationType="fade" onRequestClose={()=>!startingRecording&&setSelectingRecording(null)}>
      <View style={{flex:1,justifyContent:'center',padding:isDesktopWeb?16:24,backgroundColor:'#00000066'}}><Card style={isDesktopWeb?{width:"100%",maxWidth:440,alignSelf:"center",marginBottom:0}:undefined}><Text style={[s.title,{fontSize:22}]}>{selectingRecording?.status==='recording'?'Đổi người thu':'Bắt đầu thu'}</Text><Text style={s.subtitle}>{selectingRecording?.title}</Text><Text style={{fontSize:14,fontWeight:'700',color:colors.ink,marginTop:4,marginBottom:6}}>Người thu</Text>{(['Sơn','Duy Anh','Duy'] as const).filter(name=>name!==selectingRecording?.recordingBy).map(name=><Pressable key={name} accessibilityRole="button" disabled={startingRecording} onPress={()=>selectingRecording&&void beginRecording(selectingRecording,name)} style={{alignItems:'center',paddingVertical:isDesktopWeb?9:14,borderBottomWidth:1,borderBottomColor:colors.border,opacity:startingRecording?0.5:1}}><Text style={{color:colors.dangerText,fontSize:isDesktopWeb?15:18,fontWeight:'800'}}>{startingRecording?'Đang lưu…':name}</Text></Pressable>)}<Button secondary title="Hủy" onPress={()=>setSelectingRecording(null)} disabled={startingRecording}/></Card></View>
    </Modal>
  </></DesktopCompactProvider>;
});
EventActionModals.displayName='EventActionModals';

export default function ProjectHome() {
  const s=useAppStyles();
  const blurTarget=useAppBlurTarget('projects');
  const {colors,isDark}=useTheme();
  const tabBarHeight=useBottomTabBarHeight();
  const {projectId:routeProjectId}=useLocalSearchParams<{projectId?:string}>();
  const projectId=routeProjectId??COMMON_EVENTS_PROJECT_ID;
  const isCommonSchedule=projectId===COMMON_EVENTS_PROJECT_ID;
  const isWeb=Platform.OS==='web';
  const isFocused=useIsFocused();
  const {width:windowWidth}=useWindowDimensions();
  const isDesktopWeb=isWeb&&windowWidth>=1024;
  const {user}=useAuth();
  const [eventBuckets,setEventBuckets]=useState<Record<string,ProjectEvent[]>>({});
  const [eventCounts,setEventCounts]=useState<{total:number;remaining:number}|null>(null);
  const [ownerId,setOwnerId]=useState<string>();
  const [loaded,setLoaded]=useState(false);
  const [now,setNow]=useState(()=>Date.now());
  const [filterPickerDate,setFilterPickerDate]=useState(()=>instantToVietnamPickerDate(new Date()));
  const [filterMode,setFilterMode]=useState<'day'|'all'|'month'|'month-events'>('all');
  const [monthPickerDate,setMonthPickerDate]=useState(()=>instantToVietnamPickerDate(new Date()));
  const [scheduleDaysCount,setScheduleDaysCount]=useState(15);
  const [createFormDay,setCreateFormDay]=useState<number|null>(null);
  const [createSuccessDay,setCreateSuccessDay]=useState<number|null>(null);
  const [expandedEventId,setExpandedEventId]=useState<string|null>(null);
  const [refreshKey,setRefreshKey]=useState(0);
  const [listAtTop,setListAtTop]=useState(true);
  const [statusBusyEventId,setStatusBusyEventId]=useState<string>();
  const [deletingEvent,setDeletingEvent]=useState<ProjectEvent|null>(null);
  const [selectedEventIds,setSelectedEventIds]=useState<Set<string>>(()=>new Set());
  const [bulkDeleteIds,setBulkDeleteIds]=useState<string[]|null>(null);
  const [deletingBusy,setDeletingBusy]=useState(false);
  const [splittingBusy,setSplittingBusy]=useState(false);
  const actionModalsRef=useRef<EventActionModalHandle>(null);
  const scheduleTopButtonRef=useRef<ScheduleTopButtonHandle>(null);
  const createSuccessTimerRef=useRef<ReturnType<typeof setTimeout>|null>(null);
  const createSuccessScale=useMemo(()=>new Animated.Value(0.55),[]);
  const scheduleBlinkOpacity=useMemo(()=>new Animated.Value(1),[]);
  const statusPendingRef=useRef(false);
  const deletingEventRef=useRef(false);
  const longPressHandledRef=useRef(false);
  const eventRangesRef=useRef(new Map<string,EventRangeSubscription>());
  const scrollKey=`project-events:${projectId}`;
  const {setToolbar}=useAppHeaderToolbar();
  const {ref:listRef,onScroll,onScrollBeginDrag,onTouchStart,onTouchMove,onTouchEnd,commitScroll,onContentSizeChange,onLayout,showTop,scrollToTop}=useScrollMemory(scrollKey,loaded);
  const events=useMemo(()=>{
    const byId=new Map<string,ProjectEvent>();
    Object.values(eventBuckets).forEach(bucket=>bucket.forEach(event=>byId.set(event.id,event)));
    return [...byId.values()].sort((a,b)=>a.startsAt.toMillis()-b.startsAt.toMillis());
  },[eventBuckets]);
  const scheduleStartDay=vietnamDayNumber(new Date());
  const scheduleEndDay=vietnamDayNumber(vietnamPickerDateToInstant(vietnamPickerDateAfterMonths(2)))+1;

  const ensureEventRange=useCallback((startDay:number,endDay:number,retainData=false,clipToScheduleWindow=true)=>{
    if(clipToScheduleWindow){
      startDay=Math.max(startDay,scheduleStartDay);
      endDay=Math.min(endDay,scheduleEndDay);
    }
    if(endDay<=startDay)return;
    const ranges=eventRangesRef.current;
    const covering=[...ranges.entries()].find(([,range])=>range.startDay<=startDay&&range.endDay>=endDay);
    if(covering){
      covering[1].lastUsedAt=Date.now();
      covering[1].retainData=covering[1].retainData||retainData;
      return;
    }
    const key=`range:${startDay}:${endDay}`;
    if(ranges.has(key))return;
    const range:EventRangeSubscription={startDay,endDay,unsubscribe:()=>{},active:true,retainData,lastUsedAt:Date.now()};
    ranges.set(key,range);
    range.unsubscribe=subscribeEventsInRange(
      projectId,
      startOfVietnamDay(new Date(startDay*86400000)),
      startOfVietnamDay(new Date(endDay*86400000)),
      items=>{if(range.active){setEventBuckets(current=>({...current,[key]:items}));setLoaded(true);}},
      error=>{if(range.active){range.active=false;ranges.delete(key);console.info('Could not load schedule range.',error);setLoaded(true);}}
    );
    while(ranges.size>MAX_ACTIVE_EVENT_RANGES){
      const oldest=[...ranges.entries()].filter(([rangeKey])=>rangeKey!==key).sort((a,b)=>a[1].lastUsedAt-b[1].lastUsedAt)[0];
      if(!oldest)break;
      const [oldKey,oldRange]=oldest;
      oldRange.active=false;
      oldRange.unsubscribe();
      ranges.delete(oldKey);
      if(!oldRange.retainData)setEventBuckets(current=>{const next={...current};delete next[oldKey];return next;});
    }
  },[projectId,scheduleEndDay,scheduleStartDay]);

  useEffect(()=>{
    if(createSuccessDay===null)return;
    createSuccessScale.setValue(0.55);
    const animation=Animated.spring(createSuccessScale,{toValue:1,useNativeDriver:Platform.OS!=='web',speed:20,bounciness:12});
    animation.start();
    return()=>animation.stop();
  },[createSuccessDay,createSuccessScale]);
  useEffect(()=>()=>{
    if(createSuccessTimerRef.current)clearTimeout(createSuccessTimerRef.current);
  },[]);

  const onScheduleScroll=useCallback((event:NativeSyntheticEvent<NativeScrollEvent>)=>{
    scheduleTopButtonRef.current?.setVisible(event.nativeEvent.contentOffset.y>180);
  },[]);
  const onListScroll=useCallback((event:NativeSyntheticEvent<NativeScrollEvent>)=>{
    setListAtTop(event.nativeEvent.contentOffset.y<=0);
    onScroll(event);
    if(isCommonSchedule)onScheduleScroll(event);
  },[isCommonSchedule,onScheduleScroll,onScroll]);
  useEffect(()=>projectId===COMMON_EVENTS_PROJECT_ID?undefined:onSnapshot(doc(db,'projects',projectId),snapshot=>setOwnerId(snapshot.data()?.ownerId),error=>console.info('Chưa tải được dự án.',error)),[projectId]);
  const scheduleResetKey=`${projectId}|${filterMode}|${filterPickerDate.getTime()}`;
  const [prevScheduleResetKey,setPrevScheduleResetKey]=useState(scheduleResetKey);
  if(prevScheduleResetKey!==scheduleResetKey){
    setPrevScheduleResetKey(scheduleResetKey);
    setScheduleDaysCount(15);
    setCreateFormDay(null);
    setExpandedEventId(null);
    setSelectedEventIds(new Set());
  }
  const bucketsResetKey=`${projectId}|${refreshKey}`;
  const [prevBucketsResetKey,setPrevBucketsResetKey]=useState(bucketsResetKey);
  if(prevBucketsResetKey!==bucketsResetKey){
    setPrevBucketsResetKey(bucketsResetKey);
    setLoaded(false);
    setEventBuckets({});
    setEventCounts(null);
  }
  useEffect(()=>{
    const ranges=eventRangesRef.current;
    ranges.forEach(range=>{range.active=false;range.unsubscribe();});
    ranges.clear();
    if(!projectId)return;
    const firstDay=scheduleStartDay;
    ensureEventRange(firstDay,firstDay+15,true);
    const overdueThrough=startOfVietnamDay(new Date((firstDay+1)*86400000));
    const stopMultiDay=subscribeMultiDayEvents(projectId,startOfVietnamDay(new Date(firstDay*86400000)),items=>setEventBuckets(current=>({...current,multiDay:items})),error=>console.info('Could not load multi-day events.',error));
    const stopOverdue=subscribeOverdueEvents(projectId,overdueThrough,items=>setEventBuckets(current=>({...current,overdue:items})),error=>console.info('Could not load overdue events.',error));
    const stopPinned=isCommonSchedule?subscribePinnedEvents(COMMON_EVENTS_PROJECT_ID,items=>setEventBuckets(current=>({...current,pinned:items})),error=>console.info('Could not load active events.',error)):undefined;
    return()=>{
      stopMultiDay();
      stopOverdue();
      stopPinned?.();
      ranges.forEach(range=>{range.active=false;range.unsubscribe();});
      ranges.clear();
    };
  },[projectId,refreshKey,isCommonSchedule,ensureEventRange,scheduleStartDay]);
  useEffect(()=>{
    if(!projectId||!isFocused)return;
    let active=true;
    const timer=setTimeout(()=>{
      getEventCounts(projectId)
        .then(counts=>{if(active)setEventCounts(counts);})
        .catch(error=>console.info('Could not load event totals.',error));
    },350);
    return()=>{active=false;clearTimeout(timer);};
  },[eventBuckets,isFocused,projectId,refreshKey]);
  const nextTimeChangeAt=useMemo(()=>{
    let next:number|undefined;
    for(const event of events){
      if((event.status??'scheduled')!=='scheduled')continue;
      const boundary=isMultiDayEvent(event)?startOfVietnamDay(new Date(now)).getTime()+86400000:nextAppointmentColorChangeAt(event.startsAt.toDate(),now);
      if(boundary!==undefined&&(next===undefined||boundary<next))next=boundary;
    }
    return next;
  },[events,now]);
  useFocusEffect(useCallback(()=>{
    let timer:ReturnType<typeof setTimeout>|undefined;
    const updateTime=()=>setNow(Date.now());
    const syncTimer=(state=AppState.currentState)=>{
      if(timer){clearTimeout(timer);timer=undefined;}
      if(state==='active'){
        updateTime();
        if(nextTimeChangeAt!==undefined){
          const delay=Math.min(Math.max(0,nextTimeChangeAt-Date.now()+5),2_147_000_000);
          timer=setTimeout(updateTime,delay);
        }
      }
    };
    syncTimer();
    const appState=AppState.addEventListener('change',state=>syncTimer(state));
    return()=>{if(timer)clearTimeout(timer);appState.remove();};
  },[nextTimeChangeAt]));

  useFocusEffect(useCallback(()=>{
    const refresh=()=>setRefreshKey(key=>key+1);
    refresh();
    const appState=AppState.addEventListener('change',state=>{if(state==='active')refresh();});
    const onVisibility=()=>{if(document.visibilityState==='visible')refresh();};
    if(Platform.OS==='web')document.addEventListener('visibilitychange',onVisibility);
    return()=>{
      appState.remove();
      if(Platform.OS==='web')document.removeEventListener('visibilitychange',onVisibility);
    };
  },[]));

  const isOwner=isCommonSchedule||user?.uid===ownerId;
  const filterDate=useMemo(()=>vietnamPickerDateToInstant(filterPickerDate),[filterPickerDate]);
  const runEventStatus=useCallback(async(event:ProjectEvent,action:'not-arrived'|'restore')=>{
    if(statusPendingRef.current)return;
    statusPendingRef.current=true;
    setStatusBusyEventId(event.id);
    try{
      if(action==='restore')await restoreCancelledEvent(projectId,event.id,{title:event.title,startsAt:event.startsAt.toDate(),dateLabel:isMultiDayEvent(event)?eventDateLabel(event):undefined});
      else{
        await setEventStatus(projectId,event.id,'not-arrived');
        const phone=event.phoneNumber?.trim();
        if(Platform.OS==='web'){
          if(!isDesktopWeb&&phone)window.location.href=`tel:${phone.replace(/[^+0-9]/g,'')}`;
          else showAlert('Số điện thoại khách hàng',phone);
        }else if(phone)await Linking.openURL(`tel:${phone.replace(/[^+0-9]/g,'')}`);
      }
    }catch(error){Alert.alert(action==='restore'?'Chưa khôi phục được lịch':'Chưa cập nhật được lịch',error instanceof Error?error.message:'Hãy thử lại.');}
    finally{statusPendingRef.current=false;setStatusBusyEventId(undefined);}
  },[isDesktopWeb,projectId]);
  const buildScheduleActions=useCallback((event:ProjectEvent):ScheduleActionOption[]=>{
    const statusBusy=statusBusyEventId===event.id;
    const status=event.status??'scheduled';
    const options:ScheduleActionOption[]=[];
    if(isCommonSchedule&&isOwner&&!isMultiDayEvent(event)){
      if(status==='scheduled'&&!!event.phoneNumber?.trim())options.push({label:'Chưa tới',icon:'call-outline',color:colors.notArrived,disabled:statusBusy,onPress:()=>void runEventStatus(event,'not-arrived')});
      if(status==='scheduled'||status==='not-arrived')options.push({label:'Khách hủy',icon:'close-circle-outline',color:colors.mutedButtonText,disabled:statusBusy,onPress:()=>actionModalsRef.current?.openCancellation(event)});
      if(status==='cancelled')options.push({label:'Khách trở lại',icon:'refresh-outline',color:colors.successText,disabled:statusBusy,onPress:()=>void runEventStatus(event,'restore')});
      if(status==='recording'){
        options.push({label:'Khách hủy',icon:'close-circle-outline',color:colors.mutedButtonText,disabled:statusBusy,onPress:()=>actionModalsRef.current?.openCancellation(event)});
        options.push({label:'Đổi người thu',icon:'people-outline',color:colors.brand,disabled:statusBusy,onPress:()=>actionModalsRef.current?.openRecording(event)});
      }
    }
    if(isOwner)options.push({label:'Xóa lịch hẹn',icon:'trash-outline',color:colors.dangerText,disabled:statusBusy,onPress:()=>setDeletingEvent(event)});
    return options;
  },[colors,isCommonSchedule,isOwner,runEventStatus,statusBusyEventId]);
  async function confirmDeleteEvent(){
    if(!deletingEvent||deletingBusy||deletingEventRef.current)return;
    deletingEventRef.current=true;
    setDeletingBusy(true);
    try{
      await deleteEvent(projectId,deletingEvent.id);
      void cancelEventReminderLocally(projectId,deletingEvent.id).catch(error=>console.info('Bỏ qua lỗi đồng bộ nhắc cục bộ sau khi xóa lịch.',error));
      setDeletingEvent(null);
    }catch(error){Alert.alert('Chưa xóa được lịch',error instanceof Error?error.message:'Hãy thử lại.');}
    finally{deletingEventRef.current=false;setDeletingBusy(false);}
  }
  async function confirmDeleteSelectedEvents(){
    if(!bulkDeleteIds?.length||deletingBusy||deletingEventRef.current)return;
    deletingEventRef.current=true;
    setDeletingBusy(true);
    try{
      await Promise.all(bulkDeleteIds.map(eventId=>deleteEvent(projectId,eventId)));
      setBulkDeleteIds(null);
      setSelectedEventIds(new Set());
    }catch(error){Alert.alert('Chưa xóa được lịch',error instanceof Error?error.message:'Hãy thử lại.');}
    finally{deletingEventRef.current=false;setDeletingBusy(false);}
  }
  const today=vietnamDayNumber(new Date());
  const monthFirstDay=Date.UTC(monthPickerDate.getFullYear(),monthPickerDate.getMonth(),1)/86400000;
  const nextMonthFirstDay=Date.UTC(monthPickerDate.getFullYear(),monthPickerDate.getMonth()+1,1)/86400000;
  useEffect(()=>{
    if(filterMode==='month'||filterMode==='month-events'){
      const futureStartDay=Math.max(monthFirstDay,today);
      const futureEndDay=Math.min(nextMonthFirstDay,scheduleEndDay);
      if(futureStartDay<futureEndDay)ensureEventRange(futureStartDay,futureEndDay,false,false);
    }
    else if(filterMode==='day'){
      const selectedDay=vietnamDayNumber(filterDate);
      ensureEventRange(selectedDay,selectedDay+1);
    }else ensureEventRange(today,today+15,true);
  },[filterDate,filterMode,monthFirstDay,nextMonthFirstDay,ensureEventRange,today,scheduleEndDay]);
  const loadMoreScheduleDays=useCallback(()=>{
    const startDay=today+scheduleDaysCount;
    const endDay=Math.min(startDay+10,scheduleEndDay);
    if(startDay>=endDay)return;
    ensureEventRange(startDay,endDay,true);
    setScheduleDaysCount(current=>Math.min(current+10,scheduleEndDay-today));
  },[ensureEventRange,scheduleDaysCount,scheduleEndDay,today]);
  const monthStats=useMemo(()=>{
    const stats=new Map<number,{done:number;remaining:number}>();
    for(const event of events){
      const {first,last}=eventDayRange(event);
      const status=event.status??'scheduled';
      for(let day=first;day<=last&&day<scheduleEndDay;day++){
        if(day<today&&!isOverdueEvent(event,now))continue;
        const current=stats.get(day)??{done:0,remaining:0};
        stats.set(day,{done:current.done+(status==='completed'?1:0),remaining:current.remaining+(['scheduled','recording','not-arrived'].includes(status)?1:0)});
      }
    }
    return stats;
  },[events,today,now,scheduleEndDay]);
  const scopeEvents=useMemo(()=>events.filter(event=>{
    const {first,last}=eventDayRange(event);
    const overdue=isOverdueEvent(event,now);
    if(isMultiDayEvent(event)&&eventDeadline(event)<=now)return false;
    if(last<today&&!overdue)return false;
    if(first>=scheduleEndDay)return false;
    if(filterMode==='month'||filterMode==='month-events')return first<nextMonthFirstDay&&last>=monthFirstDay;
    if(filterMode==='day')return eventOccursOnDay(event,vietnamDayNumber(filterDate));
    return last>=today||overdue;
  }),[events,filterDate,filterMode,today,monthFirstDay,nextMonthFirstDay,scheduleEndDay,now]);
  const countEvents=filterMode==='all'?events:scopeEvents;
  const totalEventCount=filterMode==='all'?(eventCounts?.total??countEvents.length):countEvents.length;
  const remainingCount=filterMode==='all'?(eventCounts?.remaining??countEvents.filter(event=>['scheduled','recording','not-arrived'].includes(event.status??'scheduled')).length):countEvents.filter(event=>['scheduled','recording','not-arrived'].includes(event.status??'scheduled')).length;
  const selectedDayNumber=vietnamDayNumber(filterDate);
  const canCreateFromCurrentFilter=filterMode==='all'
    ||filterMode==='day'&&selectedDayNumber>=today&&selectedDayNumber<scheduleEndDay
    ||(filterMode==='month'||filterMode==='month-events')&&monthFirstDay<scheduleEndDay&&nextMonthFirstDay>today;
  const scheduleToolbarControls=useMemo(()=><View style={{width:'100%',height:isDesktopWeb?'100%':38,flexDirection:'row',alignItems:isDesktopWeb?'stretch':'center',gap:isDesktopWeb?6:8,minWidth:0}}>
    <View style={{flex:1,height:isDesktopWeb?'100%':36,flexDirection:'row',position:'relative',overflow:'hidden',borderRadius:isDesktopWeb?6:8,backgroundColor:'transparent'}}>
      <BlurView  blurTarget={Platform.OS==='android'?blurTarget:undefined} blurMethod={Platform.OS==='android'?'dimezisBlurView':'none'} intensity={Platform.OS==='android'?56:42} blurReductionFactor={Platform.OS==='android'?2:undefined} tint={isDark?'dark':'light'} style={[{pointerEvents: "none"}, {position:'absolute',top:0,left:0,right:0,bottom:0,borderRadius:isDesktopWeb?6:8,overflow:'hidden',backgroundColor:Platform.OS==='android'?(isDark?'rgba(24,32,45,0.30)':'rgba(255,255,255,0.30)'):(isDark?'rgba(24,32,45,0.48)':'rgba(255,255,255,0.48)')}]}/>
      <Pressable onPress={()=>{setFilterMode('all');if(!isCommonSchedule)requestAnimationFrame(scrollToTop);}} style={{flex:1,height:isDesktopWeb?'100%':undefined,alignSelf:isDesktopWeb?'auto':'center',alignItems:'center',justifyContent:'center',paddingHorizontal:isDesktopWeb?8:10,paddingVertical:isDesktopWeb?0:8,backgroundColor:filterMode==='all'?(Platform.OS==='android'?(isDark?'rgba(255,255,255,0.16)':'rgba(255,255,255,0.38)'):'#FFFFFF'):undefined,borderWidth:Platform.OS==='android'&&filterMode==='all'?StyleSheet.hairlineWidth:0,borderColor:isDark?'rgba(255,255,255,0.24)':'rgba(255,255,255,0.68)'}}><Text style={{fontSize:isDesktopWeb?9:11,fontWeight:'700',color:filterMode==='all'?(Platform.OS==='android'&&isDark?'#F8FAFC':'#1F2937'):colors.ink}}>Tất cả</Text></Pressable>
      <Pressable onPress={()=>{if(filterMode==='all')setMonthPickerDate(filterPickerDate);setFilterMode('month');}} style={{flex:1,height:isDesktopWeb?'100%':undefined,alignSelf:isDesktopWeb?'auto':'center',alignItems:'center',justifyContent:'center',paddingHorizontal:isDesktopWeb?8:10,paddingVertical:isDesktopWeb?0:8,backgroundColor:filterMode==='all'?undefined:(Platform.OS==='android'?(isDark?'rgba(255,255,255,0.16)':'rgba(255,255,255,0.38)'):'#FFFFFF'),borderWidth:Platform.OS==='android'&&filterMode!=='all'?StyleSheet.hairlineWidth:0,borderColor:isDark?'rgba(255,255,255,0.24)':'rgba(255,255,255,0.68)'}}><Text style={{fontSize:isDesktopWeb?9:11,fontWeight:'700',color:filterMode==='all'?colors.ink:(Platform.OS==='android'&&isDark?'#F8FAFC':'#1F2937')}}>Tháng</Text></Pressable>
      <View  style={[{pointerEvents: "none"}, {position:'absolute',top:0,left:0,right:0,bottom:0,borderRadius:isDesktopWeb?6:8,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.border,zIndex:5}]}/>
    </View>
    <View style={{alignSelf:'center',flexDirection:'row',width:isDesktopWeb?37:46,height:isDesktopWeb?18:23,overflow:'hidden',borderRadius:isDesktopWeb?4:5}}><View style={{width:isDesktopWeb?18:23,alignItems:'center',justifyContent:'center',backgroundColor:colors.successButton}}><Text style={{fontSize:isDesktopWeb?9:11,color:'#FFFFFF',fontWeight:'800'}}>{totalEventCount}</Text></View><View style={{width:isDesktopWeb?19:23,alignItems:'center',justifyContent:'center',backgroundColor:colors.dangerButton}}><Text style={{fontSize:isDesktopWeb?9:11,color:'#FFFFFF',fontWeight:'800'}}>{remainingCount}</Text></View></View>
    <Pressable accessibilityRole="button" accessibilityLabel="Tạo lịch hẹn" disabled={!canCreateFromCurrentFilter} onPress={()=>router.navigate('/(app)/schedule/events/new')} style={({pressed})=>[{alignSelf:'center',width:30,height:30,borderRadius:10,alignItems:'center',justifyContent:'center',backgroundColor:colors.dangerButton,opacity:canCreateFromCurrentFilter?1:0.4},pressed&&canCreateFromCurrentFilter&&{opacity:0.8}]}><Ionicons name="add" size={22} color="#FFFFFF"/></Pressable>
  </View>,[blurTarget,canCreateFromCurrentFilter,colors.border,colors.dangerButton,colors.ink,colors.successButton,filterMode,filterPickerDate,isCommonSchedule,isDark,isDesktopWeb,remainingCount,scrollToTop,totalEventCount]);
  useEffect(()=>{if(isFocused)setToolbar('schedule',scheduleToolbarControls);},[isFocused,scheduleToolbarControls,setToolbar]);
  useEffect(()=>{if(!isFocused)return;return()=>setToolbar('schedule',null);},[isFocused,setToolbar]);
  const visibleEvents=useMemo(()=>scopeEvents.filter(event=>event.status!=='completed').sort((a,b)=>a.startsAt.toMillis()-b.startsAt.toMillis()),[scopeEvents]);
  const selectedEvents=useMemo(()=>visibleEvents.filter(event=>selectedEventIds.has(event.id)),[visibleEvents,selectedEventIds]);
  const toggleEventSelection=useCallback((eventId:string)=>{
    setSelectedEventIds(current=>{
      const next=new Set(current);
      if(next.has(eventId))next.delete(eventId);else next.add(eventId);
      return next;
    });
  },[]);
  const splitSelectedEvents=useCallback(async()=>{
    if(!user||!selectedEvents.length||splittingBusy)return;
    setSplittingBusy(true);
    try{
      const startsAt=new Date();
      await Promise.all(selectedEvents.map(event=>createEvent(projectId,user.uid,{title:event.title,phoneNumber:event.phoneNumber,startsAt,description:event.description,type:event.type})));
      const count=selectedEvents.length;
      setSelectedEventIds(new Set());
      setExpandedEventId(null);
      showAlert('Đã chia lịch',`Đã tạo ${count} lịch hẹn mới với thời gian hiện tại.`);
    }catch(error){showAlert('Chưa chia được lịch',error instanceof Error?error.message:'Hãy thử lại.');}
    finally{setSplittingBusy(false);}
  },[projectId,selectedEvents,splittingBusy,user]);
  const overdueEvents=useMemo(()=>events.filter(event=>isOverdueEvent(event,now)),[events,now]);
  const hasBlinkingEvents=overdueEvents.length>0;
  useFocusEffect(useCallback(()=>{
    if(!hasBlinkingEvents){scheduleBlinkOpacity.stopAnimation();scheduleBlinkOpacity.setValue(1);return;}
    scheduleBlinkOpacity.setValue(1);
    const animation=Animated.loop(Animated.sequence([
      Animated.timing(scheduleBlinkOpacity,{toValue:0.2,duration:220,useNativeDriver:Platform.OS!=='web',isInteraction:false}),
      Animated.timing(scheduleBlinkOpacity,{toValue:1,duration:220,useNativeDriver:Platform.OS!=='web',isInteraction:false}),
    ]));
    animation.start();
    return()=>{animation.stop();scheduleBlinkOpacity.setValue(1);};
  },[hasBlinkingEvents,scheduleBlinkOpacity]));
  const pinnedScheduleEvents=useMemo(()=>{
    const pinnedById=new Map<string,ProjectEvent>();
    for(const event of [...(eventBuckets.pinned??[]).filter(item=>item.status==='not-arrived'&&!isMultiDayEvent(item)),...events.filter(item=>isOverdueEvent(item,now)),...scopeEvents.filter(item=>isMultiDayEvent(item)&&!['completed','cancelled'].includes(item.status??'scheduled'))]){
      const day=vietnamDayNumber(event.startsAt.toDate());
      if((isMultiDayEvent(event)?eventDeadline(event)<=now:day<today&&!isOverdueEvent(event,now))||day>=scheduleEndDay)continue;
      pinnedById.set(event.id,event);
    }
    return [...pinnedById.values()].sort((a,b)=>{
      const priorityA=isOverdueEvent(a,now)?0:1;
      const priorityB=isOverdueEvent(b,now)?0:1;
      return priorityA-priorityB||a.startsAt.toMillis()-b.startsAt.toMillis();
    });
  },[eventBuckets.pinned,events,scopeEvents,now,today,scheduleEndDay]);
  const pinnedScheduleEventIds=useMemo(()=>new Set(pinnedScheduleEvents.map(event=>event.id)),[pinnedScheduleEvents]);
  const eventSections=useMemo(()=>{
    const addToDays=(groups:Map<number,ProjectEvent[]>,event:ProjectEvent)=>{
      if(isMultiDayEvent(event))return;
      const {first,last}=eventDayRange(event);
      const from=filterMode==='month-events'?monthFirstDay:filterMode==='day'?vietnamDayNumber(filterDate):today;
      const through=filterMode==='month-events'?nextMonthFirstDay-1:filterMode==='day'?from:scheduleEndDay-1;
      for(let day=Math.max(first,from);day<=Math.min(last,through);day++)groups.set(day,[...(groups.get(day)??[]),event]);
    };
    if(filterMode==='month-events'){
      const pinnedEvents=isCommonSchedule?pinnedScheduleEvents:[...pinnedScheduleEvents.filter(isMultiDayEvent),...overdueEvents,...visibleEvents.filter(event=>event.status==='not-arrived'&&!isMultiDayEvent(event))].sort((a,b)=>{
        const priorityA=isOverdueEvent(a,now)?0:1;
        const priorityB=isOverdueEvent(b,now)?0:1;
        return priorityA-priorityB||a.startsAt.toMillis()-b.startsAt.toMillis();
      });
      const pinnedIds=new Set(pinnedEvents.map(event=>event.id));
      const byDay=new Map<number,ProjectEvent[]>();
      for(const event of visibleEvents){
        if(isMultiDayEvent(event))continue;
        if(pinnedIds.has(event.id))continue;
        addToDays(byDay,event);
      }
      const daysInMonth=new Date(monthPickerDate.getFullYear(),monthPickerDate.getMonth()+1,0).getDate();
      const sections:ScheduleSection[]=[];
      for(let index=0;index<daysInMonth;index++){
        const dayNumber=monthFirstDay+index;
        const dayEvents=byDay.get(dayNumber)??[];
        if(dayNumber>=scheduleEndDay)continue;
        if(dayNumber<today&&!dayEvents.some(event=>isOverdueEvent(event,now)))continue;
        const data:ScheduleListItem[]=[];
        if(dayNumber>=today&&isCommonSchedule&&createFormDay===dayNumber)data.push({kind:'form',dayNumber});
        data.push(...dayEvents);
        if(data.length===0)data.push({kind:'empty',dayNumber});
        sections.push({title:formatSectionDate(new Date(dayNumber*86400000)),dayNumber,data});
      }
      return [
        ...(pinnedEvents.length?[{title:'Ưu tiên',data:pinnedEvents}]:[]),
        ...sections,
      ];
    }
    if(isCommonSchedule&&(filterMode==='all'||filterMode==='day')){
      const byDay=new Map<number,ProjectEvent[]>();
      for(const event of visibleEvents){
        if(isMultiDayEvent(event))continue;
        if(pinnedScheduleEventIds.has(event.id))continue;
        addToDays(byDay,event);
      }
      const firstDay=filterMode==='all'?today:vietnamDayNumber(filterDate);
      const dayCount=filterMode==='all'?scheduleDaysCount:1;
      const daySections:ScheduleSection[]=[];
      for(let index=0;index<dayCount;index++){
        const dayNumber=firstDay+index;
        if(dayNumber>=scheduleEndDay)continue;
        const dayEvents=byDay.get(dayNumber)??[];
        if(dayNumber<today&&!dayEvents.length)continue;
        const data:ScheduleListItem[]=[];
        if(dayNumber>=today&&createFormDay===dayNumber)data.push({kind:'form',dayNumber});
        data.push(...dayEvents);
        if(data.length===0&&dayNumber>=today)data.push({kind:'empty',dayNumber});
        if(data.length)daySections.push({title:formatSectionDate(new Date(dayNumber*86400000)),dayNumber,data});
      }
      return [...(pinnedScheduleEvents.length?[{title:'Ưu tiên',data:pinnedScheduleEvents}]:[]),...daySections];
    }
    const pinnedEvents=isCommonSchedule?pinnedScheduleEvents:[...pinnedScheduleEvents.filter(isMultiDayEvent),...overdueEvents,...visibleEvents.filter(event=>event.status==='not-arrived'&&!isMultiDayEvent(event))].sort((a,b)=>{
      const priorityA=isOverdueEvent(a,now)?0:1;
      const priorityB=isOverdueEvent(b,now)?0:1;
      return priorityA-priorityB||a.startsAt.toMillis()-b.startsAt.toMillis();
    });
    const pinnedIds=new Set([...pinnedScheduleEventIds,...pinnedEvents.map(event=>event.id)]);
    const groups=new Map<number,ProjectEvent[]>();
    for(const event of visibleEvents){
        if(isMultiDayEvent(event))continue;
      if(pinnedIds.has(event.id))continue;
      addToDays(groups,event);
    }
    return [
      ...(pinnedEvents.length?[{title:'Ưu tiên',data:pinnedEvents}]:[]),
      ...[...groups.entries()].map(([dayNumber,data])=>({title:formatSectionDate(new Date(dayNumber*86400000)),dayNumber,data})),
    ];
  },[createFormDay,filterDate,filterMode,isCommonSchedule,monthFirstDay,nextMonthFirstDay,monthPickerDate,overdueEvents,pinnedScheduleEventIds,pinnedScheduleEvents,scheduleDaysCount,today,visibleEvents,now,scheduleEndDay]);
  const webEventSections=useMemo(()=>eventSections.map(section=>{
    const data:ScheduleListItem[]=[];
    let eventGroup:ProjectEvent[]=[];
    const flushEvents=()=>{if(eventGroup.length){data.push(eventGroup);eventGroup=[];}};
    for(const item of section.data){
      if(isScheduleControl(item)){flushEvents();data.push(item);}
      else if(Array.isArray(item)){flushEvents();data.push(item);}
      else if(item.id===expandedEventId){flushEvents();data.push(item);}
      else eventGroup.push(item);
    }
    flushEvents();
    return {...section,data};
  }),[eventSections,expandedEventId]);
  const listSections:ScheduleSection[]=isWeb?webEventSections:eventSections;
  const hasListSectionsRef=useRef(listSections.length>0);
  useEffect(()=>{hasListSectionsRef.current=listSections.length>0;},[listSections]);
  const scrollScheduleToTop=useCallback(()=>{
    const list=listRef.current as (SectionList<ScheduleListItem>&{scrollToOffset?:(params:{offset:number;animated:boolean})=>void})|null;
    if(list?.scrollToOffset)list.scrollToOffset({offset:0,animated:true});
    else if(list&&hasListSectionsRef.current)list.scrollToLocation({sectionIndex:0,itemIndex:0,viewPosition:0,animated:true});
    scheduleTopButtonRef.current?.setVisible(false);
  },[listRef]);
  useEffect(()=>{
    if(!isCommonSchedule)return;
    const frame=requestAnimationFrame(scrollScheduleToTop);
    return()=>cancelAnimationFrame(frame);
  },[isCommonSchedule,filterMode,filterPickerDate,scrollScheduleToTop]);
  const renderEventItem=useCallback((item:ProjectEvent,selectionMode:boolean,selected:boolean,dayNumber?:number)=>{
    const multiDay=isMultiDayEvent(item);
    const startsAt=item.startsAt.toDate();
    const isPast=eventDeadline(item)<now;
    const isRecording=item.status==='recording';
    const isCancelled=item.status==='cancelled';
    const isNotArrived=item.status==='not-arrived';
    const isBlinking=isPast&&!isRecording&&!isCancelled&&!isNotArrived;
    const isFaded=isCancelled;
    const label=isCommonSchedule?statusLabel[item.status ?? 'scheduled']:undefined;
    const wasEdited=!!item.scheduleEditHistory?.length;
    const dateColor=isCancelled?colors.muted:isNotArrived?colors.notArrived:isRecording?colors.successText:isPast?colors.dangerText:multiDay?colors.brand:appointmentTimeColor(startsAt,now);
    const stripeStyle=multiDay?{}:{borderLeftWidth:5,borderLeftColor:dateColor,borderTopLeftRadius:18,borderBottomLeftRadius:18};
    const statusBorder=isRecording?{borderWidth:1,borderColor:colors.successText}:isNotArrived?{borderWidth:1,borderColor:colors.notArrived}:isPast?{borderWidth:1,borderColor:colors.danger}:{};
    const expanded=expandedEventId===item.id;
    const canEdit=isOwner&&(item.status??'scheduled')==='scheduled';
    const editMode=expanded&&canEdit;
    const closeEditor=()=>setExpandedEventId(null);
    const actionOptions=expanded&&isOwner?buildScheduleActions(item):[];
    const customerCancelAction=actionOptions.find(option=>option.label==='Khách hủy');
    const deleteAction=actionOptions.find(option=>option.label==='Xóa lịch hẹn');
    const showCompletionButton=!multiDay&&!selectionMode&&isOwner&&!editMode&&((item.status??'scheduled')==='scheduled'||item.status==='recording');
    const scheduleShadowStyle=Platform.OS==='web'?{boxShadow:'0 4px 14px rgba(71,85,105,0.12)'}:{shadowColor:'#475569',shadowOffset:{width:0,height:3},shadowOpacity:.1,shadowRadius:9,elevation:3};
    const outerStyle={position:'relative' as const,width:editMode?'100%' as const:undefined,maxWidth:multiDay||editMode&&Platform.OS==='web'?'100%' as const:undefined,borderRadius:18,overflow:'visible' as const,marginBottom:isCancelled?4:8,...scheduleShadowStyle};
    const cardFrameStyle={borderRadius:18,overflow:'hidden' as const,...(multiDay&&!editMode?{}:statusBorder),...stripeStyle,...(selected&&(!multiDay||editMode)?{borderWidth:2,borderColor:colors.brand,borderLeftWidth:5,borderLeftColor:colors.brand}:{})};
    const cardStatusContent=<View style={{alignItems:'flex-end',gap:4,flexShrink:0,paddingTop:2,paddingRight:2}}>
      {isPast&&!isCancelled&&!isRecording&&!isNotArrived&&<OverdueLabel opacity={scheduleBlinkOpacity}/>}
      {wasEdited&&!editMode&&<Text style={{fontSize:11,lineHeight:15,fontWeight:'800',color:colors.dangerText,flexShrink:0}}>Đã sửa</Text>}
      {!!label&&<View style={{flexDirection:'row',alignItems:'center',gap:5}}>{isRecording&&<StatusIndicator color={colors.successText}/>}{isNotArrived&&<StatusIndicator color={colors.notArrived}/>}<Text style={{fontWeight:'800',color:statusColor(colors,item.status??'scheduled'),lineHeight:16,flexShrink:0}}>{label}</Text></View>}
    </View>;
    return <View style={outerStyle}>
      <View style={cardFrameStyle}>
        <Card style={isFaded?{padding:6,paddingRight:showCompletionButton?50:6,marginBottom:0,borderRadius:18}:{padding:multiDay&&!editMode?0:8,paddingRight:showCompletionButton?52:multiDay&&!editMode?0:8,marginBottom:0,borderRadius:18}}>
          <View style={{flexDirection:'row',alignItems:'center',gap:8}}><View style={{flex:1,minWidth:0}}>
          <ScheduleCardPressSurface selectionMode={selectionMode} selected={selected} onPress={editMode?undefined:()=>{
            if(longPressHandledRef.current){longPressHandledRef.current=false;return;}
            if(selectionMode)toggleEventSelection(item.id);
            else if(isOwner){setCreateFormDay(null);setExpandedEventId(current=>current===item.id?null:item.id);}
          }} onPressIn={editMode?undefined:()=>{longPressHandledRef.current=false;}} onLongPress={editMode?undefined:isOwner?()=>{longPressHandledRef.current=true;setExpandedEventId(null);toggleEventSelection(item.id);}:undefined} style={{borderRadius:12}}>
            {editMode
              ? <InlineEventEditForm key={item.id} projectId={projectId} event={item} titleColor={isBlinking?'#DC2626':dateColor} statusContent={cardStatusContent} onCancel={closeEditor} onUpdated={closeEditor} customerCancelAction={customerCancelAction} deleteAction={deleteAction?{...deleteAction,disabled:deleteAction.disabled||deletingBusy}:undefined}/>
              : <>
                {multiDay?<><EventJourney title={item.title} startsAt={startsAt} endsAt={item.endsAt!.toDate()} status={item.status} now={now} displayDay={dayNumber} compact/>{!!item.phoneNumber&&<Text style={{color:colors.muted,fontSize:12,marginTop:5}}>{item.phoneNumber}</Text>}{cardStatusContent}</>:<View style={{flexDirection:'row',alignItems:'flex-start',gap:8}}>
                  <View style={{flex:1}}>
                    <View style={{flexDirection:'row',alignItems:'stretch',gap:8}}>
                      {canEdit&&!selectionMode
                        ? <Text style={{flex:1,minWidth:0,fontSize:16,fontWeight:'800',color:isBlinking?'#DC2626':dateColor,textAlignVertical:'center'}}>{formatVietnamTime(startsAt)} | {item.title}{item.phoneNumber?.trim()?` | ${item.phoneNumber.trim()}`:''}</Text>
                        : <Text style={{flex:1,minWidth:0,fontSize:16,fontWeight:'800',color:isBlinking?'#DC2626':dateColor,opacity:isBlinking?scheduleBlinkOpacity:isFaded?0.45:1,textAlignVertical:'center'}}>
                            {(isRecording||isNotArrived)?formatVietnamDate(startsAt)+' | ':''}{formatVietnamTime(startsAt)} | {item.title}{item.status==='completed'&&item.type?' | '+EVENT_LABELS[item.type]+(item.type==='group'&&item.groupSize?`(${item.groupSize})`:''):''}{item.phoneNumber?.trim()?' | '+item.phoneNumber.trim():''}
                          </Text>}
                      {cardStatusContent}
                    </View>
                    {!!item.description?.trim()&&<View style={{position:'relative',overflow:'hidden',borderWidth:1,borderColor:colors.border,borderRadius:8,backgroundColor:'transparent',padding:6,marginTop:5,marginBottom:3}}>
                      {!!item.description?.trim()&&<BlurView blurTarget={Platform.OS==='android'?blurTarget:undefined} blurMethod={Platform.OS==='android'?'dimezisBlurView':'none'} intensity={Platform.OS==='android'?56:42} blurReductionFactor={Platform.OS==='android'?2:undefined} tint={isDark?'dark':'light'} style={[{pointerEvents:'none'},{position:'absolute',top:0,left:0,right:0,bottom:0,borderRadius:8,overflow:'hidden',backgroundColor:colorWithOpacity(colors.description,Platform.OS==='android'?0.30:0.48)}]}/>}
                      <Text style={{position:'relative',fontSize:13,color:colors.descriptionText}}>{item.description}</Text>
                    </View>}
                  </View>
                </View>
                }
                {multiDay&&!!item.description?.trim()&&<Text style={{fontSize:13,color:colors.descriptionText,marginTop:6}}>{item.description}</Text>}
                {isCommonSchedule&&isRecording&&!!item.recordingBy&&<View style={{alignItems:'center',marginTop:4}}><Text style={{color:colors.dangerText,fontSize:13,fontWeight:'800'}}>{item.recordingBy}</Text></View>}
                {isCommonSchedule&&isCancelled&&!!item.cancellationNotes&&<Text style={{color:colors.dangerText,fontWeight:'700',marginBottom:6}}>Chú thích hủy: {item.cancellationNotes}</Text>}
              </>}
          </ScheduleCardPressSurface></View></View>
          {!editMode&&actionOptions.length>0&&<View style={{flexDirection:'row',flexWrap:'wrap',gap:7,marginTop:10,paddingTop:9,borderTopWidth:1,borderTopColor:colors.border}}>
            {actionOptions.map(option=><Pressable key={option.label} accessibilityRole="button" accessibilityLabel={option.label} disabled={option.disabled||(deletingBusy&&option.label==='Xóa lịch hẹn')} onPress={option.onPress} style={({pressed})=>[{flexDirection:'row',alignItems:'center',gap:6,paddingHorizontal:11,paddingVertical:8,borderRadius:9,backgroundColor:colors.secondary,opacity:option.disabled||(deletingBusy&&option.label==='Xóa lịch hẹn')?0.45:1},pressed&&!option.disabled&&{opacity:0.75}]}><Ionicons name={option.icon} size={17} color={option.color}/>{option.label!=='Khách hủy'&&option.label!=='Xóa lịch hẹn'&&<Text style={{fontSize:13,fontWeight:'800',color:option.color}}>{option.label}</Text>}</Pressable>)}
          </View>}
        </Card>
      </View>
      {showCompletionButton&&<Pressable accessibilityRole="button" accessibilityLabel="Thu xong" disabled={deletingBusy} onPress={()=>actionModalsRef.current?.openCompletion(item)} style={({pressed})=>[{position:'absolute',top:0,right:0,bottom:0,width:44,alignItems:'center',justifyContent:'center',borderTopRightRadius:18,borderBottomRightRadius:18,backgroundColor:colors.successButton,opacity:deletingBusy?0.45:1},pressed&&!deletingBusy&&{opacity:0.75}]}><Ionicons name="checkmark-done-outline" size={18} color="#FFFFFF"/></Pressable>}
      {selected&&<View style={[{pointerEvents:'none'},{position:'absolute',top:8,right:8,borderRadius:12,backgroundColor:colors.card}]}><Ionicons name="checkmark-circle" size={24} color={colors.brand}/></View>}
      {(!multiDay||editMode)&&!isDark&&!isOverdueEvent(item,now)&&<View style={[{pointerEvents:'none'},{position:'absolute',top:0,left:0,right:0,bottom:0,borderWidth:StyleSheet.hairlineWidth,borderColor:'#000000',borderRadius:18}]}/>}
    </View>;
  },[blurTarget,buildScheduleActions,colors,deletingBusy,expandedEventId,isCommonSchedule,isOwner,isDark,now,projectId,scheduleBlinkOpacity,setCreateFormDay,setExpandedEventId,toggleEventSelection]);
  const resetPage=useCallback(()=>{
    setFilterMode('all');
    setFilterPickerDate(instantToVietnamPickerDate(new Date()));
    setScheduleDaysCount(15);
    setCreateFormDay(null);
    setExpandedEventId(null);
    setListAtTop(true);
    setRefreshKey(current=>current+1);
    requestAnimationFrame(scrollToTop);
  },[scrollToTop]);
  const {refreshControl,webPullHandlers,refreshing,pullDistance}=usePullToRefresh(resetPage,listAtTop);
  const selectionMode=selectedEvents.length>0;
  const renderScheduleItem=useCallback(({item,section}:{item:ScheduleListItem;section:{data:readonly ScheduleListItem[];dayNumber?:number}})=>{
    if(Array.isArray(item))return <View style={{width:'100%',minWidth:0,flexDirection:'row',flexWrap:'wrap',gap:8}}>{item.map(event=><View key={event.id} style={{width:WEB_EVENT_CARD_WIDTH,maxWidth:'100%',flexGrow:0,flexShrink:1}}><MemoScheduleEvent item={event} renderEventItem={renderEventItem} selectionMode={selectionMode} selected={selectedEventIds.has(event.id)} dayNumber={section.dayNumber}/></View>)}</View>;
    if(isScheduleControl(item)){
      if(item.kind==='form')return <InlineEventCreateForm key={`form-${item.dayNumber}`} projectId={projectId} dayNumber={item.dayNumber} onCancel={()=>setCreateFormDay(null)} onCreated={()=>{
        setCreateFormDay(null);
        setCreateSuccessDay(item.dayNumber);
        if(createSuccessTimerRef.current)clearTimeout(createSuccessTimerRef.current);
        createSuccessTimerRef.current=setTimeout(()=>{
          setCreateSuccessDay(current=>current===item.dayNumber?null:current);
          createSuccessTimerRef.current=null;
        },1800);
      }}/>;
      return <View style={{height:6}}/>;
    }
    if(isWeb&&item.id===expandedEventId)return <View style={{width:Math.min(440,Math.max(300,windowWidth-48)),maxWidth:'100%'}}><MemoScheduleEvent item={item} renderEventItem={renderEventItem} selectionMode={selectionMode} selected={selectedEventIds.has(item.id)} dayNumber={section.dayNumber}/></View>;
    return <MemoScheduleEvent item={item} renderEventItem={renderEventItem} selectionMode={selectionMode} selected={selectedEventIds.has(item.id)} dayNumber={section.dayNumber}/>;
  },[createSuccessTimerRef,expandedEventId,isWeb,projectId,renderEventItem,selectedEventIds,selectionMode,setCreateFormDay,setCreateSuccessDay,windowWidth]);

  return <View style={s.page}>
    {isOwner&&selectedEvents.length>0&&<View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8,paddingHorizontal:10,paddingVertical:7,marginBottom:6,borderRadius:10,backgroundColor:colors.secondary}}>
      <Text style={{flex:1,fontWeight:'700',color:colors.ink}}>{selectedEvents.length} lịch hẹn được chọn</Text>
      <View style={{flexDirection:'row',alignItems:'center',gap:8}}>
        <Pressable accessibilityRole="button" onPress={()=>setSelectedEventIds(new Set())} style={{paddingHorizontal:10,paddingVertical:7}}><Text style={{fontWeight:'700',color:colors.brand}}>Hủy</Text></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Chia lịch" disabled={splittingBusy} onPress={()=>void splitSelectedEvents()} style={{paddingHorizontal:12,paddingVertical:7,borderRadius:8,backgroundColor:colors.brand,opacity:splittingBusy?0.55:1}}><Text style={{fontWeight:'700',color:'#FFFFFF'}}>{splittingBusy?'Đang chia…':'Chia lịch'}</Text></Pressable>
        <Pressable accessibilityRole="button" onPress={()=>setBulkDeleteIds(selectedEvents.map(event=>event.id))} style={{paddingHorizontal:12,paddingVertical:7,borderRadius:8,backgroundColor:colors.dangerButton}}><Text style={{fontWeight:'700',color:'#FFFFFF'}}>Xóa ({selectedEvents.length})</Text></Pressable>
      </View>
    </View>}
    <View style={{flex:1,minHeight:0}} {...webPullHandlers}>
      {filterMode==='month'&&pinnedScheduleEvents.length>0&&<Text style={{fontSize:12,fontWeight:'800',color:colors.brand,marginBottom:6}}>Ưu tiên</Text>}
      {filterMode==='month'&&pinnedScheduleEvents.slice(0,2).map(event=><View key={event.id}><MemoScheduleEvent item={event} renderEventItem={renderEventItem} selectionMode={selectionMode} selected={selectedEventIds.has(event.id)}/></View>)}
      {filterMode==='month'&&pinnedScheduleEvents.length>2&&<Pressable accessibilityRole="button" onPress={()=>setFilterMode('all')} style={{paddingVertical:8}}><Text style={{color:colors.brand,fontSize:12,fontWeight:'700'}}>Xem tất cả {pinnedScheduleEvents.length} lịch ưu tiên</Text></Pressable>}
      {Platform.OS==='web'&&(refreshing||pullDistance>0)&&<View  style={[{pointerEvents: "none"}, {position:'absolute',top:0,left:0,right:0,alignItems:'center',paddingVertical:8,zIndex:10}]}>{refreshing?<ActivityIndicator color={colors.brand}/>:<Text style={{color:colors.muted,fontSize:12}}>{pullDistance>60?'Thả để tải lại':'Kéo xuống để tải lại'}</Text>}</View>}
      {filterMode==='month'?<View style={{flex:1,paddingBottom:getTabBarContentBottomPadding(tabBarHeight,isDesktopWeb)}}><MonthGrid month={monthPickerDate} selectedDay={filterPickerDate} stats={monthStats} rangeEvents={scopeEvents.filter(isMultiDayEvent)} onChangeMonth={setMonthPickerDate} onSelectDay={nextDate=>{setFilterPickerDate(nextDate);setFilterMode('day');}} onViewMonth={()=>setFilterMode('month-events')}/></View>:<SectionList<ScheduleListItem>
      style={{flex:1}}
      ref={listRef as React.RefObject<SectionList<ScheduleListItem>>}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{paddingBottom:getTabBarContentBottomPadding(tabBarHeight,isDesktopWeb)}}
      onScroll={onListScroll}
      onScrollBeginDrag={onScrollBeginDrag}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={onTouchEnd}
      onScrollEndDrag={commitScroll}
      onMomentumScrollEnd={commitScroll}
      onContentSizeChange={isCommonSchedule?undefined:onContentSizeChange}
      onLayout={isCommonSchedule?undefined:onLayout}
      scrollEventThrottle={16}
      initialNumToRender={Platform.OS==='web'?100:10}
      windowSize={Platform.OS==='web'?21:9}
      refreshControl={refreshControl}
      ListHeaderComponent={filterMode==='month-events'?<View style={{alignItems:'center',paddingTop:8,paddingBottom:12}}><Text style={{fontSize:16,fontWeight:'800',color:colors.ink,textTransform:'capitalize'}}>{monthPickerDate.toLocaleDateString('vi-VN',{month:'long',year:'numeric'})}</Text></View>:null}
      stickySectionHeadersEnabled
      ListFooterComponent={filterMode==='all'&&today+scheduleDaysCount<scheduleEndDay?<View style={{paddingBottom:12}}><Pressable accessibilityRole="button" onPress={loadMoreScheduleDays} style={{alignSelf:'center',paddingHorizontal:16,paddingVertical:10,marginTop:4,marginBottom:12,borderRadius:8,backgroundColor:colors.secondary}}><Text style={{fontSize:13,fontWeight:'700',color:colors.brand}}>Tải thêm 10 ngày</Text></Pressable></View>:null}
      ListEmptyComponent={<View style={{alignItems:'center',gap:8,paddingVertical:24}}><Text style={{fontSize:44}}>🗓️</Text><Text style={s.subtitle}>{loaded?'Chưa có lịch hẹn.':'Đang tải lịch hẹn…'}</Text>{loaded&&isOwner&&!isCommonSchedule&&canCreateFromCurrentFilter&&<Button compact secondary title="+ Tạo lịch hẹn" onPress={()=>router.navigate(`/(app)/projects/${projectId}/events/new`)}/>}</View>}
      sections={listSections}
      keyExtractor={item=>Array.isArray(item)?item.map(event=>event.id).join(':'):isScheduleControl(item)?item.kind+'-'+item.dayNumber:item.id}
      renderSectionHeader={({section})=>{
        const daySection=section as ScheduleSection;
        const dayNumber=daySection.dayNumber;
        const isToday=dayNumber===today;
        const expanded=dayNumber!==undefined&&dayNumber>=today&&createFormDay===dayNumber;
        const showSuccess=dayNumber!==undefined&&createSuccessDay===dayNumber;
        const dayAccentColor=isDark?SCHEDULE_ACCENT_BLUE_DARK_THEME:SCHEDULE_ACCENT_BLUE;
        const dayTitleStyle={fontSize:12,lineHeight:18,fontWeight:'800' as const,color:isToday?(isDark?'#4ADE80':'#15803D'):dayAccentColor,...(isToday?(Platform.OS==='web'?{textShadow:`0 0 8px ${isDark?'rgba(74,222,128,0.9)':'rgba(34,197,94,0.8)'}`}:{textShadowColor:isDark?'rgba(74,222,128,0.9)':'rgba(34,197,94,0.8)',textShadowOffset:{width:0,height:0},textShadowRadius:8}):{})};
        const toggleCreateForm=()=>{
          if(dayNumber===undefined)return;
          setCreateFormDay(expanded?null:dayNumber);
          setExpandedEventId(null);
        };
        const canToggleDay=isCommonSchedule&&dayNumber!==undefined;
        const dayActionLabel=showSuccess?'Đã tạo lịch thành công':expanded?'Đóng biểu mẫu tạo lịch':'Tạo lịch hẹn '+section.title;
        const createDayButton=canToggleDay?<Pressable hitSlop={8} accessibilityRole="button" accessibilityLabel={dayActionLabel} accessibilityState={{expanded,disabled:showSuccess}} disabled={showSuccess} onPress={toggleCreateForm} style={({pressed})=>({width:18,height:18,borderRadius:9,alignItems:'center',justifyContent:'center',backgroundColor:showSuccess?colors.successButton:expanded?colors.secondary:dayAccentColor,...(Platform.OS==='web'?{boxShadow:'0 2px 5px rgba(16,42,67,0.30)'}:{elevation:6,shadowColor:'#102A43',shadowOffset:{width:0,height:2},shadowOpacity:0.3,shadowRadius:4}),transform:[{scale:pressed?0.92:1}]})}><Animated.View style={showSuccess?{transform:[{scale:createSuccessScale}]}:undefined}>{showSuccess?<Ionicons name="checkmark" size={12} color="#FFFFFF"/>:expanded?<Ionicons name="close" size={12} color={colors.brand}/>:<View style={{width:9,height:9,alignItems:'center',justifyContent:'center'}}><View style={{position:'absolute',width:9,height:1.8,borderRadius:1,backgroundColor:'#FFFFFF'}}/><View style={{position:'absolute',width:1.8,height:9,borderRadius:1,backgroundColor:'#FFFFFF'}}/></View>}</Animated.View></Pressable>:null;
        return <View style={{width:'100%',alignSelf:'stretch',flexDirection:'row',alignItems:'center',justifyContent:'space-between',backgroundColor:colors.bg,paddingTop:4,paddingBottom:2}}>
          {canToggleDay?<Pressable accessibilityRole="button" accessibilityLabel={dayActionLabel} accessibilityState={{expanded,disabled:showSuccess}} disabled={showSuccess} onPress={toggleCreateForm} style={({pressed})=>[{flex:1,minWidth:0},pressed&&{opacity:0.75}]}><Text numberOfLines={1} style={dayTitleStyle}>{section.title}</Text></Pressable>:<Text numberOfLines={1} style={[dayTitleStyle,{flex:1}]}>{section.title}</Text>}
          {createDayButton}
        </View>;
      }}
      renderItem={renderScheduleItem}
    />}</View>
    <ConfirmDialog visible={!!deletingEvent||!!bulkDeleteIds} title={bulkDeleteIds?'Xóa nhiều lịch hẹn?':'Xóa lịch hẹn?'} message={bulkDeleteIds?`Xóa ${bulkDeleteIds.length} lịch hẹn đã chọn và các bình luận? Không thể hoàn tác.`:`Xóa “${deletingEvent?.title??'lịch hẹn này'}”${deletingEvent&&isMultiDayEvent(deletingEvent)?' trên tất cả các ngày':''} và các bình luận? Không thể hoàn tác.`} actions={[{title:deletingBusy?'Đang xóa…':bulkDeleteIds?`Xóa ${bulkDeleteIds.length} lịch hẹn`:'Xóa lịch hẹn',danger:true,disabled:deletingBusy,onPress:()=>void(bulkDeleteIds?confirmDeleteSelectedEvents():confirmDeleteEvent())}]} onCancel={()=>{if(deletingBusy)return;setDeletingEvent(null);setBulkDeleteIds(null);}} cancelDisabled={deletingBusy}/>
    <EventActionModals ref={actionModalsRef} projectId={projectId}/>
    {isCommonSchedule?<ScheduleScrollToTopButton ref={scheduleTopButtonRef} onPress={scrollScheduleToTop}/>:<ScrollToTopButton visible={showTop} onPress={scrollToTop}/>} 
  </View>;
}
