import {Redirect, Tabs, usePathname, useRootNavigationState} from 'expo-router';
import {ActivityIndicator, Animated, AppState, Easing, Platform, StyleSheet, Text, useWindowDimensions, View, type TextStyle, type ViewStyle} from 'react-native';
import {BottomTabBarHeightCallbackContext,type BottomTabBarProps} from 'expo-router/js-tabs';
import {PlatformPressable} from 'expo-router/react-navigation';
import MaskedView from '@react-native-masked-view/masked-view';
import {useAuth} from '@/context/AuthContext';
import {useTheme} from '@/context/ThemeContext';
import {createRef,useContext,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {listenForPendingChatMessageOpen, registerPushToken} from '@/lib/notifications';
import {ensureUpcomingEventReminders,subscribeAppReminders} from '@/services/reminders';
import {Ionicons} from '@expo/vector-icons';
import {LinearGradient} from 'expo-linear-gradient';
import {BlurView} from 'expo-blur';
import {SkyBlueHeaderBackground} from '@/components/SkyBlueHeaderBackground';
import {APP_HEADER_HEIGHT,AppHeaderBar,AppHeaderToolbarProvider} from '@/components/AppHeaderBar';
import {APP_DESKTOP_CONTENT_MAX_WIDTH,APP_DESKTOP_SIDE_BACKGROUND,APP_PAGE_OVERLAP,APP_PAGE_RADIUS,AppPageShell} from '@/components/AppPageShell';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {DesktopCompactProvider} from '@/components/ui';
import {SmartHideOnScrollProvider,useSmartHideOnScroll} from '@/context/SmartHideOnScrollContext';
import {isChatPanelRoute} from '@/lib/chatRoutes';
import {AppBlurTargetRefsContext,type AppBlurTargetRoute} from '@/components/AppBlurTargetScreen';
import {AiFloatingButton} from '@/components/AiFloatingButton';

const TAB_ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {schedule:'calendar-outline',payroll:'wallet-outline','audio-detector':'musical-notes-outline',settings:'settings-outline'};
const TAB_ORDER=Platform.OS==='web'?['schedule','payroll','audio-detector','settings']:['schedule','payroll','settings'];
const TAB_BAR_HEIGHT=88;
const TAB_ICON_SIZE=23;
const TAB_HIT_TARGET_SIZE=48;
const NATIVE_TAB_SELECTION_DURATION=350;
const ICON_RAINBOW_COLORS:[string,string,...string[]]=['#FF3B30','#FF9500','#FFCC00','#34C759','#00C7BE','#007AFF','#AF52DE'];
const ICON_RAINBOW_LOOP_COLORS:[string,string,...string[]]=[...ICON_RAINBOW_COLORS,...ICON_RAINBOW_COLORS,ICON_RAINBOW_COLORS[0]];
const RAINBOW_WEB_ICON_STYLE={backgroundImage:`linear-gradient(90deg,${ICON_RAINBOW_LOOP_COLORS.join(',')})`,backgroundSize:'200% 100%',backgroundClip:'text',WebkitBackgroundClip:'text',WebkitTextFillColor:'transparent',animationName:'magicTabRainbowShift',animationDuration:'2.37s',animationTimingFunction:'linear',animationIterationCount:'infinite'} as const;
type CssTransitionProperties={transitionDuration:string;transitionTimingFunction:string};
const CSS_TRANSITION_STYLE:ViewStyle&CssTransitionProperties&{transitionProperty:'transform'}={transitionProperty:'transform',transitionDuration:'350ms',transitionTimingFunction:'cubic-bezier(0.645,0.045,0.355,1)'};
const CSS_INDICATOR_TRANSITION_STYLE:ViewStyle&CssTransitionProperties&{transitionProperty:'transform'}={transitionProperty:'transform',transitionDuration:'350ms',transitionTimingFunction:'cubic-bezier(0.645,0.045,0.355,1)'};
const CSS_TEXT_TRANSITION_STYLE:TextStyle&CssTransitionProperties&{transitionProperty:'transform'}={transitionProperty:'transform',transitionDuration:'280ms',transitionTimingFunction:'cubic-bezier(0.4,0,0.2,1)'};
function MagicTabIcon({name,focused,left,width,isDark}:{name:string;focused:boolean;left:number;width:number;isDark:boolean}){
  const translateY=useRef(new Animated.Value(focused?-TAB_BAR_HEIGHT/2:0)).current;
  const rainbowOffset=useRef(new Animated.Value(0)).current;
  const hasInitialPosition=useRef(false);
  useEffect(()=>{
    if(Platform.OS==='web')return;
    const target=focused?-TAB_BAR_HEIGHT/2:0;
    if(!hasInitialPosition.current){
      translateY.setValue(target);
      hasInitialPosition.current=true;
      return;
    }
    const animation=Animated.timing(translateY,{toValue:target,duration:NATIVE_TAB_SELECTION_DURATION,easing:Easing.out(Easing.cubic),useNativeDriver:(Platform.OS as string)!=='web',isInteraction:false});
    animation.start();
    return()=>animation.stop();
  },[focused,translateY]);
  useEffect(()=>{
    if(!focused||Platform.OS==='web'||Platform.OS==='android')return;
    rainbowOffset.setValue(0);
    const animation=Animated.loop(Animated.timing(rainbowOffset,{toValue:-TAB_ICON_SIZE,duration:2485,easing:Easing.linear,useNativeDriver:(Platform.OS as string)!=='web',isInteraction:false}));
    animation.start();
    return()=>animation.stop();
  },[focused,rainbowOffset]);
  const icon=focused
    ? Platform.OS==='web'
      ? <Ionicons name={TAB_ICONS[name]??'calendar-outline'} size={TAB_ICON_SIZE} color="transparent" style={RAINBOW_WEB_ICON_STYLE as any}/>
      : <MaskedView style={{width:TAB_ICON_SIZE,height:TAB_ICON_SIZE}} maskElement={<View style={{width:TAB_ICON_SIZE,height:TAB_ICON_SIZE,alignItems:'center',justifyContent:'center',backgroundColor:'transparent'}}><Ionicons name={TAB_ICONS[name]??'calendar-outline'} size={TAB_ICON_SIZE} color="#000000"/></View>}>
        {Platform.OS==='android'
          ? <LinearGradient colors={ICON_RAINBOW_COLORS} start={{x:0,y:0.5}} end={{x:1,y:0.5}} style={{width:TAB_ICON_SIZE,height:TAB_ICON_SIZE}}/>
          : <View style={{width:TAB_ICON_SIZE,height:TAB_ICON_SIZE,overflow:'hidden'}}><Animated.View style={{width:TAB_ICON_SIZE*2,height:TAB_ICON_SIZE,transform:[{translateX:rainbowOffset}]}}><LinearGradient colors={ICON_RAINBOW_LOOP_COLORS} start={{x:0,y:0.5}} end={{x:1,y:0.5}} style={{flex:1}}/></Animated.View></View>}
      </MaskedView>
    : <Ionicons name={TAB_ICONS[name]??'calendar-outline'} size={TAB_ICON_SIZE} color={isDark?'#E5E7EB':'#252A32'}/>;
  const iconPosition={position:'absolute' as const,left,top:(TAB_BAR_HEIGHT-TAB_ICON_SIZE)/2,width,alignItems:'center' as const,zIndex:3};
  if(Platform.OS==='web')return <View style={[{pointerEvents: "none"},iconPosition,CSS_TRANSITION_STYLE,{transform:[{translateY:focused?-TAB_BAR_HEIGHT/2:0}]}]}>{icon}</View>;
  return <Animated.View  style={[{pointerEvents: "none"}, [iconPosition,{transform:[{translateY}]}]]}>{icon}</Animated.View>;
}

function LiquidGlassBubble({size,isDark}:{size:number;isDark:boolean}){
  if(Platform.OS!=='android')return <View style={[{pointerEvents:'none'},{width:size,height:size,borderRadius:size/2,backgroundColor:isDark?'rgba(24,32,45,0.14)':'rgba(255,255,255,0.14)',...(Platform.OS==='web'?{boxShadow:isDark?'0 4px 18px rgba(0,0,0,0.52)':'0 4px 18px rgba(16,42,67,0.28)'}:{shadowColor:'#102A43',shadowOffset:{width:0,height:4},shadowOpacity:isDark?0.52:0.28,shadowRadius:18,elevation:10})}]}>
    <View style={{position:'absolute',top:0,left:0,right:0,bottom:0,borderRadius:size/2,overflow:'hidden'}}>
      <LinearGradient  colors={isDark?['rgba(255,255,255,0.17)','rgba(255,255,255,0.01)','rgba(255,255,255,0.06)']:['rgba(255,255,255,0.28)','rgba(255,255,255,0.015)','rgba(255,255,255,0.08)']} start={{x:0,y:0}} end={{x:0,y:1}} style={[{pointerEvents: "none"}, {position:'absolute',top:0,left:0,right:0,bottom:0,borderRadius:size/2}]}/>
      <View style={{position:'absolute',top:7,left:size*0.22,width:size*0.3,height:5,borderRadius:999,backgroundColor:'rgba(255,255,255,0.72)',opacity:isDark?0.72:0.88,transform:[{rotate:'-28deg'}]}}/>
    </View>
    <View  style={[{pointerEvents: "none"}, {position:'absolute',top:0,left:0,right:0,bottom:0,borderRadius:size/2,borderWidth:StyleSheet.hairlineWidth,borderColor:isDark?'rgba(255,255,255,0.48)':'rgba(255,255,255,0.82)'}]}/>
  </View>;
  return <View  style={[{pointerEvents: "none"}, {width:size,height:size,borderRadius:size/2,position:'relative',overflow:'hidden',backgroundColor:isDark?'rgba(150,190,240,0.035)':'rgba(255,255,255,0.035)',shadowColor:'#102A43',shadowOffset:{width:0,height:5},shadowOpacity:isDark?0.48:0.24,shadowRadius:16,elevation:10}]}>
    <LinearGradient  colors={isDark?['rgba(255,255,255,0.16)','rgba(255,255,255,0.008)','rgba(123,176,242,0.075)']:['rgba(255,255,255,0.28)','rgba(255,255,255,0.012)','rgba(142,194,244,0.09)']} locations={[0,0.5,1]} start={{x:0.06,y:0.04}} end={{x:0.94,y:0.98}} style={[{pointerEvents: "none"}, {position:'absolute',top:0,left:0,right:0,bottom:0}]}/>
    <LinearGradient  colors={['rgba(255,255,255,0.20)','rgba(255,255,255,0.035)','rgba(255,255,255,0)']} start={{x:0,y:0}} end={{x:1,y:1}} style={[{pointerEvents: "none"}, {position:'absolute',top:size*0.08,left:size*0.12,width:size*0.70,height:size*0.42,borderRadius:size,transform:[{rotate:'-28deg'}]}]}/>
    <View style={{position:'absolute',top:size*0.13,left:size*0.23,width:size*0.34,height:Math.max(3,size*0.075),borderRadius:999,backgroundColor:'rgba(255,255,255,0.92)',opacity:isDark?0.76:0.94,shadowColor:'#FFFFFF',shadowOpacity:0.75,shadowRadius:5,transform:[{rotate:'-28deg'}]}}/>
    <View style={{position:'absolute',bottom:-size*0.15,left:size*0.10,width:size*0.80,height:size*0.40,borderRadius:size,backgroundColor:isDark?'rgba(125,183,255,0.045)':'rgba(255,255,255,0.08)',borderWidth:StyleSheet.hairlineWidth,borderColor:isDark?'rgba(255,255,255,0.16)':'rgba(255,255,255,0.40)',transform:[{rotate:'-12deg'}]}}/>
    <View style={{position:'absolute',top:0,left:0,right:0,bottom:0,borderRadius:size/2,borderWidth:StyleSheet.hairlineWidth,borderColor:isDark?'rgba(255,255,255,0.58)':'rgba(255,255,255,0.94)'}}/>
    <View style={{position:'absolute',top:3,left:3,right:3,bottom:3,borderRadius:size/2,borderWidth:StyleSheet.hairlineWidth,borderColor:isDark?'rgba(255,255,255,0.16)':'rgba(108,158,208,0.20)'}}/>
  </View>;
}

function MagicNavigationBar({state,descriptors,navigation}:BottomTabBarProps){
  const {colors,isDark}=useTheme();
  const {width:windowWidth}=useWindowDimensions();
  const tabHitTargetSize=Platform.OS==='web'&&windowWidth>=1024?60:TAB_HIT_TARGET_SIZE;
  const insets=useSafeAreaInsets();
  const {progress,reveal,isScrolling}=useSmartHideOnScroll();
  const onHeightChange=useContext(BottomTabBarHeightCallbackContext);
  const blurTargets=useContext(AppBlurTargetRefsContext);
  const pathname=usePathname();
  const chatPanelHidden=isChatPanelRoute(pathname)||pathname==='/assistant';
  const [webKeyboardInset,setWebKeyboardInset]=useState(0);
  const [skipWebIndicatorTransition,setSkipWebIndicatorTransition]=useState(Platform.OS==='web');
  const [trackWidth,setTrackWidth]=useState(0);
  const indicatorLeft=useRef(new Animated.Value(0)).current;
  const wasChatPanelHidden=useRef(false);
  const indicatorResetFrame=useRef<number|null>(null);
  const initialIndicatorPositionReady=useRef(false);
  useEffect(()=>{
    if(Platform.OS!=='web'||typeof window==='undefined'||typeof document==='undefined')return;
    const viewport=window.visualViewport;
    const viewportBottom=()=>Math.round((viewport?.offsetTop??0)+(viewport?.height??window.innerHeight));
    const hasTextInputFocus=()=>{
      const active=document.activeElement;
      if(active instanceof HTMLInputElement)return !['button','checkbox','color','file','hidden','image','radio','range','reset','submit'].includes(active.type);
      return active instanceof HTMLTextAreaElement||(active instanceof HTMLElement&&active.isContentEditable);
    };
    let baselineBottom=viewportBottom();
    let currentInset=0;
    let wasEditing=hasTextInputFocus();
    const update=()=>{
      const currentBottom=viewportBottom();
      const editing=hasTextInputFocus();
      if(editing&&!wasEditing&&currentInset===0)baselineBottom=currentBottom;
      currentInset=Math.max(0,baselineBottom-currentBottom);
      if(!editing&&currentInset===0)baselineBottom=currentBottom;
      wasEditing=editing;
      setWebKeyboardInset(currentInset);
    };
    const onFocusOut=()=>window.requestAnimationFrame(update);
    update();
    window.addEventListener('resize',update);
    viewport?.addEventListener('resize',update);
    viewport?.addEventListener('scroll',update);
    document.addEventListener('focusin',update);
    document.addEventListener('focusout',onFocusOut);
    return()=>{
      window.removeEventListener('resize',update);
      viewport?.removeEventListener('resize',update);
      viewport?.removeEventListener('scroll',update);
      document.removeEventListener('focusin',update);
      document.removeEventListener('focusout',onFocusOut);
    };
  },[]);
  useEffect(()=>()=>{if(indicatorResetFrame.current!==null)cancelAnimationFrame(indicatorResetFrame.current);},[]);
  useLayoutEffect(()=>{
    if(Platform.OS!=='web'||!trackWidth||initialIndicatorPositionReady.current)return;
    initialIndicatorPositionReady.current=true;
    if(indicatorResetFrame.current!==null)cancelAnimationFrame(indicatorResetFrame.current);
    indicatorResetFrame.current=requestAnimationFrame(()=>{
      indicatorResetFrame.current=null;
      setSkipWebIndicatorTransition(false);
    });
  },[trackWidth]);
  useLayoutEffect(()=>{
    if(chatPanelHidden){
      wasChatPanelHidden.current=true;
      return;
    }
    if(!wasChatPanelHidden.current)return;
    wasChatPanelHidden.current=false;
    if(Platform.OS!=='web')return;
    setSkipWebIndicatorTransition(true);
    if(indicatorResetFrame.current!==null)cancelAnimationFrame(indicatorResetFrame.current);
    indicatorResetFrame.current=requestAnimationFrame(()=>{
      indicatorResetFrame.current=null;
      setSkipWebIndicatorTransition(false);
    });
  },[pathname]);
  const routes=useMemo(()=>state.routes.filter(route=>TAB_ORDER.includes(route.name)).sort((a,b)=>TAB_ORDER.indexOf(a.name)-TAB_ORDER.indexOf(b.name)),[state.routes]);
  const focusedRoute=state.routes[state.index];
  const focusedTabRoute=routes.find(route=>route.key===focusedRoute?.key);
  const currentPath=pathname.replace(/\/\([^/]+\)/g,'').replace(/\/+$/,'')||'/';
  const pathnameRouteName=currentPath==='/payroll'||currentPath.startsWith('/payroll/')?'payroll'
    :currentPath==='/audio-detector'?'audio-detector'
    :currentPath==='/settings'||currentPath.startsWith('/settings/')||currentPath==='/trash'?'settings'
    :currentPath==='/schedule'||currentPath.startsWith('/schedule/')?'schedule'
    :undefined;
  const activeRouteName=focusedTabRoute?.name??pathnameRouteName??(focusedRoute?.name==='trash'?'settings':focusedRoute?.name);
  const routeIndex=routes.findIndex(route=>route.name===activeRouteName);
  const activeIndex=Math.max(0,routeIndex);
  const itemWidth=routes.length?trackWidth/routes.length:0;
  const bubbleSize=Math.min(58,Math.max(46,itemWidth*0.68));
  const bubbleOuterSize=bubbleSize+20;
  const indicatorTarget=itemWidth*activeIndex+(itemWidth-bubbleOuterSize)/2;
  const hasInitialPosition=useRef(false);
  const lastActiveIndex=useRef(activeIndex);

  useEffect(()=>{
    if(Platform.OS!=='web'||typeof document==='undefined')return;
    const styleElement=document.createElement('style');
    styleElement.textContent='@keyframes magicTabRainbowShift{from{background-position:0% 50%}to{background-position:100% 50%}}';
    document.head.appendChild(styleElement);
    return()=>styleElement.remove();
  },[]);

  useLayoutEffect(()=>{
    if(Platform.OS==='web'||!trackWidth||!routes.length)return;
    if(!hasInitialPosition.current||activeIndex===lastActiveIndex.current){
      indicatorLeft.setValue(indicatorTarget);
      hasInitialPosition.current=true;
      lastActiveIndex.current=activeIndex;
      return;
    }
    const direction=activeIndex>lastActiveIndex.current?1:-1;
    lastActiveIndex.current=activeIndex;
    const overshoot=Math.min(16,Math.max(10,itemWidth*0.1))*direction;
    const useNativeDriver=(Platform.OS as string)!=='web';
    const animation=Animated.sequence([
      Animated.timing(indicatorLeft,{toValue:indicatorTarget+overshoot,duration:260,easing:Easing.out(Easing.cubic),useNativeDriver,isInteraction:false}),
      Animated.timing(indicatorLeft,{toValue:indicatorTarget-3*direction,duration:45,easing:Easing.out(Easing.quad),useNativeDriver,isInteraction:false}),
      Animated.timing(indicatorLeft,{toValue:indicatorTarget,duration:45,easing:Easing.out(Easing.quad),useNativeDriver,isInteraction:false}),
    ]);
    animation.start();
    return()=>animation.stop();
  },[activeIndex,indicatorLeft,indicatorTarget,itemWidth,routes.length,trackWidth]);

  const activeRoute=routes[activeIndex];
  const blurTargetRouteName=pathname==='/trash'?'trash'
    :pathname==='/settings'?'settings'
    :activeRouteName;
  const blurTarget=blurTargets?.[blurTargetRouteName as AppBlurTargetRoute];
  const activeOptions=activeRoute?descriptors[activeRoute.key].options:undefined;
  const activeLabel=activeOptions?(typeof activeOptions.tabBarLabel==='string'?activeOptions.tabBarLabel:activeOptions.title??activeRoute?.name):'';
  const positioningStyle={position:'absolute' as const,left:0,right:0,bottom:-webKeyboardInset};
  const bottomPadding=Math.max(insets.bottom,Platform.OS==='web'?12:8);
  const barOpacity=progress.interpolate({inputRange:[0,1],outputRange:[1,0]});
  const nativeLabelPosition=Animated.add(indicatorLeft,(bubbleOuterSize-itemWidth)/2);
  const indicatorBaseStyle={position:'absolute' as const,left:0,top:-bubbleOuterSize/2,width:bubbleOuterSize,height:bubbleOuterSize,alignItems:'center' as const,zIndex:2,opacity:trackWidth>0?1:0};
  const indicatorTransitionStyle=skipWebIndicatorTransition?{...CSS_INDICATOR_TRANSITION_STYLE,transitionDuration:'0ms'}:CSS_INDICATOR_TRANSITION_STYLE;
  const indicatorContents=<>
    <View style={{width:bubbleOuterSize,height:bubbleOuterSize,borderRadius:bubbleOuterSize/2,alignItems:'center',justifyContent:'center'}}>
      <LiquidGlassBubble size={bubbleSize} isDark={isDark}/>
    </View>
  </>;
  const labelBaseStyle={position:'absolute' as const,left:0,top:bubbleOuterSize/2+3,width:itemWidth,fontSize:10,fontWeight:'600' as const,fontFamily:'BeVietnamPro_600SemiBold',textAlign:'center' as const,color:isDark?'#F3F4F6':'#333840'};

  return chatPanelHidden?null:<><Animated.View onLayout={event=>onHeightChange?.(event.nativeEvent.layout.height)} style={[{pointerEvents:'box-none'},positioningStyle,{zIndex:30,elevation:30,opacity:barOpacity}]}><View style={{pointerEvents:'box-none',position:'relative',backgroundColor:'transparent',paddingHorizontal:Math.max(18,insets.left,insets.right),paddingTop:bubbleOuterSize/2,paddingBottom:bottomPadding}}>
    <View style={{pointerEvents:'box-none',width:'100%',maxWidth:780,alignSelf:Platform.OS==='web'?'center':undefined,height:TAB_BAR_HEIGHT,borderRadius:21,backgroundColor:'transparent',overflow:'visible',...(Platform.OS==='web'?{boxShadow:isDark?'0 7px 26px rgba(0,0,0,0.42)':'0 7px 26px rgba(28,39,62,0.20)'}:{shadowColor:'#182033',shadowOffset:{width:0,height:5},shadowOpacity:isDark?0.34:0.18,shadowRadius:18,elevation:12})}}>
      <BlurView blurTarget={Platform.OS==='android'?blurTarget:undefined} blurMethod={Platform.OS==='android'?'dimezisBlurViewSdk31Plus':'none'} intensity={42} tint={isDark?'dark':'light'} style={[{pointerEvents: "none"}, {position:'absolute',top:0,left:0,right:0,bottom:0,borderRadius:21,overflow:'hidden',backgroundColor:isDark?'rgba(24,32,45,0.48)':'rgba(255,255,255,0.48)'}]}/>
      <View  style={[{pointerEvents: "none"}, {position:'absolute',top:0,left:0,right:0,bottom:0,borderRadius:21,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.border,zIndex:1}]}/>
      <View onLayout={event=>setTrackWidth(event.nativeEvent.layout.width)} style={{pointerEvents:'box-none',flex:1,flexDirection:'row',position:'relative',zIndex:2}}>
        {Platform.OS==='web'
          ? <View style={[{pointerEvents: "none"},[indicatorBaseStyle,indicatorTransitionStyle,{transform:[{translateX:indicatorTarget}]}]]}>{indicatorContents}</View>
          : <Animated.View  shouldRasterizeIOS style={[{pointerEvents: "none"}, [indicatorBaseStyle,{transform:[{translateX:indicatorLeft}]}]]}>{indicatorContents}</Animated.View>}
        {!!activeLabel&&(Platform.OS==='web'
          ? <Text numberOfLines={1}  style={[{pointerEvents: "none"}, [labelBaseStyle,CSS_TEXT_TRANSITION_STYLE,{transform:[{translateX:activeIndex*itemWidth}]}]]}>{activeLabel}</Text>
          : <Animated.Text numberOfLines={1}  style={[{pointerEvents: "none"}, [labelBaseStyle,{transform:[{translateX:nativeLabelPosition}]}]]}>{activeLabel}</Animated.Text>)}
        {itemWidth>0&&routes.map((route,index)=><MagicTabIcon key={route.key} name={route.name} focused={route.key===activeRoute?.key} left={index*itemWidth} width={itemWidth} isDark={isDark}/>) }
        {trackWidth>0&&<>
          <PlatformPressable accessible={false} onPress={()=>{}} pressColor="transparent" pressOpacity={1} children={null} style={{position:'absolute',left:0,top:0,width:trackWidth,height:TAB_BAR_HEIGHT,borderRadius:21,backgroundColor:'transparent',pointerEvents:isScrolling?'none':'auto',zIndex:30,elevation:30}}/>
          <PlatformPressable accessible={false} onPress={()=>{}} pressColor="transparent" pressOpacity={1} children={null} style={{position:'absolute',left:indicatorTarget,top:-bubbleOuterSize/2,width:bubbleOuterSize,height:bubbleOuterSize,borderRadius:bubbleOuterSize/2,backgroundColor:'transparent',pointerEvents:isScrolling?'none':'auto',zIndex:30,elevation:30}}/>
          {routes.map((route,index)=>{
            const selected=route.key===activeRoute?.key;
            const current=route.key===focusedRoute?.key;
            const {options}=descriptors[route.key];
            const label=typeof options.tabBarLabel==='string'?options.tabBarLabel:options.title??route.name;
            const onPress=()=>{
              reveal();
              const event=navigation.emit({type:'tabPress',target:route.key,canPreventDefault:true});
              if(!current&&!event.defaultPrevented)navigation.navigate(route.name,route.params);
            };
            return <PlatformPressable key={route.key} onPress={onPress} onLongPress={()=>navigation.emit({type:'tabLongPress',target:route.key})} accessibilityRole="tab" accessibilityState={{selected}} accessibilityLabel={options.tabBarAccessibilityLabel??label} pressColor="transparent" pressOpacity={0.78} style={{position:'absolute',left:index*itemWidth+(itemWidth-tabHitTargetSize)/2,top:(TAB_BAR_HEIGHT-tabHitTargetSize)/2,width:tabHitTargetSize,height:tabHitTargetSize,alignItems:'center',justifyContent:'center',zIndex:31,elevation:31,transform:[{translateY:selected?-TAB_BAR_HEIGHT/2:0}],...(Platform.OS==='web'?CSS_TRANSITION_STYLE:{})}}>
              <View style={{flex:1}}/>
            </PlatformPressable>;
          })}
        </>}
      </View>
    </View>
  </View>
  </Animated.View>
  </>;
}

function AppLayoutChrome({fullScreenChat,desktopCompactEnabled,isDark,insetsTop,pathname}:{fullScreenChat:boolean;desktopCompactEnabled:boolean;isDark:boolean;insetsTop:number;pathname:string}){
  const {reveal,beginTouch,endTouch}=useSmartHideOnScroll();
  const {width}=useWindowDimensions();
  const desktopWeb=Platform.OS==='web'&&width>=1024&&!fullScreenChat;
  const desktopDirectChat=false;
  const desktopSceneScale=1.4;
  const desktopSceneSize=`${100/desktopSceneScale}%`;
  const desktopSceneLeft=`${(100-100/desktopSceneScale)/2}%`;
  const desktopSceneStyle=(desktopWeb||desktopDirectChat)&&pathname!=='/assistant'?({width:desktopSceneSize,height:desktopSceneSize,left:desktopSceneLeft,right:'auto',top:0,bottom:'auto',transform:[{scale:desktopSceneScale}],transformOrigin:'center top'} as unknown as ViewStyle):undefined;
  const blurTargetRefs=useMemo(()=>({
    schedule:createRef<View>(),
    projects:createRef<View>(),
    payroll:createRef<View>(),
    'audio-detector':createRef<View>(),
    settings:createRef<View>(),
    trash:createRef<View>(),
  }),[]);
  const headerBackgroundHeight=fullScreenChat?0:desktopWeb?APP_HEADER_HEIGHT+insetsTop:Math.max(0,APP_HEADER_HEIGHT+insetsTop-APP_PAGE_OVERLAP+APP_PAGE_RADIUS);
  const tabsContent=<DesktopCompactProvider enabled={desktopCompactEnabled}><AppPageShell fullScreen={fullScreenChat} centeredFullScreen={desktopDirectChat}><Tabs tabBar={props=><MagicNavigationBar {...props}/>} screenOptions={{
    headerShown:false,
    freezeOnBlur:true,
    animation:'none',
    lazy:true,
    tabBarHideOnKeyboard:false,
    sceneStyle:desktopSceneStyle,
  }}>
    <Tabs.Screen name="schedule" options={{title:'Lịch hẹn'}}/>
    <Tabs.Screen name="projects" options={{href:null}}/>
    <Tabs.Screen name="payroll" options={{title:'Bảng lương'}}/>
    <Tabs.Screen name="audio-detector" options={{title:'Pitch / Key',href:Platform.OS==='web'?undefined:null,freezeOnBlur:false}}/>
    <Tabs.Screen name="settings" options={{title:'Cài đặt'}}/>
    <Tabs.Screen name="trash" options={{href:null}}/>
    <Tabs.Screen name="assistant" options={{href:null, freezeOnBlur:false}}/>
  </Tabs></AppPageShell></DesktopCompactProvider>;
  useLayoutEffect(()=>reveal(true),[pathname,reveal]);

  return <View {...(Platform.OS==='web'?{onTouchStart:()=>beginTouch('app-layout'),onTouchEnd:()=>endTouch('app-layout')}: {})} style={{flex:1,position:'relative',backgroundColor:desktopWeb?APP_DESKTOP_SIDE_BACKGROUND:'transparent'}}>
    <View  style={[{pointerEvents: "none"}, {position:'absolute',top:0,left:0,right:0,height:headerBackgroundHeight,zIndex:0}]}>
      <SkyBlueHeaderBackground dark={isDark} height={headerBackgroundHeight}/>
    </View>
    <AppHeaderToolbarProvider>
    <Animated.View  style={[{pointerEvents: "auto"}, {zIndex:20,elevation:20}]}>
      {!fullScreenChat&&<View style={{width:'100%',maxWidth:APP_DESKTOP_CONTENT_MAX_WIDTH,alignSelf:'center'}}><AppHeaderBar/></View>}
    </Animated.View>
    <AppBlurTargetRefsContext.Provider value={blurTargetRefs}>{tabsContent}</AppBlurTargetRefsContext.Provider>
    <AiFloatingButton/>
    </AppHeaderToolbarProvider>
  </View>;
}

export default function AppLayout() {
  const {user, displayName, loading} = useAuth();
  const {isDark} = useTheme();
  const insets=useSafeAreaInsets();
  const pathname=usePathname();
  const rootNavigationState=useRootNavigationState();
  const fullScreenChat=false;
  const preserveCalendarLayout=pathname==='/payroll'||pathname==='/schedule'||pathname.startsWith('/schedule/')||/^\/projects\/[^/]+(?:\/events(?:\/[^/]+)?)?$/.test(pathname);
  const desktopCompactEnabled=!fullScreenChat&&!preserveCalendarLayout;
  const uid = user?.uid;
  const ready = !!displayName;
  useEffect(() => {
    if (!uid || !ready || !rootNavigationState?.key) return;
    return listenForPendingChatMessageOpen(open => requestAnimationFrame(open));
  }, [uid, ready, rootNavigationState?.key]);
  useEffect(() => {
    if (!uid || !ready) return;
    let active=true;
    let stop:(()=>void)|undefined;
    registerPushToken(uid)
      .catch(error => console.info('ChÆ°a Ä‘Äƒng kÃ½ Ä‘Æ°á»£c thÃ´ng bÃ¡o.', error))
      .then(()=>ensureUpcomingEventReminders())
      .then(()=>{if(active)stop=subscribeAppReminders();})
      .catch(error=>console.info('Server-side event reminders could not be synchronized.',error));
    const appState=AppState.addEventListener('change',state=>{
      if(state==='active')registerPushToken(uid).catch(error=>console.info('ChÆ°a Ä‘Äƒng kÃ½ láº¡i Ä‘Æ°á»£c thÃ´ng bÃ¡o.',error));
    });
    return()=>{active=false;stop?.();appState.remove();};
  }, [uid, ready]);
  if (loading) return <View style={{flex: 1, justifyContent: 'center'}}><ActivityIndicator/></View>;
  if (!user || !displayName) return <Redirect href="/(auth)/login"/>;
  return <SmartHideOnScrollProvider><AppLayoutChrome fullScreenChat={fullScreenChat} desktopCompactEnabled={desktopCompactEnabled} isDark={isDark} insetsTop={insets.top} pathname={pathname}/></SmartHideOnScrollProvider>;
}
