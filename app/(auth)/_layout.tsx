import {Platform, Text, View} from 'react-native';
import {Stack} from 'expo-router';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {ThemeToggle} from '@/components/ThemeToggle';
import {SkyBlueHeaderBackground} from '@/components/SkyBlueHeaderBackground';
import {APP_PAGE_OVERLAP,APP_PAGE_RADIUS,AppPageShell} from '@/components/AppPageShell';
import {APP_HEADER_HEIGHT} from '@/components/AppHeaderBar';
import {useTheme} from '@/context/ThemeContext';
import {WebRouteFade} from '@/components/WebRouteFade';

function AuthHeaderBar(){
  const insets=useSafeAreaInsets();
  return <View style={{height:APP_HEADER_HEIGHT+insets.top,paddingTop:insets.top,position:'relative',zIndex:20,elevation:20}}>
    <View style={{flex:1,flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingHorizontal:12}}>
      <View style={{width:108,alignItems:'flex-start'}}>
      </View>
      <Text style={{fontWeight:'800',fontFamily:'BeVietnamPro_800ExtraBold',textTransform:'uppercase',color:'#FFFFFF'}}>Đăng nhập</Text>
      <View style={{width:108,alignItems:'flex-end'}}><ThemeToggle/></View>
    </View>
  </View>;
}

export default function AuthLayout(){
  const {isDark}=useTheme();
  const insets=useSafeAreaInsets();
  return <View style={{flex:1,position:'relative'}}>
    <SkyBlueHeaderBackground dark={isDark} height={Math.max(0,APP_HEADER_HEIGHT+insets.top-APP_PAGE_OVERLAP+APP_PAGE_RADIUS)}/>
    <AuthHeaderBar/>
    <AppPageShell>
      <WebRouteFade>
        <Stack screenOptions={{headerShown:false,freezeOnBlur:true,...(Platform.OS==='web'?{animation:'none' as const}:{}),contentStyle:{backgroundColor:'transparent',overflow:'visible'}}}>
        <Stack.Screen name="login" options={{title:'Đăng nhập'}}/>
        </Stack>
      </WebRouteFade>
    </AppPageShell>
  </View>;
}
