import {useState} from 'react';
import {Text, View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {LinearGradient} from 'expo-linear-gradient';
import {useTheme} from '@/context/ThemeContext';
import {SKY_BLUE_HEADER_COLORS} from '@/components/SkyBlueHeaderBackground';
import {vietnamDayNumber} from '@/lib/vietnamTime';
import type {EventStatus} from '@/lib/types';

type Props = {title: string; startsAt: Date; endsAt: Date; status?: EventStatus; now?: number; compact?: boolean; displayDay?: number};

/** Ticket for one appointment, with a duration stub and date markers. */
export function EventJourney({title, startsAt, endsAt, status, now: providedNow, compact = false, displayDay}: Props) {
  const {colors, isDark} = useTheme();
  const ticketInk=isDark?'#FFFFFF':'#172033';
  const ticketMuted=isDark?'#DDEBFA':'#233D59';
  const [initialNow] = useState(() => Date.now());
  const now = providedNow ?? initialNow;
  const first = vietnamDayNumber(startsAt), last = vietnamDayNumber(new Date(endsAt.getTime() - 1));
  const today = vietnamDayNumber(new Date(now)), count = last - first + 1;
  const focus = displayDay ?? today;
  const active = today >= first && today <= last;
  const label = status === 'cancelled' ? 'Đã hủy' : status === 'completed' ? 'Đã hoàn tất' : active ? 'Đang diễn ra' : today < first ? 'Sắp tới' : 'Đã kết thúc';
  const size=(value:number)=>compact?Math.round(value*2/3):value;
  const font=(value:number)=>Math.max(8,size(value));
  const caption = focus >= first && focus <= last ? `Ngày ${focus - first + 1}/${count}` : today < first ? `Sau ${first - today} ngày` : 'Đã kết thúc';
  const days = count <= 5 ? Array.from({length: count}, (_, index) => first + index) : [first, first + 1, null, last - 1, last];
  const crossMonth = new Date(first * 86400000).getUTCMonth() !== new Date(last * 86400000).getUTCMonth();
  return <LinearGradient colors={[`${SKY_BLUE_HEADER_COLORS[0]}99`,`${SKY_BLUE_HEADER_COLORS[1]}99`]} start={{x: 0, y: 0}} end={{x: 0, y: 1}} style={{borderRadius: size(18), overflow: 'hidden'}}>
    <View pointerEvents="none" style={{position:'absolute',top:0,left:0,right:0,bottom:0,borderRadius:size(18),borderWidth:1,borderColor:`${SKY_BLUE_HEADER_COLORS[0]}66`}}/>
    <View style={{flexDirection: 'row', minHeight: size(compact ? 118 : 136)}}>
      <View style={{flex: 1, minWidth: 0, padding: size(compact ? 12 : 16), gap: size(9)}}>
        <View style={{flexDirection: 'row', alignItems: 'center', gap: size(6)}}>
          <Ionicons name="ticket-outline" size={size(14)} color={ticketInk}/>
          <Text style={{fontSize: font(9), fontWeight: '800', letterSpacing: .8, color: ticketInk}}>LỊCH NHIỀU NGÀY</Text>
        </View>
        <Text numberOfLines={2} style={{fontSize: font(compact ? 16 : 19), lineHeight: size(compact ? 21 : 25), fontWeight: '800', color: ticketInk}}>{title.trim() || 'Tên khách hàng'}</Text>
        {!crossMonth&&<Text style={{fontSize:font(10),color:ticketMuted}}>Tháng {new Date(first * 86400000).getUTCMonth()+1}/{new Date(first * 86400000).getUTCFullYear()}</Text>}
        <View style={{flexDirection: 'row', alignItems: 'center', gap: size(5), flexWrap: 'wrap'}}>
          {days.map((day, index) => day === null ? <Text key={`gap-${index}`} style={{color: ticketMuted}}>…</Text> : <View key={day} style={{minWidth: size(crossMonth ? 38 : 26), paddingHorizontal: size(5), height: size(26), borderRadius: size(13), alignItems: 'center', justifyContent: 'center', backgroundColor: day === today && active ? '#FFFFFF' : 'rgba(255,255,255,0.18)'}}>
            <Text style={{fontSize: font(10), fontWeight: day === today ? '800' : '500', color: day === today && active ? '#0B4A8A' : ticketInk}}>{new Date(day * 86400000).getUTCDate()}{crossMonth ? `/${new Date(day * 86400000).getUTCMonth() + 1}` : ''}</Text>
          </View>)}
        </View>
      </View>
      <View style={{width: size(96), paddingHorizontal: size(9), paddingVertical: size(13), borderLeftWidth: 1, borderStyle: 'dashed', borderLeftColor: 'rgba(255,255,255,0.45)', alignItems: 'center', justifyContent: 'space-between', gap: size(9)}}>
        <Text style={{fontSize: font(10), fontWeight: '800', textAlign: 'center', color: ticketInk}}>{label}</Text>
        <View style={{alignItems: 'center'}}><Text style={{fontSize: font(27), lineHeight: size(32), fontWeight: '800', color: ticketInk}}>{count}</Text><Text style={{fontSize: font(9), fontWeight: '700', letterSpacing: 1, color: ticketMuted}}>NGÀY</Text></View>
        <Text style={{fontSize: font(10), fontWeight: '700', textAlign: 'center', color: ticketInk}}>{caption}</Text>
      </View>
    </View>
    {[-size(9), undefined].map((left, index) => <View key={index} pointerEvents="none" style={{position: 'absolute', top: '50%', marginTop: -size(9), left, right: index === 1 ? -size(9) : undefined, width: size(18), height: size(18), borderRadius: size(9), backgroundColor: colors.bg}}/>)}
  </LinearGradient>;
}
