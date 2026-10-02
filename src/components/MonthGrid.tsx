import {Pressable, Text, View} from 'react-native';
import {useTheme} from '@/context/ThemeContext';
import {vietnamDayNumber} from '@/lib/vietnamTime';

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
// Vietnam has no daylight saving, so a wall-clock day maps straight to a UTC day number.
const dayNumber = (year: number, month: number, day: number) => Date.UTC(year, month, day) / 86400000;

export type MonthDayStat = {done: number; remaining: number};

export function MonthGrid({month, selectedDay, stats, onSelectDay, onChangeMonth, onViewMonth}: {
  month: Date;
  selectedDay: Date;
  stats: Map<number, MonthDayStat>;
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

  return <View style={{gap:6}}>
    <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between'}}>
      <Pressable accessibilityRole="button" accessibilityLabel="Tháng trước" onPress={()=>onChangeMonth(new Date(year, monthIndex - 1, 1))} style={{width:35,height:29,alignItems:'center',justifyContent:'center',borderRadius:6,backgroundColor:pickerBackground}}><Text style={{fontSize:16,color:pickerText}}>‹</Text></Pressable>
      <View style={{flex:1,alignItems:'center',gap:2}}><Text style={{fontSize:12,fontWeight:'800',color:colors.ink,textTransform:'capitalize'}}>{monthTitle}</Text><Pressable accessibilityRole="button" accessibilityLabel={`Xem lịch tháng ${monthTitle}`} onPress={onViewMonth}><Text style={{fontSize:9,fontWeight:'800',color:colors.brand}}>Xem cả tháng</Text></Pressable></View>
      <Pressable accessibilityRole="button" accessibilityLabel="Tháng sau" onPress={()=>onChangeMonth(new Date(year, monthIndex + 1, 1))} style={{width:35,height:29,alignItems:'center',justifyContent:'center',borderRadius:6,backgroundColor:pickerBackground}}><Text style={{fontSize:16,color:pickerText}}>›</Text></Pressable>
    </View>
    <View style={{flexDirection:'row'}}>{WEEKDAYS.map(label=><Text key={label} style={{width:`${100/7}%`,textAlign:'center',fontSize:9,fontWeight:'700',color:colors.muted}}>{label}</Text>)}</View>
    <View style={{flexDirection:'row',flexWrap:'wrap'}}>
      {cells.map((day,index)=>{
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
      })}
    </View>
    <Text style={{fontSize:9,color:colors.muted}}>Xanh: số lịch đã thu xong · Đỏ: số lịch còn lại. Chạm một ngày để lọc lịch theo ngày.</Text>
  </View>;
}
