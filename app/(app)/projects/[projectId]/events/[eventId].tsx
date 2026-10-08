import {useCallback, useEffect, useMemo, useState} from 'react';
import {AppState, Platform, Text, useWindowDimensions, View} from 'react-native';
import {useFocusEffect, useLocalSearchParams} from 'expo-router';
import {EventJourney} from '@/components/EventJourney';
import {isMultiDayEvent} from '@/lib/multiDayEvents';
import {EventComments} from '@/components/EventComments';
import { Card, useAppStyles } from '@/components/ui';
import {useTheme} from '@/context/ThemeContext';
import { EVENT_LABELS, ProjectEvent } from '@/lib/types';
import {COMMON_EVENTS_PROJECT_ID, subscribeEvent} from '@/services/events';
import {appointmentTimeColor,nextAppointmentColorChangeAt} from '@/lib/eventPresentation';
import { formatVietnamDateTime, startOfVietnamDay } from '@/lib/vietnamTime';

export default function EventDetail() {
  const s=useAppStyles();
  const {colors}=useTheme();
  const {width}=useWindowDimensions();
  const desktopWeb=Platform.OS==='web'&&width>=1024;
  const { projectId:routeProjectId, eventId } = useLocalSearchParams<{projectId?:string;eventId:string}>();
  const projectId=routeProjectId??COMMON_EVENTS_PROJECT_ID;
  const [event, setEvent] = useState<ProjectEvent | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [now, setNow] = useState(()=>Date.now());
  const nextTimeChangeAt=useMemo(()=>event?(isMultiDayEvent(event)?startOfVietnamDay(new Date(now)).getTime()+86400000:nextAppointmentColorChangeAt(event.startsAt.toDate(),now)):undefined,[event,now]);
  useEffect(() => subscribeEvent(projectId,eventId,value => {setEvent(value);setLoaded(true);}), [projectId,eventId]);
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

  if (!event) return <View style={s.page}>
    <Text style={s.subtitle}>{loaded ? 'Lịch hẹn đã bị xóa hoặc không còn tồn tại.' : 'Đang tải lịch hẹn…'}</Text>
  </View>;

  const header = <View>
    <Card style={desktopWeb?{width:'100%',maxWidth:760,alignSelf:'center'}:undefined}>
      <Text style={{fontSize:20,fontWeight:'700',color:colors.ink}}>Khách hàng: {event.title}{event.status==='completed'&&event.type?` - ${EVENT_LABELS[event.type]}${event.type==='group'&&event.groupSize?`(${event.groupSize})`:''}${event.type==='group'&&event.description?` (${event.description})`:''}`:''}</Text>
      {isMultiDayEvent(event)?<EventJourney title={event.title} startsAt={event.startsAt.toDate()} endsAt={event.endsAt!.toDate()} status={event.status} now={now}/>:<Text style={{fontWeight:'800',color:appointmentTimeColor(event.startsAt.toDate(),now)}}>{formatVietnamDateTime(event.startsAt.toDate())}</Text>}
      <View style={{borderWidth:1,borderColor:colors.border,borderRadius:12,backgroundColor:colors.description,padding:12,marginTop:12,marginBottom:8}}>
        <Text style={{fontSize:14,fontWeight:'700',marginBottom:4,color:colors.ink}}>Mô tả</Text>
        <Text style={{fontSize:16,color:colors.descriptionText}}>{event.description || 'Không có mô tả'}</Text>
      </View>
    </Card>
  </View>;

  return <View style={[s.page,{paddingBottom:0}]}><EventComments projectId={projectId} eventId={eventId} header={header}/></View>;
}
