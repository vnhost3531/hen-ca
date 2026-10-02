import {Stack} from 'expo-router';
import {Platform, useWindowDimensions, View} from 'react-native';
import {ChatSidebar} from '@/components/ChatSidebar';
import {useTheme} from '@/context/ThemeContext';
import {ChatHeaderBackgroundProvider} from '@/context/ChatHeaderBackgroundContext';
import {AppBlurTargetScreen} from '@/components/AppBlurTargetScreen';

export default function ChatLayout(){
  const {colors}=useTheme();
  const {width}=useWindowDimensions();
  const desktop=Platform.OS==='web'&&width>=1024;
  const chatStack=<Stack screenOptions={{headerShown:false,freezeOnBlur:true,animation:'none',contentStyle:{backgroundColor:colors.bg}}}/>;
  if(!desktop)return <AppBlurTargetScreen route="chat"><ChatHeaderBackgroundProvider>{chatStack}</ChatHeaderBackgroundProvider></AppBlurTargetScreen>;
  return <AppBlurTargetScreen route="chat"><ChatHeaderBackgroundProvider><View style={{flex:1,minWidth:0,flexDirection:'row',backgroundColor:colors.bg}}>
    <ChatSidebar/>
    <View style={{flex:1,minWidth:0}}>{chatStack}</View>
  </View></ChatHeaderBackgroundProvider></AppBlurTargetScreen>;
}
