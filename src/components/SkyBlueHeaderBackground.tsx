import {LinearGradient} from 'expo-linear-gradient';
import {StyleSheet, View, type StyleProp, type ViewStyle} from 'react-native';

export const SKY_BLUE_HEADER_COLORS:[string,string]=['#5DA2E8','#0B4A8A'];

const styles=StyleSheet.create({
  headerBackground:{position:'absolute',top:0,left:0,right:0},
  cloudLayer:{position:'absolute',top:0,left:0,right:0,bottom:0},
  cloud:{position:'absolute',width:112,height:30},
  cloudBase:{position:'absolute',left:0,right:0,bottom:0,height:18,borderRadius:12},
  cloudPuff:{position:'absolute',bottom:8,borderRadius:999},
});

function Cloud({color,style}:{color:string;style?:StyleProp<ViewStyle>}){
  return <View  style={[{pointerEvents: "none"}, [styles.cloud,style]]}>
    <View style={[styles.cloudBase,{backgroundColor:color}]}/>
    <View style={[styles.cloudPuff,{backgroundColor:color,width:34,height:34,left:18}]}/>
    <View style={[styles.cloudPuff,{backgroundColor:color,width:44,height:44,left:42,bottom:6}]}/>
    <View style={[styles.cloudPuff,{backgroundColor:color,width:28,height:28,right:16}]}/>
  </View>;
}

export function SkyBlueHeaderBackground({dark=false,bottomInset=0,height}:{dark?:boolean;bottomInset?:number;height?:number}) {
  const colors=SKY_BLUE_HEADER_COLORS;
  const cloudColor=dark?'#FFFFFFA8':'#FFFFFFC2';
  const backgroundStyle=height===undefined?[StyleSheet.absoluteFill,bottomInset>0&&{bottom:bottomInset}]:[styles.headerBackground,{height}];
  return <LinearGradient  colors={colors} start={{x:0,y:0}} end={{x:0,y:1}} style={[{pointerEvents: "none"}, backgroundStyle]}>
    <View  style={[{pointerEvents: "none"}, styles.cloudLayer]}>
      <Cloud color={cloudColor} style={{left:'-4%',top:30,transform:[{scale:0.72}],opacity:0.85}}/>
      <Cloud color={cloudColor} style={{left:'43%',top:18,transform:[{scale:0.5}],opacity:0.62}}/>
      <Cloud color={cloudColor} style={{right:'-3%',top:56,transform:[{scale:0.62}],opacity:0.72}}/>
    </View>
  </LinearGradient>;
}
