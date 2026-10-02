import {Platform, Pressable, Text, useWindowDimensions, View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {router, useLocalSearchParams, usePathname, type Href} from 'expo-router';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {ChatPanel} from '@/components/ChatPanel';
import {useTheme} from '@/context/ThemeContext';
import {COMMON_EVENTS_PROJECT_ID} from '@/services/events';

export default function Chat(){
  const {colors}=useTheme();
  const {width}=useWindowDimensions();
  const insets=useSafeAreaInsets();
  const desktopWeb=Platform.OS==='web'&&width>=1024;
  const isCommonChat=usePathname()==='/chat/group';
  const {projectId:routeProjectId}=useLocalSearchParams<{projectId?:string}>();
  const projectId=routeProjectId??COMMON_EVENTS_PROJECT_ID;
  const header=()=><View style={{flexDirection:'row',alignItems:'center',gap:12,paddingHorizontal:14,paddingVertical:10,borderBottomWidth:1,borderBottomColor:colors.border}}>
    <Pressable accessibilityRole="button" accessibilityLabel="Quay lại danh sách trò chuyện" onPress={()=>router.canGoBack()?router.back():router.replace('/(app)/chat' as Href)} hitSlop={8} style={{width:38,height:38,borderRadius:19,alignItems:'center',justifyContent:'center',backgroundColor:colors.secondary}}><Ionicons name="arrow-back" size={21} color={colors.ink}/></Pressable>
    <Text style={{fontSize:16,fontWeight:'800',color:colors.ink}}>{projectId===COMMON_EVENTS_PROJECT_ID?'Trò chuyện chung':'Trò chuyện dự án'}</Text>
  </View>;
  return <View style={{flex:1,backgroundColor:colors.bg,paddingTop:insets.top}}><ChatPanel projectId={projectId} header={header} overlayHeader={isCommonChat} desktopCompact={desktopWeb}/></View>;
}
