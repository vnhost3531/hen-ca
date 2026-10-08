import {createContext, useCallback, useContext, useMemo, useState, type ReactNode} from 'react';
import {Platform, Pressable, Text, useWindowDimensions, View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {router, usePathname, type Href} from 'expo-router';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useTheme} from '@/context/ThemeContext';
import {useAuth} from '@/context/AuthContext';
import {ScheduleHeaderTitle} from '@/components/ScheduleHeaderTitle';
import {ThemeToggle} from '@/components/ThemeToggle';

export const APP_HEADER_HEIGHT=54;
const accountLabels:Record<string,string>={'hen-ca-account-duyanh':'Duy Anh','hen-ca-account-duy':'Duy','hen-ca-account-son':'S\u01a1n'};

type AppHeaderToolbarContextValue={toolbar:ReactNode|null;setToolbar:(owner:string,toolbar:ReactNode|null)=>void};
const AppHeaderToolbarContext=createContext<AppHeaderToolbarContextValue|null>(null);

export function AppHeaderToolbarProvider({children}:{children:ReactNode}){
  const [toolbarEntry,setToolbarEntry]=useState<{owner:string;toolbar:ReactNode|null}>({owner:'',toolbar:null});
  const setToolbar=useCallback((owner:string,toolbar:ReactNode|null)=>setToolbarEntry(current=>toolbar===null&&current.owner!==owner?current:{owner,toolbar}),[]);
  const toolbar=toolbarEntry.toolbar;
  const value=useMemo(()=>({toolbar,setToolbar}),[setToolbar,toolbar]);
  return <AppHeaderToolbarContext.Provider value={value}>{children}</AppHeaderToolbarContext.Provider>;
}

export function useAppHeaderToolbar(){
  const value=useContext(AppHeaderToolbarContext);
  if(!value)throw new Error('AppHeaderToolbarProvider is missing.');
  return value;
}

function headerBackFallback(pathname:string):Href {
  const projectMatch=pathname.match(/^\/projects\/([^/]+)/);
  if(!projectMatch)return '/(app)/schedule';
  return pathname===`/projects/${projectMatch[1]}`?'/(app)/projects':`/(app)/projects/${projectMatch[1]}` as Href;
}

function AppHeaderLeft(){
  const pathname=usePathname();
  const {colors}=useTheme();
  if(pathname==='/schedule')return null;
  if(['/projects','/payroll','/settings','/audio-detector'].includes(pathname))return null;
  return <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" onPress={()=>{if(router.canGoBack())router.back();else router.replace(headerBackFallback(pathname));}} style={({pressed})=>[{width:29,height:29,borderRadius:14,alignItems:'center',justifyContent:'center',backgroundColor:colors.secondary,borderWidth:1,borderColor:colors.secondaryBorder},pressed&&{opacity:0.8}]}>
    <Text style={{fontSize:21,color:colors.ink}}>‹</Text>
  </Pressable>;
}

function AppHeaderRight(){
  const pathname=usePathname();
  const {colors}=useTheme();
  if(pathname!=='/schedule')return null;
  return <Pressable accessibilityRole="button" accessibilityLabel="Tạo lịch hẹn" onPress={()=>router.navigate('/(app)/schedule/events/new')} style={({pressed})=>[{width:30,height:30,borderRadius:10,alignItems:'center',justifyContent:'center',backgroundColor:colors.dangerButton},pressed&&{opacity:0.8}]}>
    <Ionicons name="add" size={22} color="#FFFFFF"/>
  </Pressable>;
}

function AccountBadge({label,maxWidth,desktop}:{label:string;maxWidth:number;desktop:boolean}){
  const {colors}=useTheme();
  if(!label)return null;
  return <View style={{maxWidth,flexShrink:0,height:30,alignItems:'center',justifyContent:'center',paddingHorizontal:desktop?10:8,borderRadius:8,backgroundColor:colors.dangerButton}}>
    <Text numberOfLines={1} style={{fontSize:desktop?12:10,lineHeight:desktop?15:13,includeFontPadding:false,textAlignVertical:'center',fontWeight:'900',fontFamily:'BeVietnamPro_800ExtraBold',letterSpacing:0.3,color:colors.onDanger}}>{label.toLocaleUpperCase('vi-VN')}</Text>
  </View>;
}

export function AppHeaderBar(){
  const insets=useSafeAreaInsets();
  const {width}=useWindowDimensions();
  const desktopWeb=Platform.OS==='web'&&width>=1024;
  const pathname=usePathname();
  const {user}=useAuth();
  const {toolbar}=useAppHeaderToolbar();
  const showPayrollToolbar=pathname==='/payroll';
  const showScheduleToolbar=pathname==='/schedule';
  const showSettingsTheme=pathname==='/settings';
  const showAssistantToolbar=pathname==='/assistant';
  const isTabRoute=showPayrollToolbar||showScheduleToolbar||showSettingsTheme||pathname==='/audio-detector';
  const accountName=user?(accountLabels[user.uid]??user.email?.split('@')[0]??user.displayName??''):'';
  return <View style={{height:APP_HEADER_HEIGHT+insets.top,paddingTop:insets.top,position:'relative',zIndex:20,elevation:20}}>
    <View style={{flex:1,flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingHorizontal:10}}>
      {showScheduleToolbar?<> 
        <View style={{marginRight:6}}><AccountBadge label={accountName} maxWidth={desktopWeb?130:88} desktop={desktopWeb}/></View>
        <View style={{flex:1,minWidth:0,height:'100%',alignSelf:'stretch',justifyContent:'center'}}>{toolbar}</View>
      </>:showPayrollToolbar?<> 
        <AccountBadge label={accountName} maxWidth={desktopWeb?130:88} desktop={desktopWeb}/>
        <View style={{position:'absolute',left:0,right:0,top:0,bottom:0,alignItems:'center',justifyContent:'center',pointerEvents:'box-none'}}>{toolbar}</View>
      </>:showSettingsTheme?<> 
        <AccountBadge label={accountName} maxWidth={desktopWeb?130:88} desktop={desktopWeb}/>
        <View style={{flex:1,alignItems:'flex-end'}}><ThemeToggle scale={0.7}/></View>
      </>:showAssistantToolbar?<>
        <View style={{flex:1,flexDirection:'row',alignItems:'center',minWidth:0}}>
          <View style={{marginRight:8}}><AppHeaderLeft/></View>
          <View style={{flex:1,minWidth:0}}>{toolbar}</View>
        </View>
      </>:isTabRoute?<View style={{flex:1,flexDirection:'row',alignItems:'center'}}><AccountBadge label={accountName} maxWidth={desktopWeb?130:88} desktop={desktopWeb}/></View>:<> 
        <View  style={[{pointerEvents: "none"}, {position:'absolute',left:0,right:0,top:0,bottom:0,alignItems:'center',justifyContent:'center'}]}><ScheduleHeaderTitle/></View>
        <View style={{flexDirection:'row',alignItems:'center',width:desktopWeb?250:110}}><AppHeaderLeft/><View style={{marginLeft:6}}><AccountBadge label={accountName} maxWidth={desktopWeb?150:70} desktop={desktopWeb}/></View></View>
        <View style={{width:86,alignItems:'flex-end'}}><AppHeaderRight/></View>
      </>}
    </View>
  </View>;
}
