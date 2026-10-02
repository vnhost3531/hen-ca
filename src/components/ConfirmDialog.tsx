import {Platform, Pressable, Text, useWindowDimensions, View} from 'react-native';
import {SafeAreaModal as Modal} from '@/components/SafeAreaModal';
import {useTheme} from '@/context/ThemeContext';

type ConfirmAction={title:string;onPress:()=>void;danger?:boolean;dark?:boolean;disabled?:boolean};

export function ConfirmDialog({visible,title,message,actions,onCancel,cancelDisabled=false}:{visible:boolean;title:string;message:string;actions:ConfirmAction[];onCancel:()=>void;cancelDisabled?:boolean}){
  const {colors}=useTheme();
  const {width}=useWindowDimensions();
  const desktopWeb=Platform.OS==='web'&&width>=1024;
  return <Modal visible={visible} transparent animationType="fade" onRequestClose={()=>{if(!cancelDisabled)onCancel();}}><View style={{flex:1,justifyContent:'center',padding:desktopWeb?16:24,backgroundColor:'#00000066'}}><View style={[{backgroundColor:colors.card,borderRadius:12,padding:desktopWeb?14:16},desktopWeb&&{width:'100%',maxWidth:480,alignSelf:'center'}]}><Text style={{fontSize:18,fontWeight:'800',color:colors.ink}}>{title}</Text><Text style={{marginTop:6,color:colors.muted}}>{message}</Text><View style={{flexDirection:'row',gap:6,marginTop:16}}>{actions.map(action=><Pressable key={action.title} accessibilityRole="button" accessibilityState={{disabled:!!action.disabled}} disabled={action.disabled} onPress={action.onPress} style={{flex:1,minWidth:0,alignItems:'center',paddingHorizontal:6,paddingVertical:desktopWeb?8:10,borderRadius:8,backgroundColor:action.dark?'#374151':action.danger?'#DC2626':colors.brand,opacity:action.disabled?0.55:1}}><Text numberOfLines={1} style={{fontSize:desktopWeb?13:14,fontWeight:'700',color:'#FFFFFF'}}>{action.title}</Text></Pressable>)}<Pressable accessibilityRole="button" accessibilityState={{disabled:cancelDisabled}} disabled={cancelDisabled} onPress={onCancel} style={{flex:1,minWidth:0,alignItems:'center',paddingHorizontal:6,paddingVertical:10,borderRadius:8,backgroundColor:colors.secondary,opacity:cancelDisabled?0.55:1}}><Text numberOfLines={1} style={{fontSize:desktopWeb?13:14,fontWeight:'700',color:colors.brand}}>Hủy</Text></Pressable></View></View></View></Modal>;
}
