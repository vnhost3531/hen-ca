import {Pressable, ScrollView, Text, View} from 'react-native';
import {useTheme} from '@/context/ThemeContext';
import type {ProjectEvent} from '@/lib/types';
import {eventDayRange,eventDateLabel,isMultiDayEvent} from '@/lib/multiDayEvents';
import {vietnamDayNumber} from '@/lib/vietnamTime';

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
// Vietnam has no daylight saving, so a wall-clock day maps straight to a UTC day number.
const dayNumber = (year: number, month: number, day: number) => Date.UTC(year, month, day) / 86400000;

export type MonthDayStat = {done: number; remaining: number};

export function MonthGrid({month, selectedDay, stats, onSelectDay, onChangeMonth, onViewMonth, rangeEvents = []}: {
  month: Date;
  selectedDay: Date;
  stats: Map<number, MonthDayStat>;
  rangeEvents?: ProjectEvent[];
  onSelectDay: (day: Date) => void;
  onChangeMonth: (next: Date) => void;
  onViewMonth: () => void;
}) {
  const {colors,isDark} = useTheme();
  const pickerBackground=isDark?colors.secondaryBorder:'#8894A6';
  const pickerText=isDark?colors.ink:'#FFFFFF';
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const firstWeekday = (new Date(year, monthIndex, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const cells: (number|null)[] = [
    ...Array.from({length: firstWeekday}, () => null),
    ...Array.from({length: daysInMonth}, (_, index) => index + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);
  const monthTitle = month.toLocaleDateString('vi-VN', {month: 'long', year: 'numeric'});
  const today = vietnamDayNumber(new Date());

  return <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{gap:6,paddingBottom:8}}>
    <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between'}}>
      <Pressable accessibilityRole="button" accessibilityLabel="Tháng trước" onPress={()=>onChangeMonth(new Date(year, monthIndex - 1, 1))} style={{width:35,height:29,alignItems:'center',justifyContent:'center',borderRadius:6,backgroundColor:pickerBackground}}><Text style={{fontSize:16,color:pickerText}}>‹</Text></Pressable>
      <View style={{flex:1,alignItems:'center',gap:2}}><Text style={{fontSize:12,fontWeight:'800',color:colors.ink,textTransform:'capitalize'}}>{monthTitle}</Text><Pressable accessibilityRole="button" accessibilityLabel={`Xem lịch tháng ${monthTitle}`} onPress={onViewMonth}><Text style={{fontSize:9,fontWeight:'800',color:colors.brand}}>Xem cả tháng</Text></Pressable></View>
      <Pressable accessibilityRole="button" accessibilityLabel="Tháng sau" onPress={()=>onChangeMonth(new Date(year, monthIndex + 1, 1))} style={{width:35,height:29,alignItems:'center',justifyContent:'center',borderRadius:6,backgroundColor:pickerBackground}}><Text style={{fontSize:16,color:pickerText}}>›</Text></Pressable>
    </View>
    <View style={{flexDirection:'row'}}>{WEEKDAYS.map(label=><Text key={label} style={{width:`${100/7}%`,textAlign:'center',fontSize:9,fontWeight:'700',color:colors.muted}}>{label}</Text>)}</View>
    {Array.from({length:cells.length/7},(_,week)=>{
      const weekStart=dayNumber(year,monthIndex,1)-firstWeekday+week*7;
      const monthStart=dayNumber(year,monthIndex,1),monthEnd=monthStart+daysInMonth-1;
      const ranges=rangeEvents.filter(isMultiDayEvent).map(event=>({event,...eventDayRange(event)}))
        .filter(range=>range.first<=Math.min(weekStart+6,monthEnd)&&range.last>=Math.max(weekStart,monthStart))
        .sort((a,b)=>a.first-b.first||b.last-a.last||a.event.id.localeCompare(b.event.id));
      const laneEnds:number[]=[];
      const strips=ranges.map(range=>{
        const start=Math.max(range.first,weekStart,monthStart),end=Math.min(range.last,weekStart+6,monthEnd);
        let lane=laneEnds.findIndex(last=>last<start);
        if(lane<0)lane=laneEnds.length;
        laneEnds[lane]=end;
        return {...range,start,end,lane};
      });
      const hidden=strips.filter(strip=>strip.lane>=2).length;
      return <View key={week} style={{marginBottom:6}}>
        <View style={{flexDirection:'row'}}>{cells.slice(week*7,week*7+7).map((day,index)=>{
          if(day===null)return <View key={`empty-${index}`} style={{width:`${100/7}%`,height:43}}/>;
          const stat=stats.get(dayNumber(year,monthIndex,day));
          const selected=selectedDay.getFullYear()===year&&selectedDay.getMonth()===monthIndex&&selectedDay.getDate()===day;
          const isToday=dayNumber(year,monthIndex,day)===today;
          return <Pressable key={day} accessibilityRole="button" accessibilityLabel={`${day} ${monthTitle}${stat?`, ${stat.done} lịch đã thu xong, ${stat.remaining} lịch còn lại`:''}`} onPress={()=>onSelectDay(new Date(year,monthIndex,day,12))} style={{width:`${100/7}%`,height:43,alignItems:'center',justifyContent:'center',gap:2}}>
            <View style={{width:27,height:27,borderRadius:14,alignItems:'center',justifyContent:'center',backgroundColor:selected?colors.brand:isToday?colors.secondary:undefined,borderWidth:isToday&&!selected?1:0,borderColor:colors.brand}}>
              <Text style={{fontSize:10,fontWeight:'700',color:selected?'#FFFFFF':colors.ink}}>{day}</Text>
            </View>
            {stat&&stat.done+stat.remaining>0?<View style={{height:11,flexDirection:'row',alignItems:'center',gap:2}}>{stat.done>0&&<View style={{minWidth:13,paddingHorizontal:2,borderRadius:3,alignItems:'center',justifyContent:'center',backgroundColor:colors.successButton}}><Text style={{fontSize:7,fontWeight:'800',color:'#FFFFFF'}}>{stat.done}</Text></View>}{stat.remaining>0&&<View style={{minWidth:13,paddingHorizontal:2,borderRadius:3,alignItems:'center',justifyContent:'center',backgroundColor:colors.dangerButton}}><Text style={{fontSize:7,fontWeight:'800',color:'#FFFFFF'}}>{stat.remaining}</Text></View>}</View>:<View style={{height:11}}/>}
          </Pressable>;
        })}</View>
        {strips.length>0&&<View style={{height:Math.min(2,laneEnds.length)*23,position:'relative'}}>{strips.filter(strip=>strip.lane<2).map(strip=>{
          const color=strip.event.status==='cancelled'?colors.muted:strip.event.status==='completed'?colors.successText:colors.brand;
          return <Pressable key={strip.event.id} accessibilityRole="button" accessibilityLabel={`${strip.event.title}, ${eventDateLabel(strip.event)}, ${strip.count} ngày`} onPress={()=>onSelectDay(new Date(year,monthIndex,strip.start-monthStart+1,12))} style={{position:'absolute',left:`${(strip.start-weekStart)/7*100}%`,width:`${(strip.end-strip.start+1)/7*100}%`,top:strip.lane*23,height:20,paddingHorizontal:5,borderTopLeftRadius:strip.start===strip.first?9:2,borderBottomLeftRadius:strip.start===strip.first?9:2,borderTopRightRadius:strip.end===strip.last?9:2,borderBottomRightRadius:strip.end===strip.last?9:2,borderLeftWidth:3,borderLeftColor:color,backgroundColor:isDark?'#292445':'#EDE7FF',justifyContent:'center'}}>
            <Text numberOfLines={1} style={{color,fontSize:9,fontWeight:'700'}}>{strip.start>strip.first?'‹ ':''}{strip.event.title}{strip.end<strip.last?' ›':''}</Text>
          </Pressable>;
        })}</View>}
        {hidden>0&&<Pressable accessibilityRole="button" onPress={onViewMonth}><Text style={{fontSize:10,color:colors.brand,textAlign:'right',paddingTop:3}}>+{hidden} lịch nhiều ngày · Xem thêm</Text></Pressable>}
      </View>;
    })}
    <Text style={{fontSize:9,color:colors.muted}}>Xanh: số lịch đã thu xong · Đỏ: số lịch còn lại. Chạm một ngày để lọc lịch theo ngày.</Text>
  </ScrollView>;
}
