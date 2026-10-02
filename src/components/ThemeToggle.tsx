import {Pressable,Text} from 'react-native';
import {useTheme} from '@/context/ThemeContext';

const ICONS={system:'◐',light:'☀',dark:'☾'} as const;

export function ThemeToggle({scale=1}:{scale?:number}){
  const{mode,colors,themeLabel,cycleTheme}=useTheme();
  const size=44*scale;
  return <Pressable accessibilityRole="button" accessibilityLabel={`Giao diện: ${themeLabel}. Chạm để đổi`} onPress={cycleTheme} style={({pressed})=>[{width:size,height:size,borderRadius:size/2,alignItems:'center',justifyContent:'center',backgroundColor:colors.secondary,borderWidth:1,borderColor:colors.border},pressed&&{opacity:0.8,transform:[{scale:0.94}]}]}><Text style={{fontSize:22*scale,color:colors.ink}}>{ICONS[mode]}</Text></Pressable>;
}
