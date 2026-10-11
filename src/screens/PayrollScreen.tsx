import {eventDateLabel,eventDayRange,isMultiDayEvent} from '@/lib/multiDayEvents';
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {useIsFocused} from 'expo-router';
import {useBottomTabBarHeight} from 'expo-router/js-tabs';
import {Animated, Easing, LayoutChangeEvent, Platform, Pressable, ScrollView, SectionList, StyleProp, StyleSheet, Text, TextStyle, useWindowDimensions, View, ViewStyle} from 'react-native';
import {SafeAreaModal as Modal} from '@/components/SafeAreaModal';
import {Ionicons} from '@expo/vector-icons';
import {LinearGradient} from 'expo-linear-gradient';
import {BlurView} from 'expo-blur';
import {doc, onSnapshot, Timestamp} from 'firebase/firestore';
import {Button, Card, DesktopCompactProvider, Field, useAppStyles} from '@/components/ui';
import {KeyboardModalContent} from '@/components/KeyboardModalContent';
import {useTheme} from '@/context/ThemeContext';
import {useAuth} from '@/context/AuthContext';
import {db} from '@/lib/firebase';
import {COMMON_EVENTS_PROJECT_ID, deleteEvent, editCompletedEvent, editCompletedQuickTakeSongCount, editCompletedRecorder, editCompletedSongCount, markCompletedQuickTakeDoneSongCount, subscribeCompletedEventsInRange} from '@/services/events';
import {adjustPayrollAbsenceDays, EMPTY_PAYROLL, EMPTY_RECORDER_PAYROLL, ERROR_PENALTY, PAID_RECORDERS, PayrollSettings, RECORDERS, RecorderPayroll, savePayrollSettings, subscribePayrollSettings} from '@/services/payroll';
import {EVENT_LABELS, ProjectEvent} from '@/lib/types';
import {formatVietnamDate, formatVietnamDateTime, formatVietnamTime, instantToVietnamPickerDate, vietnamDayNumber, vietnamPickerDateToInstant} from '@/lib/vietnamTime';
import {getTabBarContentBottomPadding, ScrollToTopButton, useScrollMemory} from '@/lib/useScrollMemory';
import {getAdaptiveBottomSheetHeight} from '@/components/bottomSheetSizing';
import {SKY_BLUE_HEADER_COLORS} from '@/components/SkyBlueHeaderBackground';
import {useAppHeaderToolbar} from '@/components/AppHeaderBar';
import {showAlert} from '@/lib/alerts';
import {useAppBlurTarget} from '@/components/AppBlurTargetScreen';

const Alert={alert:showAlert};
const NO_EVENTS:ProjectEvent[]=[];

function formatAmount(value:number|undefined) { return `${value??0}k`; }
function vietnamMonthKey(value:Date) { return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit'}).format(value); }
function monthSerial(monthKey:string) { const [year,month]=monthKey.split('-').map(Number); return year*12+month; }
function formatVietnamMonth(value:Date) { return new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',month:'2-digit',year:'numeric'}).format(value); }
function formatPayrollMonthTitle(value:Date) {
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Ho_Chi_Minh',month:'2-digit',year:'numeric'}).formatToParts(value);
  return `Tháng ${parts.find(part=>part.type==='month')?.value}, ${parts.find(part=>part.type==='year')?.value}`;
}
function payrollTextShadow(enabled:boolean):TextStyle{
  if(Platform.OS==='web')return enabled?({textShadow:'-0.25px -0.25px 0 #FFFFFF, 0 -0.25px 0 #FFFFFF, 0.25px -0.25px 0 #FFFFFF, -0.25px 0 0 #FFFFFF, 0.25px 0 0 #FFFFFF, -0.25px 0.25px 0 #FFFFFF, 0 0.25px 0 #FFFFFF, 0.25px 0.25px 0 #FFFFFF'} as TextStyle):{};
  return {textShadowColor:enabled?'#FFFFFF':'transparent',textShadowOffset:{width:0,height:0},textShadowRadius:enabled?0.15:0};
}
function payrollTodayStyle(isToday:boolean,isDark:boolean):TextStyle{
  if(!isToday)return {};
  const color=isDark?'#4ADE80':'#15803D';
  const glow=isDark?'rgba(74,222,128,0.9)':'rgba(34,197,94,0.8)';
  if(Platform.OS==='web')return {color,textShadow:`0 0 8px ${glow}`} as TextStyle;
  return {color,textShadowColor:glow,textShadowOffset:{width:0,height:0},textShadowRadius:8};
}
function formatSectionDate(date:Date) {
  const difference=vietnamDayNumber(date)-vietnamDayNumber(new Date());
  if(difference===0)return `Hôm nay - ${formatVietnamDate(date)}`;
  if(difference===1)return `Ngày mai - ${formatVietnamDate(date)}`;
  if(difference===2)return `Ngày kia - ${formatVietnamDate(date)}`;
  return formatVietnamDate(date);
}
const payrollFieldStyle:TextStyle={width:'100%',alignSelf:'stretch',height:34,paddingVertical:0,paddingHorizontal:6,fontSize:13,textAlign:'center',marginBottom:8};
const payrollFieldStyleNative:TextStyle={width:'100%',height:38,paddingVertical:0,paddingHorizontal:2,fontSize:12,fontWeight:'700',textAlign:'center',marginBottom:4};
const payrollLabelStyle:TextStyle={fontSize:9,fontWeight:'700',marginBottom:1,color:'#EAF3FF'};
const payrollLabelStyleNative:TextStyle={fontSize:8,fontWeight:'700',marginBottom:2,color:'#EAF3FF'};
const cardActionButtonStyle={flexGrow:1,paddingVertical:2,paddingHorizontal:2,marginVertical:0,borderRadius:3};
type CompletedDayGroup={key:string;title:string;amount:string;events:ProjectEvent[];isToday:boolean};
type CompletedListItem={key:string;left:CompletedDayGroup;right?:CompletedDayGroup};
type CompletedSection={data:CompletedListItem[]};
type CompletedEventQueryState={key:string;events:ProjectEvent[];loaded:boolean};
type PayrollInputs={commissionPercent:string;baseSalary:string;errors:string;advance:string;absenceDays:string};
const EMPTY_PAYROLL_INPUTS:PayrollInputs={commissionPercent:'0',baseSalary:'0',errors:'0',advance:'0',absenceDays:'0'};
const QUICK_TAKE_SONG_BONUS=15;
function parsePayrollNumber(raw:string):number|undefined {
  const text=raw.trim().replace(',','.');
  if(!text)return undefined;
  const value=Number(text);
  return Number.isFinite(value)&&value>=0?value:undefined;
}

type HistoryEntry={kind:string;before:string;after:string;reason:string;editedAt:Timestamp};
function editHistory(event:ProjectEvent):HistoryEntry[] {
  return [
    ...(event.completionEditHistory??[]).map(edit=>({kind:'Số tiền',before:formatAmount(edit.previousAmount),after:formatAmount(edit.updatedAmount),reason:edit.reason,editedAt:edit.editedAt})),
    ...(event.completionSongEditHistory??[]).map(edit=>({kind:'Số bài',before:String(edit.previousSongCount),after:String(edit.updatedSongCount),reason:edit.reason,editedAt:edit.editedAt})),
    ...(event.quickTakeSongEditHistory??[]).map(edit=>({kind:'Số bài lấy nhanh',before:edit.previousSongCount==null?'Chưa đặt':String(edit.previousSongCount),after:String(edit.updatedSongCount),reason:edit.reason,editedAt:edit.editedAt})),
    ...(event.recorderEditHistory??[]).map(edit=>({kind:'Người thu',before:edit.previousRecorder,after:edit.updatedRecorder,reason:edit.reason,editedAt:edit.editedAt})),
  ].sort((a,b)=>b.editedAt.toMillis()-a.editedAt.toMillis());
}
type PayrollCardPressSurfaceProps={children:React.ReactNode;onLongPress?:()=>void;style?:StyleProp<ViewStyle>};
function PayrollCardPressSurface({children,onLongPress,style}:PayrollCardPressSurfaceProps){
  const {colors,isDark}=useTheme();
  const [progress]=useState(()=>new Animated.Value(0));
  const [opacity]=useState(()=>new Animated.Value(0));
  const rippleTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  const [size,setSize]=useState({width:0,height:0});
  useEffect(()=>()=>{if(rippleTimer.current)clearTimeout(rippleTimer.current);},[rippleTimer]);
  const handleLayout=(event:LayoutChangeEvent)=>setSize({width:event.nativeEvent.layout.width,height:event.nativeEvent.layout.height});
  const runRipple=()=>{
    if(!onLongPress)return;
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
  };
  const startRipple=()=>{
    if(!onLongPress)return;
    if(rippleTimer.current)clearTimeout(rippleTimer.current);
    rippleTimer.current=setTimeout(()=>{
      rippleTimer.current=undefined;
      runRipple();
    },300);
  };
  const triggerLongPress=()=>{
    onLongPress?.();
  };
  const cancelLongPress=()=>{
    if(rippleTimer.current)clearTimeout(rippleTimer.current);
    rippleTimer.current=undefined;
  };
  const diameter=Math.max(size.width,size.height,80)*2;
  const scale=progress.interpolate({inputRange:[0,1],outputRange:[0.04,1]});
  const webInteractionStyle=Platform.OS==='web'?{userSelect:'none' as const}:undefined;
  return <Pressable accessibilityRole={Platform.OS==='web'?undefined:'button'} delayLongPress={520} onPressIn={startRipple} onLongPress={triggerLongPress} onPressOut={cancelLongPress} onLayout={handleLayout} style={[style,{overflow:'hidden'},webInteractionStyle]}>
    <View  style={[{pointerEvents: "box-none"}, {flex:1}]}>{children}</View>
    {size.width>0&&<Animated.View  style={[{pointerEvents: "none"}, {position:'absolute',width:diameter,height:diameter,left:size.width/2-diameter/2,top:size.height/2-diameter/2,borderRadius:999,backgroundColor:isDark?'#FFFFFF':colors.brand,opacity,transform:[{scale}]}]}/>}
  </Pressable>;
}

export default function PayrollScreen({projectId=COMMON_EVENTS_PROJECT_ID}:{projectId?:string}={}) {
  const s=useAppStyles();
  const blurTarget=useAppBlurTarget('payroll');
  const {colors,isDark}=useTheme();
  const payrollRecorderRed=isDark?colors.dangerText:'#D93C3C';
  const {user}=useAuth();
  const canUseQuickWork=user?.uid==='hen-ca-account-duyanh';
  const isFocused=useIsFocused();
  const tabBarHeight=useBottomTabBarHeight();
  const isWeb=Platform.OS==='web';
  const pickerBackground=isDark?colors.secondaryBorder:'#8894A6';
  const pickerText=isDark?colors.ink:'#FFFFFF';
  const {height:windowHeight,width:windowWidth}=useWindowDimensions();
  const isDesktopWeb=isWeb&&windowWidth>=1024;
  const [ownerId,setOwnerId]=useState<string>();
  const [pickerDate,setPickerDate]=useState(()=>instantToVietnamPickerDate(new Date()));
  const payrollMonth=vietnamMonthKey(pickerDate);
  const currentPayrollMonth=vietnamMonthKey(new Date());
  // Keep the payroll window aligned with the appointment creation window.
  const payrollMonthInRange=monthSerial(payrollMonth)>=monthSerial(currentPayrollMonth)-12&&monthSerial(payrollMonth)<=monthSerial(currentPayrollMonth)+2;
  const payrollMonthRange=useMemo(()=>{
    const [yearText,monthText]=payrollMonth.split('-');
    return {
      start:vietnamPickerDateToInstant(new Date(Number(yearText),Number(monthText)-1,1)),
      end:vietnamPickerDateToInstant(new Date(Number(yearText),Number(monthText),1)),
    };
  },[payrollMonth]);
  const payrollQueryKey=`${projectId}:${payrollMonth}`;
  const [completedEventState,setCompletedEventState]=useState<CompletedEventQueryState>({key:'',events:[],loaded:false});
  const events=payrollMonthInRange&&completedEventState.key===payrollQueryKey?completedEventState.events:NO_EVENTS;
  const loaded=!payrollMonthInRange||(completedEventState.key===payrollQueryKey&&completedEventState.loaded);
  const [showMonthPicker,setShowMonthPicker]=useState(false);
  const [monthPickerYear,setMonthPickerYear]=useState(()=>pickerDate.getFullYear());
  const [showPayrollTable,setShowPayrollTable]=useState(true);
  const [openDailyScheduleMonth,setOpenDailyScheduleMonth]=useState<string|null>(null);
  const [deleting,setDeleting]=useState<ProjectEvent|null>(null);
  const [deletionNote,setDeletionNote]=useState('');
  const [deletingBusy,setDeletingBusy]=useState(false);
  const [editing,setEditing]=useState<ProjectEvent|null>(null);
  const [showAmountEditor,setShowAmountEditor]=useState(false);
  const [showSongEditor,setShowSongEditor]=useState(false);
  const [showQuickTakeSongEditor,setShowQuickTakeSongEditor]=useState(false);
  const [editedAmount,setEditedAmount]=useState('');
  const [editReason,setEditReason]=useState('');
  const [editedSongCount,setEditedSongCount]=useState('');
  const [songEditReason,setSongEditReason]=useState('');
  const [editedQuickTakeSongCount,setEditedQuickTakeSongCount]=useState('');
  const [quickTakeSongEditReason,setQuickTakeSongEditReason]=useState('');
  const [editingBusy,setEditingBusy]=useState(false);
  const [editedRecorder,setEditedRecorder]=useState<string>();
  const [recorderEditReason,setRecorderEditReason]=useState('');
  const [showRecorderOptions,setShowRecorderOptions]=useState(false);
  const [historyEvent,setHistoryEvent]=useState<ProjectEvent|null>(null);
  const [actionSheetEvent,setActionSheetEvent]=useState<ProjectEvent|null>(null);
  const [quickWorkPickerOpen,setQuickWorkPickerOpen]=useState(false);
  const [quickWorkSelection,setQuickWorkSelection]=useState<number|null>(null);
  const [quickWorkBusy,setQuickWorkBusy]=useState(false);
  const [payroll,setPayroll]=useState<PayrollSettings>(EMPTY_PAYROLL);
  const [payrollInputs,setPayrollInputs]=useState<Record<string,PayrollInputs>>({});
  const [appliedRecorders,setAppliedRecorders]=useState<Record<string,boolean>>({});
  const [appliedPayroll,setAppliedPayroll]=useState<Record<string,RecorderPayroll>>({});
  const activePayroll=payrollMonthInRange?payroll:EMPTY_PAYROLL;
  const activePayrollInputs=payrollMonthInRange?payrollInputs:{};
  const activeAppliedRecorders=payrollMonthInRange?appliedRecorders:{};
  const activeAppliedPayroll=payrollMonthInRange?appliedPayroll:{};
  const appliedMonthRef=useRef('');
  const [payrollStatus,setPayrollStatus]=useState<Record<string,{text:string;failed:boolean}>>({});
  const editingPayrollRef=useRef<string|undefined>(undefined);
  const absenceCurrentValues=useRef<Record<string,number>>({});
  const absenceSavedValues=useRef<Record<string,number>>({});
  const absenceSavePending=useRef<Record<string,number>>({});
  const absenceSaveQueue=useRef<Record<string,Promise<number>|undefined>>({});
  const payrollStatusTimers=useRef<Record<string,ReturnType<typeof setTimeout>|undefined>>({});
  const deletingRef=useRef(false);
  const editingRef=useRef(false);
  const [sheetTranslateY]=useState(()=>new Animated.Value(0));
  const quickWorkRows=Math.ceil((actionSheetEvent?.quickTakeSongCount??0)/5);
  const actionSheetHeight=isDesktopWeb
    ?Math.min(windowHeight*0.76,560,getAdaptiveBottomSheetHeight(windowHeight,3+(quickWorkPickerOpen?2+quickWorkRows:0),0.78))
    :getAdaptiveBottomSheetHeight(windowHeight,3+(quickWorkPickerOpen?2+quickWorkRows:0),0.9);
  const actionSheetDismissOffset=isDesktopWeb?(windowHeight+actionSheetHeight)/2:actionSheetHeight;
  const {setToolbar}=useAppHeaderToolbar();
  const {ref:listRef,onScroll,onScrollBeginDrag,onTouchStart,onTouchMove,onTouchEnd,commitScroll,onContentSizeChange,onLayout,showTop,scrollToTop}=useScrollMemory(`completed:${projectId}`,loaded);

  useEffect(()=>{
    if(!actionSheetEvent)return;
    const animation=Animated.spring(sheetTranslateY,{toValue:0,useNativeDriver:Platform.OS!=='web',damping:22,stiffness:210,mass:0.9});
    animation.start();
    return()=>animation.stop();
  },[actionSheetEvent,sheetTranslateY]);
  function openActionSheet(item:ProjectEvent){sheetTranslateY.setValue(actionSheetDismissOffset);setQuickWorkPickerOpen(false);setQuickWorkSelection(item.quickTakeDoneSongCount!=null&&item.quickTakeDoneSongCount<=(item.quickTakeSongCount??0)?item.quickTakeDoneSongCount:null);setActionSheetEvent(item);}
  function closeActionSheet(afterClose?:()=>void){
    if(!actionSheetEvent){afterClose?.();return;}
    Animated.timing(sheetTranslateY,{toValue:actionSheetDismissOffset,duration:220,useNativeDriver:Platform.OS!=='web'}).start(({finished})=>{
      if(!finished)return;
      setActionSheetEvent(null);
      setQuickWorkPickerOpen(false);
      setQuickWorkSelection(null);
      afterClose?.();
    });
  }
  useEffect(()=>{
    if(!payrollMonthInRange)return;
    return subscribeCompletedEventsInRange(projectId,payrollMonthRange.start,payrollMonthRange.end,items=>{
      setCompletedEventState({key:payrollQueryKey,events:items.sort((a,b)=>(b.completedAt?.toMillis()??0)-(a.completedAt?.toMillis()??0)),loaded:true});
    },error=>{console.info('Could not load completed events for payroll.',error);setCompletedEventState({key:payrollQueryKey,events:[],loaded:true});});
  },[projectId,payrollMonth,payrollMonthRange,payrollQueryKey,payrollMonthInRange]);
  const showDailySchedule=openDailyScheduleMonth===payrollMonth;
  useEffect(()=>{
    if(!payrollMonthInRange)return;
    return subscribePayrollSettings(projectId,payrollMonth,value=>{
    for(const name of PAID_RECORDERS){
      const key=`${projectId}:${payrollMonth}:${name}`;
      const absenceDays=value.recorders[name]?.absenceDays??0;
      if(!absenceSavePending.current[key]){
        absenceCurrentValues.current[key]=absenceDays;
        absenceSavedValues.current[key]=absenceDays;
      }
    }
    setPayroll(value);
    if(appliedMonthRef.current!==payrollMonth){
      appliedMonthRef.current=payrollMonth;
      setAppliedRecorders(Object.fromEntries(PAID_RECORDERS.map(name=>[name,!!value.recorders[name]])));
      setAppliedPayroll({});
    }
    setPayrollInputs(current=>{
      const next={...current};
      let changed=false;
      for(const name of PAID_RECORDERS){
        const key=`${projectId}:${payrollMonth}:${name}`;
        if(editingPayrollRef.current===name||absenceSavePending.current[key])continue;
        const entry=value.recorders[name]??EMPTY_RECORDER_PAYROLL;
        const text={commissionPercent:String(entry.commissionPercent),baseSalary:String(entry.baseSalary),errors:String(entry.errors),advance:String(entry.advance),absenceDays:String(entry.absenceDays??0)};
        const existing=current[name];
        if(!existing||existing.commissionPercent!==text.commissionPercent||existing.baseSalary!==text.baseSalary||existing.errors!==text.errors||existing.advance!==text.advance||existing.absenceDays!==text.absenceDays){next[name]=text;changed=true;}
      }
      return changed?next:current;
    });
  },error=>console.info('Chưa tải được thống kê lương.',error));
  },[projectId,payrollMonth,payrollMonthInRange]);
  useEffect(()=>projectId===COMMON_EVENTS_PROJECT_ID?undefined:onSnapshot(doc(db,'projects',projectId),snapshot=>setOwnerId(snapshot.data()?.ownerId),error=>console.info('Chưa tải được dự án.',error)),[projectId]);
  const monthlyEvents=useMemo(()=>events.filter(item=>vietnamMonthKey(item.startsAt.toDate())===payrollMonth),[events,payrollMonth]);
  const totalAmount=useMemo(()=>monthlyEvents.reduce((sum,item)=>sum+(item.completedAmount??0),0),[monthlyEvents]);
  const totalSongs=useMemo(()=>monthlyEvents.reduce((sum,item)=>sum+(item.completedSongCount??1),0),[monthlyEvents]);
  function sumByRecorder(items:ProjectEvent[]){
    const totals=new Map<string,{amount:number;songCount:number;quickTakeDoneSongCount:number}>();
    for(const item of items){
      if(!item.recordingBy)continue;
      const current=totals.get(item.recordingBy)??{amount:0,songCount:0,quickTakeDoneSongCount:0};
      totals.set(item.recordingBy,{amount:current.amount+(item.completedAmount??0),songCount:current.songCount+(item.completedSongCount??1),quickTakeDoneSongCount:current.quickTakeDoneSongCount+(item.quickTakeDoneSongCount??0)});
    }
    return RECORDERS.map(name=>({name,...(totals.get(name)??{amount:0,songCount:0,quickTakeDoneSongCount:0})}));
  }
  const monthlyTotalsByRecorder=useMemo(()=>sumByRecorder(monthlyEvents),[monthlyEvents]);
  const sonTotals=monthlyTotalsByRecorder.find(({name})=>name==='Sơn')??{amount:0,songCount:0};
  const listSections=useMemo<CompletedSection[]>(()=>{
    if(!payrollMonthInRange)return [];
    const groups=new Map<number,ProjectEvent[]>();
    for(const item of [...monthlyEvents].sort((a,b)=>a.startsAt.toMillis()-b.startsAt.toMillis())){
      const day=vietnamDayNumber(item.startsAt.toDate());
      groups.set(day,[...(groups.get(day)??[]),item]);
    }
    const year=pickerDate.getFullYear();
    const month=pickerDate.getMonth();
    const daysInMonth=new Date(year,month+1,0).getDate();
    const days=Array.from({length:daysInMonth},(_,index)=>{
      const date=vietnamPickerDateToInstant(new Date(year,month,index+1,12));
      return {date,events:groups.get(vietnamDayNumber(date))??[]};
    });
    const today=vietnamDayNumber(new Date());
    const dayGroups:CompletedDayGroup[]=days.map(({date,events})=>{
      const dailyAmount=events.reduce((total,event)=>total+(event.completedAmount??0),0);
      return {key:date.toISOString(),title:formatSectionDate(date),amount:formatAmount(dailyAmount),events,isToday:vietnamDayNumber(date)===today};
    });
    const rows:CompletedListItem[]=[];
    for(let dayIndex=0;dayIndex<dayGroups.length;dayIndex+=2){
      const left=dayGroups[dayIndex];
      const right=dayGroups[dayIndex+1];
      rows.push({key:`${left.key}:${right?.key??'empty'}`,left,right});
    }
    return [{data:rows}];
  },[monthlyEvents,pickerDate,payrollMonthInRange]);
  function payrollEntry(name:string){return activeAppliedPayroll[name]??activePayroll.recorders[name]??EMPTY_RECORDER_PAYROLL;}
  function salaryOf(name:string,amount:number,quickTakeDoneSongCount:number){const entry=payrollEntry(name);const quickTakeBonus=name==='Duy Anh'?quickTakeDoneSongCount*QUICK_TAKE_SONG_BONUS:0;return amount*entry.commissionPercent/100+entry.baseSalary-entry.errors*ERROR_PENALTY-(entry.advance??0)+quickTakeBonus;}
  const isOwner=projectId===COMMON_EVENTS_PROJECT_ID||user?.uid===ownerId;
  async function confirmDelete(){if(!deleting||deletingBusy||deletingRef.current)return;deletingRef.current=true;setDeletingBusy(true);try{await deleteEvent(projectId,deleting.id,deletionNote);setDeleting(null);setDeletionNote('');}catch(error){Alert.alert('Chưa xóa được',error instanceof Error?error.message:'Hãy thử lại.');}finally{deletingRef.current=false;setDeletingBusy(false);}}
  async function confirmEdit(){
    if(!editing||editingBusy||editingRef.current)return;
    const hasAmount=!!editedAmount.trim();
    const hasRecorderChange=!!editedRecorder&&editedRecorder!==editing.recordingBy;
    const amount=Number(editedAmount.trim());
    const songCount=Number(editedSongCount.trim());
    const currentSongCount=editing.completedSongCount??1;
    const hasSongCount=!!editedSongCount.trim()&&songCount!==currentSongCount;
    const quickTakeSongCount=Number(editedQuickTakeSongCount.trim());
    const hasQuickTakeSongCount=!!editedQuickTakeSongCount.trim()&&quickTakeSongCount!==(editing.quickTakeSongCount??null);
    const finalSongCount=hasSongCount?songCount:currentSongCount;
    const finalQuickTakeSongCount=hasQuickTakeSongCount?quickTakeSongCount:(editing.quickTakeSongCount??null);
    if(!hasAmount&&!hasSongCount&&!hasQuickTakeSongCount&&!hasRecorderChange){Alert.alert('Chưa có thay đổi','Nhập số tiền, số bài, số bài lấy nhanh hoặc đổi người thu.');return;}
    if(hasAmount&&(!Number.isFinite(amount)||amount<0)){Alert.alert('Kiểm tra lại','Số tiền phải là số từ 0 trở lên.');return;}
    if(hasSongCount&&(!Number.isInteger(songCount)||songCount<1)){Alert.alert('Kiểm tra lại','Số bài phải là số nguyên từ 1 trở lên.');return;}
    if(hasQuickTakeSongCount&&(!Number.isInteger(quickTakeSongCount)||quickTakeSongCount<1||quickTakeSongCount>finalSongCount)){Alert.alert('Kiểm tra lại','Số bài lấy nhanh phải từ 1 đến tổng số bài của lịch.');return;}
    if(finalQuickTakeSongCount!=null&&finalQuickTakeSongCount>finalSongCount){Alert.alert('Kiểm tra lại','Số bài không thể nhỏ hơn số bài lấy nhanh.');return;}
    if(hasAmount&&!editReason.trim()){Alert.alert('Kiểm tra lại','Cần nhập lý do sửa tiền.');return;}
    if(hasSongCount&&!songEditReason.trim()){Alert.alert('Kiểm tra lại','Cần nhập lý do sửa số bài.');return;}
    if(hasQuickTakeSongCount&&!quickTakeSongEditReason.trim()){Alert.alert('Kiểm tra lại','Cần nhập lý do sửa số bài lấy nhanh.');return;}
    if(hasRecorderChange&&!recorderEditReason.trim()){Alert.alert('Kiểm tra lại','Cần nhập lý do đổi người thu.');return;}
    editingRef.current=true;
    setEditingBusy(true);
    try{
      if(hasAmount)await editCompletedEvent(projectId,editing.id,amount,editReason);
      if(hasSongCount&&hasQuickTakeSongCount){
        if(quickTakeSongCount<=currentSongCount){await editCompletedQuickTakeSongCount(projectId,editing.id,quickTakeSongCount,quickTakeSongEditReason);await editCompletedSongCount(projectId,editing.id,songCount,songEditReason);}
        else{await editCompletedSongCount(projectId,editing.id,songCount,songEditReason);await editCompletedQuickTakeSongCount(projectId,editing.id,quickTakeSongCount,quickTakeSongEditReason);}
      }else{
        if(hasSongCount)await editCompletedSongCount(projectId,editing.id,songCount,songEditReason);
        if(hasQuickTakeSongCount)await editCompletedQuickTakeSongCount(projectId,editing.id,quickTakeSongCount,quickTakeSongEditReason);
      }
      if(hasRecorderChange)await editCompletedRecorder(projectId,editing.id,editedRecorder!,recorderEditReason);
      setEditing(null);setEditedAmount('');setEditReason('');setEditedSongCount('');setSongEditReason('');setEditedQuickTakeSongCount('');setQuickTakeSongEditReason('');setEditedRecorder(undefined);setRecorderEditReason('');setShowRecorderOptions(false);
    }catch(error){Alert.alert('Chưa sửa được lịch',error instanceof Error?error.message:'Hãy thử lại.');}
    finally{editingRef.current=false;setEditingBusy(false);}
  }
  function beginEditing(item:ProjectEvent){
    setEditing(item);setEditedAmount('');setEditReason('');setEditedSongCount('');setSongEditReason('');setEditedQuickTakeSongCount(item.quickTakeSongCount==null?'':String(item.quickTakeSongCount));setQuickTakeSongEditReason('');setEditedRecorder(undefined);setRecorderEditReason('');setShowAmountEditor(false);setShowSongEditor(false);setShowQuickTakeSongEditor(false);setShowRecorderOptions(false);
  }
  function chooseEditFromSheet(){
    const item=actionSheetEvent;
    if(item)closeActionSheet(()=>beginEditing(item));
  }
  function chooseDeleteFromSheet(){
    const item=actionSheetEvent;
    if(item)closeActionSheet(()=>{setDeleting(item);setDeletionNote('');});
  }
  async function confirmQuickWork(){
    const item=actionSheetEvent;
    if(!canUseQuickWork||!item||quickWorkSelection==null||quickWorkBusy)return;
    setQuickWorkBusy(true);
    try{await markCompletedQuickTakeDoneSongCount(projectId,item.id,quickWorkSelection);closeActionSheet();}
    catch(error){Alert.alert('Chưa lưu được số bài làm nhanh',error instanceof Error?error.message:'Hãy thử lại.');}
    finally{setQuickWorkBusy(false);}
  }
  function payrollMessage(name:string,message:string,failed=false){
    setPayrollStatus(current=>({...current,[name]:{text:message,failed}}));
    const timers=payrollStatusTimers.current;
    if(timers[name])clearTimeout(timers[name]);
    if(!failed&&message!=='Đang lưu…')timers[name]=setTimeout(()=>setPayrollStatus(current=>{const next={...current};delete next[name];return next;}),3000);
  }
  async function persistPayroll(name:string,patch:Partial<PayrollSettings>){
    payrollMessage(name,'Đang lưu…');
    try{await savePayrollSettings(projectId,payrollMonth,patch);payrollMessage(name,'Đã lưu');}
    catch(error){
      console.info('Chưa lưu được thống kê lương.',error);
      payrollMessage(name,`Chưa lưu được: ${error instanceof Error?error.message:String(error)}`,true);
    }
  }
  function updatePayrollInput(name:string,field:keyof PayrollInputs,text:string){
    setPayrollInputs(current=>({...current,[name]:{...(current[name]??EMPTY_PAYROLL_INPUTS),[field]:text}}));
  }
  async function commitRecorderPayroll(name:string){
    if(editingPayrollRef.current===name)editingPayrollRef.current=undefined;
    const input=activePayrollInputs[name];
    if(!input)return;
    payrollMessage(name,'Đang lưu…');
    const stored=activePayroll.recorders[name]??EMPTY_RECORDER_PAYROLL;
    const percent=parsePayrollNumber(input.commissionPercent);
    const baseSalary=parsePayrollNumber(input.baseSalary);
    const errors=Number(input.errors.trim());
    const advance=parsePayrollNumber(input.advance);
    const absenceDays=Number(input.absenceDays.trim());
    if(baseSalary!==undefined&&baseSalary>1000000){
      Alert.alert('Kiểm tra lại','Lương cơ bản không được vượt quá 1.000.000k.');
      payrollMessage(name,'Lương CB vượt mức tối đa',true);
      return;
    }
    if(percent===undefined||percent>100||baseSalary===undefined||!Number.isInteger(errors)||errors<0||advance===undefined||advance>1000000||!Number.isInteger(absenceDays)||absenceDays<0||absenceDays>31){
      Alert.alert('Kiểm tra lại','% hoa hồng từ 0 đến 100; lương cơ bản, số lỗi và ứng trước phải hợp lệ. Số buổi nghỉ từ 0 đến 31.');
      payrollMessage(name,'Số liệu chưa hợp lệ',true);
      setPayrollInputs(current=>({...current,[name]:{commissionPercent:String(stored.commissionPercent),baseSalary:String(stored.baseSalary),errors:String(stored.errors),advance:String(stored.advance),absenceDays:String(stored.absenceDays??0)}}));
      return;
    }
    const appliedValue={commissionPercent:percent,baseSalary,errors,advance,absenceDays};
    if(percent===stored.commissionPercent&&baseSalary===stored.baseSalary&&errors===stored.errors&&advance===stored.advance&&absenceDays===(stored.absenceDays??0)){
      setAppliedPayroll(current=>({...current,[name]:appliedValue}));
      setAppliedRecorders(current=>({...current,[name]:true}));
      payrollMessage(name,'Đã lưu');
      return;
    }
    setAppliedPayroll(current=>({...current,[name]:appliedValue}));
    setAppliedRecorders(current=>({...current,[name]:true}));
    await persistPayroll(name,{recorders:{...activePayroll.recorders,[name]:appliedValue}});
  }

  const renderPayrollField=(name:string,field:keyof PayrollInputs,label:string)=>{
    const input=activePayrollInputs[name]??EMPTY_PAYROLL_INPUTS;
    const labelStyle=isWeb?payrollLabelStyle:payrollLabelStyleNative;
    return <View style={{flexGrow:1,flexShrink:1,flexBasis:0,width:0,transform:[{translateY:-8}]}}>
      <Text numberOfLines={1} style={[labelStyle,{alignSelf:'stretch',textAlign:'center'},(field==='errors'||field==='advance')&&{color:'#FDE047'}]}>{label}</Text>
      <Field value={input[field]} editable={isOwner} onChangeText={text=>updatePayrollInput(name,field,text)} onFocus={()=>{editingPayrollRef.current=name;}} keyboardType={field==='errors'?'number-pad':'numeric'} style={isWeb?payrollFieldStyle:payrollFieldStyleNative}/>
    </View>;
  };
  function adjustAbsenceDays(name:string,delta:-1|1){
    if(!isOwner)return;
    const key=`${projectId}:${payrollMonth}:${name}`;
    const inputValue=Number(activePayrollInputs[name]?.absenceDays??payrollEntry(name).absenceDays??0);
    const currentValue=absenceCurrentValues.current[key]??(Number.isInteger(inputValue)&&inputValue>=0?inputValue:0);
    const nextValue=Math.min(31,Math.max(0,currentValue+delta));
    if(nextValue===currentValue)return;
    absenceCurrentValues.current[key]=nextValue;
    setPayrollInputs(current=>({...current,[name]:{...(current[name]??EMPTY_PAYROLL_INPUTS),absenceDays:String(nextValue)}}));
    payrollMessage(name,'Đang lưu…');
    absenceSavePending.current[key]=(absenceSavePending.current[key]??0)+1;
    const previous=absenceSaveQueue.current[key]??Promise.resolve(absenceSavedValues.current[key]??currentValue);
    const operation=previous.catch(()=>absenceSavedValues.current[key]??currentValue).then(()=>adjustPayrollAbsenceDays(projectId,payrollMonth,name,delta));
    absenceSaveQueue.current[key]=operation;
    operation.then(savedValue=>{
      absenceSavedValues.current[key]=savedValue;
      const pending=(absenceSavePending.current[key]??1)-1;
      absenceSavePending.current[key]=pending;
      if(pending>0)return;
      delete absenceSavePending.current[key];
      delete absenceSaveQueue.current[key];
      absenceCurrentValues.current[key]=savedValue;
      setPayrollInputs(current=>({...current,[name]:{...(current[name]??EMPTY_PAYROLL_INPUTS),absenceDays:String(savedValue)}}));
      setPayroll(current=>({...current,recorders:{...current.recorders,[name]:{...(current.recorders[name]??EMPTY_RECORDER_PAYROLL),absenceDays:savedValue}}}));
      setAppliedPayroll(current=>({...current,[name]:{...(current[name]??activePayroll.recorders[name]??EMPTY_RECORDER_PAYROLL),absenceDays:savedValue}}));
      setAppliedRecorders(current=>({...current,[name]:true}));
      payrollMessage(name,'Đã lưu');
    },error=>{
      const pending=(absenceSavePending.current[key]??1)-1;
      absenceSavePending.current[key]=pending;
      if(pending>0)return;
      delete absenceSavePending.current[key];
      delete absenceSaveQueue.current[key];
      const savedValue=absenceSavedValues.current[key]??currentValue;
      absenceCurrentValues.current[key]=savedValue;
      setPayrollInputs(current=>({...current,[name]:{...(current[name]??EMPTY_PAYROLL_INPUTS),absenceDays:String(savedValue)}}));
      setPayroll(current=>({...current,recorders:{...current.recorders,[name]:{...(current.recorders[name]??EMPTY_RECORDER_PAYROLL),absenceDays:savedValue}}}));
      payrollMessage(name,`Chưa lưu được buổi nghỉ: ${error instanceof Error?error.message:String(error)}`,true);
    });
  }
  const renderAbsenceControl=(name:string)=>{
    const input=activePayrollInputs[name]??EMPTY_PAYROLL_INPUTS;
    const count=Number(input.absenceDays)||0;
    return <View style={{alignSelf:'flex-start',flexDirection:'row',alignItems:'center',gap:4,marginTop:2}}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Giảm buổi nghỉ của ${name}`} disabled={!isOwner||count<=0} onPress={()=>adjustAbsenceDays(name,-1)} style={{width:22,height:22,borderRadius:6,alignItems:'center',justifyContent:'center',backgroundColor:colors.secondary,opacity:count<=0?0.45:1}}><Text style={{fontSize:15,fontWeight:'900',color:colors.ink}}>−</Text></Pressable>
      <Text style={{fontSize:10,fontWeight:'800',color:'#FDE047'}}>Nghỉ: {input.absenceDays||'0'} buổi</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`Tăng buổi nghỉ của ${name}`} disabled={!isOwner||count>=31} onPress={()=>adjustAbsenceDays(name,1)} style={{width:22,height:22,borderRadius:6,alignItems:'center',justifyContent:'center',backgroundColor:colors.secondary,opacity:count>=31?0.45:1}}><Text style={{fontSize:15,fontWeight:'900',color:colors.ink}}>+</Text></Pressable>
    </View>;
  };

  const renderCompletedCard=(item:ProjectEvent)=><PayrollCardPressSurface onLongPress={isOwner?()=>openActionSheet(item):undefined} style={{borderWidth:1,borderColor:item.recordingBy==='Duy Anh'?colors.amount:item.recordingBy==='Sơn'?colors.successText:colors.danger,borderRadius:10,overflow:'hidden',marginBottom:4}}><Card style={{padding:4,marginBottom:0,borderRadius:9}}>
    {!!(item.completionEditHistory?.length||item.completionSongEditHistory?.length||item.recorderEditHistory?.length)&&<Text style={{alignSelf:'flex-start',color:colors.dangerText,fontSize:9,fontWeight:'800',marginBottom:2}}>Đã sửa</Text>}
    <View style={{flexDirection:'row',alignItems:'flex-start',gap:3}}><Text style={{flex:1,minWidth:0,fontSize:10,fontWeight:'800',color:colors.ink}}>{isMultiDayEvent(item)?`${eventDayRange(item).count} ngày`:formatVietnamTime(item.startsAt.toDate())}-{item.title}({item.completedSongCount??1})-{EVENT_LABELS[item.type]}{item.type==='group'&&item.groupSize?`(${item.groupSize})`:''}-<Text style={{color:colors.amount}}>{formatAmount(item.completedAmount)}</Text>{item.quickTakeSongCount!=null&&<Text style={{color:colors.dangerText,fontWeight:'800'}}> - Lấy nhanh ({item.quickTakeSongCount} bài)</Text>}{item.quickTakeDoneSongCount!=null&&<Text style={{color:colors.successText,fontWeight:'800'}}> - Đã làm ({item.quickTakeDoneSongCount} bài)</Text>}</Text><Text style={{width:54,textAlign:'right',fontSize:10,color:item.recordingBy==='Duy Anh'?colors.amount:item.recordingBy==='Sơn'?colors.successText:colors.dangerText,fontWeight:'800'}}>{item.recordingBy??''}</Text></View>
    {!!item.completionNotes&&<Text style={{fontSize:9,color:colors.ink,marginTop:2}}>Chú thích: {item.completionNotes}</Text>}
    {!!(item.completionEditHistory?.length||item.completionSongEditHistory?.length||item.recorderEditHistory?.length)&&<View style={{flexDirection:'row',flexWrap:'wrap',gap:4,marginTop:5}}><Button compact secondary style={cardActionButtonStyle} title="Lịch sử sửa" onPress={()=>setHistoryEvent(item)}/></View>}
  </Card></PayrollCardPressSurface>;

  const renderCompletedDayColumn=(day:CompletedDayGroup|undefined,index:number)=>day?<View key={day.key} style={{width:'50%',minWidth:0,padding:8,borderRightWidth:index===0?StyleSheet.hairlineWidth:0,borderColor:isDark?'#FFFFFF':'#000000'}}>
    <View style={{backgroundColor:colors.bg,paddingTop:6,paddingBottom:4,marginBottom:4,flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:3}}><Text style={[{fontSize:12,fontWeight:'800',color:isDark?'#4A8CCB':'#0B4A8A'},payrollTodayStyle(day.isToday,isDark)]}>{day.title}:</Text><Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{flexShrink:1,minWidth:0,fontSize:12,fontWeight:'800',color:colors.dangerText}}>{day.amount}</Text></View>
    {day.events.map(event=><View key={event.id}>{renderCompletedCard(event)}</View>)}
  </View>:<View key={`empty-${index}`} style={{width:'50%'}}/>;
  const renderCompletedRow=({item}: {item:CompletedListItem})=><View style={{width:'100%',minWidth:0,flexDirection:'row',borderTopWidth:StyleSheet.hairlineWidth,borderLeftWidth:StyleSheet.hairlineWidth,borderRightWidth:StyleSheet.hairlineWidth,borderColor:isDark?'#FFFFFF':'#000000'}}>{renderCompletedDayColumn(item.left,0)}{renderCompletedDayColumn(item.right,1)}</View>;


  const payrollToolbarControls=useMemo(()=><View style={{width:'100%',flexDirection:'row',alignItems:'center',justifyContent:'center',minWidth:0}}>
    <Pressable accessibilityRole="button" accessibilityLabel={`Lọc theo tháng ${formatVietnamMonth(pickerDate)}`} onPress={()=>{setMonthPickerYear(pickerDate.getFullYear());setShowMonthPicker(true);}} style={{width:isWeb?115:101,paddingVertical:7,paddingHorizontal:7,borderRadius:10,backgroundColor:'transparent',overflow:'hidden',position:'relative',alignItems:'center',justifyContent:'center',flexDirection:'row',gap:5}}>
      <BlurView  blurTarget={Platform.OS==='android'?blurTarget:undefined} blurMethod={Platform.OS==='android'?'dimezisBlurView':'none'} intensity={Platform.OS==='android'?56:42} blurReductionFactor={Platform.OS==='android'?2:undefined} tint={isDark?'dark':'light'} style={[{pointerEvents: "none"}, {position:'absolute',top:0,left:0,right:0,bottom:0,borderRadius:10,overflow:'hidden',backgroundColor:Platform.OS==='android'?(isDark?'rgba(24,32,45,0.30)':'rgba(255,255,255,0.30)'):(isDark?'rgba(24,32,45,0.48)':'rgba(255,255,255,0.48)')}]}/>
      <View style={{width:16,height:16,alignItems:'center',justifyContent:'center'}}><Ionicons name="funnel-outline" size={14} color={colors.ink} style={Platform.OS==='android'?{includeFontPadding:false,transform:[{translateX:5}]}:undefined}/></View><Text numberOfLines={1} style={{fontSize:13,fontWeight:'700',color:colors.ink}}>{formatVietnamMonth(pickerDate)}</Text>
      <View  style={[{pointerEvents: "none"}, {position:'absolute',top:0,left:0,right:0,bottom:0,borderRadius:10,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.border,zIndex:5}]}/>
    </Pressable>
  </View>,[blurTarget,colors.border,colors.ink,isDark,isWeb,pickerDate]);
  useEffect(()=>{if(isFocused)setToolbar('payroll',payrollToolbarControls);},[isFocused,payrollToolbarControls,setToolbar]);
  useEffect(()=>{if(!isFocused)return;return()=>setToolbar('payroll',null);},[isFocused,setToolbar]);

  const recorderSummaryGap=4;
  const recorderNameColumnWidth=windowWidth<420?56:64;
  const recorderAmountColumnWidth=windowWidth<420?56:96;
  const recorderSongColumnWidth=isDesktopWeb?82:54;
  const recorderSalaryColumnWidth=isDesktopWeb?88:72;
  const showSummarySalaryBelow=windowWidth<380;
  const showRecorderSalaryColumn=!showSummarySalaryBelow&&PAID_RECORDERS.some(name=>!!activeAppliedRecorders[name]);
  const payrollHeader=<>
    <View style={{flexDirection:'row',alignItems:'center',justifyContent:'flex-end',marginBottom:10}}><View style={{position:'relative',flexDirection:'row',alignItems:'center',justifyContent:'flex-end',flexShrink:1,alignSelf:isDesktopWeb?'auto':'stretch',width:'100%',minHeight:20}}><Pressable accessibilityRole="button" accessibilityLabel={showPayrollTable?'Thu gọn bảng lương':'Hiện bảng lương'} onPress={()=>setShowPayrollTable(value=>!value)} style={{position:'absolute',left:'50%',marginLeft:-48,zIndex:1,width:96,height:20,paddingHorizontal:8,borderRadius:10,borderWidth:1,borderColor:showPayrollTable?colors.dangerButton:colors.border,backgroundColor:showPayrollTable?colors.dangerButton:colors.secondary,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:5}}><Ionicons name={showPayrollTable?'chevron-up':'chevron-down'} size={14} color={showPayrollTable?colors.onDanger:colors.ink}/><Text style={{fontSize:11,fontWeight:'800',color:showPayrollTable?colors.onDanger:colors.ink}}>{showPayrollTable?'Thu gọn':'Hiện bảng'}</Text></Pressable><Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={{flexShrink:1,maxWidth:isDesktopWeb?142:'32%',textAlign:'right',fontSize:12,fontWeight:'800',color:colors.ink}}>Sơn: {formatAmount(sonTotals.amount)} · {sonTotals.songCount} bài</Text></View></View>
    <DesktopCompactProvider enabled>{showPayrollTable?<View style={{marginBottom:10,padding:1,borderRadius:19,borderWidth:1,borderColor:'#FFFFFF55',backgroundColor:'#0B4A8A',...(Platform.OS==='web'?{boxShadow:`0 4px 10px ${isDark?'rgba(93,162,232,0.16)':'rgba(11,74,138,0.16)'}`}:{shadowColor:isDark?'#5DA2E8':'#0B4A8A',shadowOffset:{width:0,height:4},shadowOpacity:0.16,shadowRadius:10,elevation:4}),...(isDesktopWeb?{width:'100%',maxWidth:980,alignSelf:'center' as const}:{})}}>
    <LinearGradient colors={SKY_BLUE_HEADER_COLORS} start={{x:0,y:0}} end={{x:0,y:1}} style={{padding:isDesktopWeb?14:17,borderRadius:17}}>
      <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8}}>
        <View style={{flexDirection:'row',alignItems:'center',gap:6,flexShrink:1,minWidth:0}}>
          <Text numberOfLines={1} style={{fontSize:14,fontWeight:'800',color:'#FFFFFF',flexShrink:1}}>{formatPayrollMonthTitle(pickerDate)}</Text>

        </View>
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65} style={{flexShrink:1,minWidth:0,textAlign:'right',fontSize:12,fontWeight:'700',color:'#FFFFFF'}}>Tổng thu: {formatAmount(totalAmount)} · {totalSongs} bài</Text>
      </View>
      {monthlyTotalsByRecorder.filter(({name})=>name!=='Sơn').map(({name,amount,songCount,quickTakeDoneSongCount})=>{
        const paid=PAID_RECORDERS.some(item=>item===name);
        const savingPayroll=payrollStatus[name]?.text==='Đang lưu…';
        return <View key={name} style={{marginTop:8,borderTopWidth:1,borderTopColor:colors.border,paddingTop:8}}>
          <View style={{flexDirection:'row',alignItems:'center',gap:recorderSummaryGap}}>
            <Text numberOfLines={1} style={[{width:recorderNameColumnWidth,fontSize:13,fontWeight:'800',color:name==='Duy Anh'||name==='Duy'?payrollRecorderRed:'#FFFFFF',transform:[{translateY:name==='Duy Anh'||name==='Duy'?-2:8}]},payrollTextShadow(name==='Duy Anh'||name==='Duy')]}>{name}</Text>
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={[{flex:1,minWidth:recorderAmountColumnWidth,textAlign:'right',fontSize:isDesktopWeb?12:11,fontWeight:'700',color:colors.dangerText},payrollTextShadow(true)]}>{formatAmount(amount)}</Text>
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={[{width:recorderSongColumnWidth,flexShrink:0,textAlign:'right',fontSize:isDesktopWeb?12:11,fontWeight:'700',color:colors.dangerText},payrollTextShadow(true)]}>· {songCount} bài</Text>
            {showRecorderSalaryColumn&&<View style={{flex:1,minWidth:recorderSalaryColumnWidth}}>{paid&&!!activeAppliedRecorders[name]&&<Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[{width:'100%',textAlign:'right',fontSize:isDesktopWeb?14:12,fontWeight:'800',color:payrollRecorderRed},payrollTextShadow(true)]}>Lương: {formatAmount(salaryOf(name,amount,quickTakeDoneSongCount))}</Text>}</View>}
          </View>
          {showSummarySalaryBelow&&paid&&!!activeAppliedRecorders[name]&&<Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[{marginLeft:recorderNameColumnWidth+recorderSummaryGap,fontSize:12,fontWeight:'800',color:payrollRecorderRed,textAlign:'right'},payrollTextShadow(true)]}>Lương: {formatAmount(salaryOf(name,amount,quickTakeDoneSongCount))}</Text>}
          {name==='Duy Anh'&&quickTakeDoneSongCount>0&&<Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{marginLeft:recorderNameColumnWidth+recorderSummaryGap,fontSize:11,fontWeight:'800',color:colors.successText}}>Lấy nhanh ({quickTakeDoneSongCount} bài) ({formatAmount(quickTakeDoneSongCount*QUICK_TAKE_SONG_BONUS)})</Text>}
          {paid&&renderAbsenceControl(name)}
          {paid&&(isWeb
            ?<View style={{flexDirection:'row',alignItems:'flex-end',gap:6,marginTop:6}}>
              {renderPayrollField(name,'commissionPercent','Hoa hồng')}
              {renderPayrollField(name,'baseSalary','Lương CB')}
              {renderPayrollField(name,'errors','Số lỗi')}
              {renderPayrollField(name,'advance','Ứng trước')}
              {isOwner&&<View style={{height:34,justifyContent:'center',marginBottom:8,transform:[{translateY:-8}]}}><Button compact success style={{width:44,paddingVertical:8,paddingHorizontal:0,marginTop:0,marginBottom:0,borderRadius:6}} labelStyle={{fontSize:8}} title={savingPayroll?'Lưu…':'Áp dụng'} disabled={savingPayroll} onPress={()=>void commitRecorderPayroll(name)}/></View>}
            </View>
            :<View style={{flexDirection:'row',alignItems:'flex-end',gap:4,marginTop:8}}>
              {renderPayrollField(name,'commissionPercent','Hoa hồng')}
              {renderPayrollField(name,'baseSalary','Lương CB')}
              {renderPayrollField(name,'errors','Số lỗi')}
              {renderPayrollField(name,'advance','Ứng trước')}
              {isOwner&&<View style={{height:38,justifyContent:'center',marginBottom:4,transform:[{translateY:-8}]}}><Button success style={{width:44,height:38,justifyContent:'center',marginTop:0,marginBottom:0,paddingHorizontal:0,paddingVertical:0}} labelStyle={{fontSize:8}} title={savingPayroll?'Lưu…':'Áp dụng'} disabled={savingPayroll} onPress={()=>void commitRecorderPayroll(name)}/></View>}
            </View>)}
          {!!payrollStatus[name]&&<Text style={{marginTop:isWeb?-6:2,marginBottom:4,fontSize:isWeb?11:13,fontWeight:'800',textAlign:'right',color:payrollStatus[name].failed?'#FFD1D1':payrollStatus[name].text==='Đã lưu'?'#D1FAE5':'#FFFFFF'}}>{payrollStatus[name].text}</Text>}
        </View>;
      })}
    </LinearGradient>
    </View>:null}</DesktopCompactProvider>
  </>;
  const dailyScheduleToggle=<Pressable accessibilityRole="button" accessibilityLabel={showDailySchedule?'Thu gọn danh sách ngày':'Mở danh sách ngày'} onPress={()=>setOpenDailyScheduleMonth(current=>current===payrollMonth?null:payrollMonth)} style={{alignSelf:'center',marginBottom:showDailySchedule?4:0,paddingHorizontal:12,paddingVertical:6,borderRadius:10,backgroundColor:colors.secondary,flexDirection:'row',alignItems:'center',gap:5}}><Ionicons name={showDailySchedule?'chevron-up':'chevron-down'} size={15} color={colors.ink}/><Text style={{fontSize:12,fontWeight:'700',color:colors.ink}}>{showDailySchedule?'Thu gọn danh sách ngày':'Mở danh sách ngày'}</Text></Pressable>;
  const payrollListHeader=<>{payrollHeader}{dailyScheduleToggle}</>;

  return <DesktopCompactProvider enabled={isDesktopWeb}><View style={[s.page,isWeb?{minHeight:0}:undefined]}>
    <Modal visible={showMonthPicker} transparent animationType="fade" onRequestClose={()=>setShowMonthPicker(false)}><View style={{flex:1,justifyContent:'center',padding:isDesktopWeb?16:24,backgroundColor:'#00000066'}}><Card style={isDesktopWeb?{width:"100%",maxWidth:400,alignSelf:"center"}:undefined}><View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginBottom:12}}><Pressable accessibilityRole="button" onPress={()=>setMonthPickerYear(year=>year-1)} style={{padding:8}}><Text style={{fontSize:24,color:colors.brand}}>‹</Text></Pressable><Text style={{fontSize:20,fontWeight:'800',color:colors.ink}}>{monthPickerYear}</Text><Pressable accessibilityRole="button" onPress={()=>setMonthPickerYear(year=>year+1)} style={{padding:8}}><Text style={{fontSize:24,color:colors.brand}}>›</Text></Pressable></View><View style={{flexDirection:'row',flexWrap:'wrap',gap:8,justifyContent:'center'}}>{Array.from({length:12},(_,month)=><Pressable key={month} accessibilityRole="button" onPress={()=>{setPickerDate(new Date(monthPickerYear,month,15,12));setOpenDailyScheduleMonth(null);setShowMonthPicker(false);}} style={{width:'30%',paddingVertical:11,borderRadius:8,alignItems:'center',backgroundColor:pickerDate.getFullYear()===monthPickerYear&&pickerDate.getMonth()===month?pickerBackground:colors.card,borderWidth:1,borderColor:colors.border}}><Text style={{fontWeight:'700',color:pickerDate.getFullYear()===monthPickerYear&&pickerDate.getMonth()===month?pickerText:colors.ink}}>Tháng {month+1}</Text></Pressable>)}</View><Button secondary title="Hủy" onPress={()=>setShowMonthPicker(false)}/></Card></View></Modal>
    {Platform.OS!=='android'&&<>{payrollHeader}{dailyScheduleToggle}</>}
    <SectionList<CompletedListItem>
      style={{flex:1,minHeight:isWeb?0:undefined}}
      ListHeaderComponent={Platform.OS==='android'?payrollListHeader:undefined}
      showsVerticalScrollIndicator={false}
      removeClippedSubviews={false}
      contentContainerStyle={{flexGrow:1,paddingBottom:getTabBarContentBottomPadding(tabBarHeight,isDesktopWeb)+(isDesktopWeb?160:0)}}
      ref={listRef as React.RefObject<SectionList<CompletedListItem>>}
      onScroll={onScroll}
      onScrollBeginDrag={onScrollBeginDrag}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={onTouchEnd}
      onScrollEndDrag={commitScroll}
      onMomentumScrollEnd={commitScroll}
      onContentSizeChange={onContentSizeChange}
      onLayout={onLayout}
      scrollEventThrottle={16}
      keyboardShouldPersistTaps={Platform.OS==='android'?'handled':'never'}
      stickySectionHeadersEnabled={false}
      initialNumToRender={Platform.OS==='web'?12:16}
      maxToRenderPerBatch={Platform.OS==='web'?6:16}
      windowSize={Platform.OS==='web'?21:21}
      sections={showDailySchedule?listSections:[]}
      keyExtractor={item=>item.key}
      ListEmptyComponent={!showDailySchedule?null:<Text style={s.subtitle}>{loaded?'Không có lịch hoàn tất trong khoảng này.':'Đang tải lịch xong…'}</Text>}
      ListFooterComponent={showDailySchedule?<View style={{width:'100%',borderBottomWidth:StyleSheet.hairlineWidth,borderColor:isDark?'#FFFFFF':'#000000'}}/>:null}
      renderItem={renderCompletedRow}
    />
    <Modal visible={!!actionSheetEvent} transparent animationType="none" onRequestClose={()=>closeActionSheet()}>
      <View style={{flex:1,justifyContent:isDesktopWeb?'center':'flex-end',padding:isDesktopWeb?20:0,backgroundColor:'rgba(2,6,23,0.78)'}}>
        <Pressable accessibilityRole="button" accessibilityLabel="Đóng bảng thao tác" onPress={()=>closeActionSheet()} style={StyleSheet.absoluteFill}/>
        <Animated.View style={{height:actionSheetHeight,width:isDesktopWeb?'100%':undefined,maxWidth:isDesktopWeb?520:undefined,alignSelf:isDesktopWeb?'center':undefined,backgroundColor:colors.card,borderRadius:isDesktopWeb?20:28,borderWidth:isDesktopWeb?1:0,borderTopLeftRadius:isDesktopWeb?20:28,borderTopRightRadius:isDesktopWeb?20:28,borderTopWidth:1,borderTopColor:colors.border,paddingHorizontal:isDesktopWeb?16:20,paddingTop:isDesktopWeb?10:12,paddingBottom:isDesktopWeb?8:10,transform:[{translateY:sheetTranslateY}]}}>
          <View style={{alignItems:'center',marginBottom:18}}>
            <View style={{width:isDesktopWeb?0:42,height:isDesktopWeb?0:4,borderRadius:999,backgroundColor:colors.border,marginBottom:isDesktopWeb?0:18}}/>
            <View style={{width:'100%',flexDirection:'row',alignItems:'center',justifyContent:'space-between'}}>
              <View style={{flex:1}}>
                <Text style={{fontSize:isDesktopWeb?16:20,fontWeight:'800',color:colors.ink}}>Thao tác lịch</Text>
                {!!actionSheetEvent&&<Text numberOfLines={1} style={{marginTop:4,color:colors.muted}}>{(isMultiDayEvent(actionSheetEvent)?eventDateLabel(actionSheetEvent):formatVietnamDateTime(actionSheetEvent.startsAt.toDate()))} · {actionSheetEvent.title}</Text>}
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Đóng" onPress={()=>closeActionSheet()} style={{width:isDesktopWeb?32:38,height:isDesktopWeb?32:38,borderRadius:isDesktopWeb?16:19,alignItems:'center',justifyContent:'center',backgroundColor:colors.secondary}}><Ionicons name="close" size={isDesktopWeb?20:22} color={colors.ink}/></Pressable>
            </View>
          </View>
          <ScrollView style={{flex:1,marginHorizontal:isDesktopWeb?-16:-20}} contentContainerStyle={{paddingBottom:8}} keyboardShouldPersistTaps="handled">
            {canUseQuickWork&&!!actionSheetEvent?.quickTakeSongCount&&<Pressable accessibilityRole="button" accessibilityLabel="Làm nhanh" onPress={()=>setQuickWorkPickerOpen(open=>!open)} style={({pressed})=>[{flexDirection:'row',alignItems:'center',gap:12,paddingHorizontal:isDesktopWeb?16:20,paddingVertical:isDesktopWeb?6:9,minHeight:isDesktopWeb?44:52,backgroundColor:'transparent'},pressed&&{opacity:0.78}]}>
              <View style={{width:24,alignItems:'center'}}><Ionicons name="flash-outline" size={isDesktopWeb?18:20} color={colors.successText}/></View>
              <Text style={{fontSize:isDesktopWeb?14:15,fontWeight:'800',color:colors.successText}}>Làm nhanh</Text>
              <Ionicons name={quickWorkPickerOpen?'chevron-up':'chevron-down'} size={isDesktopWeb?16:18} color={colors.successText}/>
            </Pressable>}
            {canUseQuickWork&&quickWorkPickerOpen&&!!actionSheetEvent?.quickTakeSongCount&&<View style={{paddingHorizontal:isDesktopWeb?16:20,paddingBottom:isDesktopWeb?8:10}}>
              <Text style={{fontSize:13,fontWeight:'700',color:colors.ink,marginBottom:8}}>Chọn số bài làm nhanh</Text>
              <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>
                {Array.from({length:actionSheetEvent.quickTakeSongCount},(_,index)=>index+1).map(count=><Pressable key={count} accessibilityRole="button" accessibilityState={{selected:quickWorkSelection===count}} onPress={()=>setQuickWorkSelection(count)} style={{minWidth:isDesktopWeb?40:44,height:isDesktopWeb?36:40,paddingHorizontal:isDesktopWeb?10:12,borderRadius:9,alignItems:'center',justifyContent:'center',borderWidth:1,borderColor:quickWorkSelection===count?colors.successText:colors.border,backgroundColor:quickWorkSelection===count?colors.successText:colors.secondary}}><Text style={{fontWeight:'800',color:quickWorkSelection===count?'#FFFFFF':colors.ink}}>{count}</Text></Pressable>)}
              </View>
              <Pressable accessibilityRole="button" disabled={quickWorkSelection==null||quickWorkBusy} onPress={()=>void confirmQuickWork()} style={({pressed})=>[{marginTop:isDesktopWeb?8:10,minHeight:isDesktopWeb?38:44,borderRadius:10,alignItems:'center',justifyContent:'center',backgroundColor:quickWorkSelection==null||quickWorkBusy?colors.border:colors.successText},pressed&&quickWorkSelection!=null&&!quickWorkBusy&&{opacity:0.8}]}><Text style={{fontWeight:'800',color:colors.card}}>{quickWorkBusy?'Đang lưu…':'Xác nhận số bài làm nhanh'}</Text></Pressable>
            </View>}
            <Pressable accessibilityRole="button" accessibilityLabel="Sửa lịch" onPress={chooseEditFromSheet} style={({pressed})=>[{flexDirection:'row',alignItems:'center',gap:12,paddingHorizontal:isDesktopWeb?16:20,paddingVertical:isDesktopWeb?6:9,minHeight:isDesktopWeb?44:52,backgroundColor:'transparent'},pressed&&{opacity:0.78}]}>
              <View style={{width:24,alignItems:'center'}}><Ionicons name="create-outline" size={isDesktopWeb?18:20} color={colors.brand}/></View>
              <Text style={{fontSize:isDesktopWeb?14:15,fontWeight:'800',color:colors.ink}}>Sửa lịch</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Xóa lịch" onPress={chooseDeleteFromSheet} style={({pressed})=>[{flexDirection:'row',alignItems:'center',gap:12,paddingHorizontal:isDesktopWeb?16:20,paddingVertical:isDesktopWeb?6:9,minHeight:isDesktopWeb?44:52,backgroundColor:'transparent'},pressed&&{opacity:0.78}]}>
              <View style={{width:24,alignItems:'center'}}><Ionicons name="trash-outline" size={isDesktopWeb?18:20} color={colors.dangerText}/></View>
              <Text style={{fontSize:isDesktopWeb?14:15,fontWeight:'800',color:colors.dangerText}}>Xóa lịch</Text>
            </Pressable>
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
    <Modal visible={!!editing} transparent animationType="fade" onRequestClose={()=>!editingBusy&&setEditing(null)}>
      <KeyboardModalContent active={!!editing} style={{flex:1,justifyContent:'center',padding:24,backgroundColor:'#00000066'}}>
        <Card>
          <Text style={[s.title,{fontSize:22}]}>Sửa lịch xong</Text>
          <View style={{marginBottom:12}}><Text style={{color:colors.ink,fontWeight:'800'}}>{editing&&(isMultiDayEvent(editing)?eventDateLabel(editing):formatVietnamDateTime(editing.startsAt.toDate()))}</Text><Text style={{color:colors.ink,marginTop:3}}>{editing?.title}</Text></View>
          <Button secondary title="Sửa tiền" onPress={()=>setShowAmountEditor(current=>!current)}/>
          {showAmountEditor&&<View><Field placeholder="Nhập số tiền sửa (k)" value={editedAmount} onChangeText={setEditedAmount} keyboardType="numeric" editable={!editingBusy}/><Field placeholder="Lý do sửa tiền" value={editReason} onChangeText={setEditReason} multiline maxLength={500} editable={!editingBusy}/></View>}
          <Button secondary title="Sửa số bài" onPress={()=>setShowSongEditor(current=>!current)}/>
          {showSongEditor&&<View><Field placeholder="Nhập số bài sửa" value={editedSongCount} onChangeText={setEditedSongCount} keyboardType="number-pad" editable={!editingBusy}/><Field placeholder="Lý do sửa số bài" value={songEditReason} onChangeText={setSongEditReason} multiline maxLength={500} editable={!editingBusy}/></View>}
          <Button secondary title="Sửa số bài lấy nhanh" onPress={()=>setShowQuickTakeSongEditor(current=>!current)}/>
          {showQuickTakeSongEditor&&<View><Field placeholder="Số bài lấy nhanh" value={editedQuickTakeSongCount} onChangeText={setEditedQuickTakeSongCount} keyboardType="number-pad" editable={!editingBusy}/><Field placeholder="Lý do sửa số bài lấy nhanh" value={quickTakeSongEditReason} onChangeText={setQuickTakeSongEditReason} multiline maxLength={500} editable={!editingBusy}/></View>}
          <View style={{flexDirection:'row',justifyContent:'center',alignItems:'center',gap:8,marginTop:8}}><Text style={{fontWeight:'800',color:colors.ink}}>Người thu :</Text><Pressable accessibilityRole="button" onPress={()=>setShowRecorderOptions(true)} style={{paddingHorizontal:14,paddingVertical:9,borderRadius:8,backgroundColor:colors.secondary}}><Text style={{color:colors.dangerText,fontWeight:'800'}}>{editedRecorder??editing?.recordingBy??'Chưa chọn'}</Text></Pressable></View>
          {!!editedRecorder&&editedRecorder!==editing?.recordingBy&&<Field placeholder="Lý do đổi người thu" value={recorderEditReason} onChangeText={setRecorderEditReason} multiline maxLength={500} editable={!editingBusy}/>}
          <Button title={editingBusy?'Đang lưu…':'Sửa'} onPress={()=>void confirmEdit()} disabled={editingBusy}/><Button secondary title="Hủy" onPress={()=>setEditing(null)} disabled={editingBusy}/>
        </Card>
      </KeyboardModalContent>
    </Modal>
    <Modal visible={showRecorderOptions} transparent animationType="slide" onRequestClose={()=>setShowRecorderOptions(false)}><View style={{flex:1,justifyContent:'center',padding:isDesktopWeb?16:24,backgroundColor:'#00000066'}}><Card style={isDesktopWeb?{width:"100%",maxWidth:420,alignSelf:"center"}:undefined}><Text style={[s.title,{fontSize:22}]}>Chọn người thu</Text>{(['Sơn','Duy Anh','Duy'] as const).filter(name=>name!==(editedRecorder??editing?.recordingBy)).map(name=><Pressable key={name} accessibilityRole="button" onPress={()=>{setEditedRecorder(name);setShowRecorderOptions(false);}} style={{alignItems:'center',paddingVertical:isDesktopWeb?9:14,borderBottomWidth:1,borderBottomColor:colors.border}}><Text style={{color:colors.dangerText,fontSize:isDesktopWeb?15:18,fontWeight:'800'}}>{name}</Text></Pressable>)}<Button secondary title="Hủy" onPress={()=>setShowRecorderOptions(false)}/></Card></View></Modal>
    <Modal visible={!!historyEvent} transparent animationType="fade" onRequestClose={()=>setHistoryEvent(null)}><View style={{flex:1,justifyContent:'center',padding:isDesktopWeb?16:24,backgroundColor:'#00000066'}}><Card style={isDesktopWeb?{width:"100%",maxWidth:640,alignSelf:"center"}:undefined}><Text style={[s.title,{fontSize:22}]}>Lịch sử sửa</Text><View style={{marginBottom:12}}><Text style={{color:colors.ink,fontWeight:'800'}}>{historyEvent&&(isMultiDayEvent(historyEvent)?eventDateLabel(historyEvent):formatVietnamDateTime(historyEvent.startsAt.toDate()))}</Text><Text style={{color:colors.ink,marginTop:3}}>{historyEvent?.title}</Text></View>{historyEvent&&editHistory(historyEvent).map((edit,index)=><View key={`${edit.kind}-${edit.editedAt.toMillis()}-${index}`} style={{paddingVertical:isDesktopWeb?8:10,borderBottomWidth:1,borderBottomColor:colors.border}}><Text style={{fontWeight:'800',color:colors.ink}}>{edit.kind}: {edit.before} → {edit.after}</Text><Text style={{color:colors.ink,marginTop:3}}>Lý do: {edit.reason}</Text><Text style={{color:colors.muted,marginTop:3}}>{formatVietnamDateTime(edit.editedAt.toDate())}</Text></View>)}<Button secondary title="Đóng" onPress={()=>setHistoryEvent(null)}/></Card></View></Modal>
    <Modal visible={!!deleting} transparent animationType="fade" onRequestClose={()=>!deletingBusy&&setDeleting(null)}><KeyboardModalContent active={!!deleting} style={{flex:1,justifyContent:'center',padding:isDesktopWeb?16:24,backgroundColor:'#00000066'}}><Card style={isDesktopWeb?{width:"100%",maxWidth:520,alignSelf:"center"}:undefined}><Text style={[s.title,{fontSize:22}]}>Xóa lịch xong</Text><Text style={s.subtitle}>{deleting?.title}</Text><Field placeholder="Chú thích xóa" value={deletionNote} onChangeText={setDeletionNote} multiline maxLength={500} editable={!deletingBusy}/><Button danger title={deletingBusy?'Đang xóa…':'Xóa'} onPress={()=>void confirmDelete()} disabled={deletingBusy}/><Button secondary title="Hủy" onPress={()=>setDeleting(null)} disabled={deletingBusy}/></Card></KeyboardModalContent></Modal>
    <ScrollToTopButton visible={showTop} onPress={scrollToTop}/>
  </View></DesktopCompactProvider>;
}
