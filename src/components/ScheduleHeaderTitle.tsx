import {Platform, Text, View, type TextStyle} from 'react-native';
import {usePathname} from 'expo-router';
import {darkTheme} from '@/context/ThemeContext';

const VIETNAM_TIME_ZONE = 'Asia/Ho_Chi_Minh';

export function headerTextEffect():TextStyle{
  if(Platform.OS==='web')return {WebkitTextStrokeWidth:0.8,WebkitTextStrokeColor:'#000000',textShadow:'0 0.8px 0.8px #00000099'} as TextStyle;
  return {
    textShadowColor:'#00000099',
    textShadowOffset:{width:0,height:0.8},
    textShadowRadius:0.8,
  };
}

const pageTitleStyle:TextStyle={fontSize:14.4,fontWeight:'800',textTransform:'uppercase',fontFamily:'BeVietnamPro_800ExtraBold',letterSpacing:0.16,textAlign:'center'};
const pageTitleOutline:TextStyle={
  ...(Platform.OS==='web'?{WebkitTextStrokeWidth:0.8,WebkitTextStrokeColor:'#0B4A8A',textShadow:'0 0 1.1px #0B4A8A'} as TextStyle:{textShadowColor:'#0B4A8A',textShadowOffset:{width:0,height:0},textShadowRadius:1.1}),
  color:'#0B4A8A',
};

function formatDate(now: Date) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: VIETNAM_TIME_ZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(now);
}

export function ScheduleHeaderTitle() {
  const pathname=usePathname();
  const now = new Date();

  const title=pathname==='/schedule'?'Lịch hẹn'
    :pathname==='/projects'?'Dự án'
    :pathname==='/trash'?'Rác lưu trữ'
    :pathname==='/audio-detector'?'Pitch / Key'
    :pathname.endsWith('/events/new')?'Lịch hẹn mới'
    :pathname.includes('/events/')?'Chi tiết lịch'
    :pathname==='/payroll'?'Bảng lương'
    :pathname==='/settings'?'Cài đặt'
    :pathname.startsWith('/projects/')?'Lịch hẹn'
    :'App đặt lịch';

  return <View style={{alignItems:'center'}}>
     <View style={{position:'relative',alignItems:'center'}}>
       <Text accessible={false}  style={[{pointerEvents: "none"}, [pageTitleStyle,pageTitleOutline,{position:'absolute',top:0,left:0,right:0}]]}>{title}</Text>
       <Text style={[pageTitleStyle,{color:'#FFFFFF',...(Platform.OS==='web'?{textShadow:'0 0.8px 1.6px #00000066'} as TextStyle:{textShadowColor:'#00000066',textShadowOffset:{width:0,height:0.8},textShadowRadius:1.6})}]}>{title}</Text>
     </View>
     <Text style={[headerTextEffect(),{fontSize:9.6,fontWeight:'800',fontFamily:'BeVietnamPro_800ExtraBold',color:darkTheme.dangerText,marginTop:1}]}>{formatDate(now)}</Text>
  </View>;
}
