import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {GestureResponderEvent, NativeScrollEvent, NativeSyntheticEvent, PanResponder, Platform, Pressable, RefreshControl, Text} from 'react-native';
import {useBottomTabBarHeight} from 'expo-router/js-tabs';
import {useIsFocused, usePathname} from 'expo-router';
import {useTheme} from '@/context/ThemeContext';
import {useSmartHideOnScroll} from '@/context/SmartHideOnScrollContext';
import {savedScrollPosition, saveScrollPosition} from '@/lib/scrollPositions';

type ScrollTarget={scrollToOffset?:(options:{offset:number;animated:boolean})=>void;scrollToLocation?:(options:{sectionIndex:number;itemIndex:number;viewPosition?:number;animated:boolean})=>void;scrollToEnd?:(options:{animated:boolean})=>void;scrollTo?:(options:{y:number;animated:boolean})=>void};

// A screen stays intact while it is behind another stack screen. When it has
// already been popped, keep one in-memory coordinate and restore it only once
// after the replacement list has received its data and has laid out.
export function useScrollMemory(key:string,ready=true) {
  const {syncScrollPosition,beginTouch,endTouch,reportScroll,beginScroll,endScroll:markScrollEnd}=useSmartHideOnScroll();
  const isFocused=useIsFocused();
  const ref=useRef<ScrollTarget>(null);
  const [showTop,setShowTop]=useState(false);
  const showTopRef=useRef(false);
  const offsetRef=useRef(savedScrollPosition(key));
  const touchStart=useRef<{x:number;y:number}|undefined>(undefined);
  const touchActive=useRef(false);
  const touchDragging=useRef(false);
  const restoredKey=useRef<string|undefined>(undefined);
  const contentReady=useRef(false);
  const restoreScheduled=useRef(false);
  const mountedKey=useRef(key);

  if(mountedKey.current!==key){
    mountedKey.current=key;
    offsetRef.current=savedScrollPosition(key);
    restoredKey.current=undefined;
    contentReady.current=false;
    restoreScheduled.current=false;
  }

  const restore=useCallback(()=>{
    const offset=savedScrollPosition(key);
    if(!ready||offset<=0||!contentReady.current||restoredKey.current===key||restoreScheduled.current)return;
    restoreScheduled.current=true;
    // requestAnimationFrame is throttled in background tabs, so the web build
    // restores synchronously instead of waiting for a frame.
    const runRestore=()=>{
      restoreScheduled.current=false;
      if(restoredKey.current===key||!ref.current)return;
      if(ref.current.scrollToOffset)ref.current.scrollToOffset({offset,animated:false});
      else ref.current.scrollTo?.({y:offset,animated:false});
      restoredKey.current=key;
      const nextShowTop=offset>180;
      showTopRef.current=nextShowTop;
      setShowTop(nextShowTop);
    };
    if(Platform.OS==='web'){runRestore();return;}
    const frame=requestAnimationFrame(runRestore);
    return()=>cancelAnimationFrame(frame);
  },[key,ready]);

  useEffect(()=>restore(),[restore]);
  const onContentSizeChange=()=>{contentReady.current=true;restore();};
  const onLayout=()=>{syncScrollPosition(key,offsetRef.current);restore();};
  useEffect(()=>{if(isFocused)syncScrollPosition(key,offsetRef.current);},[isFocused,key,syncScrollPosition]);
  const onScroll=useCallback((event:NativeSyntheticEvent<NativeScrollEvent>)=>{
    const offset=event.nativeEvent.contentOffset.y;
    offsetRef.current=offset;
    saveScrollPosition(key,offset);
    if(isFocused)reportScroll(key,offset);
    const nextShowTop=offset>180;
    if(nextShowTop!==showTopRef.current){showTopRef.current=nextShowTop;setShowTop(nextShowTop);}
  },[isFocused,key,reportScroll]);
  const onScrollBeginDrag=useCallback(()=>{if(!isFocused)return;if(Platform.OS==='web'&&touchActive.current)touchDragging.current=true;beginScroll(key);},[beginScroll,isFocused,key]);
  const endScroll=useCallback(()=>{if(Platform.OS!=='web'||(!touchActive.current&&!touchDragging.current))markScrollEnd(key);},[key,markScrollEnd]);
  const onTouchStart=useCallback((event:GestureResponderEvent)=>{
    if(Platform.OS!=='web')return;
    touchActive.current=true;
    if(isFocused)beginTouch(key);
    touchStart.current={x:event.nativeEvent.pageX,y:event.nativeEvent.pageY};
    touchDragging.current=false;
  },[beginTouch,isFocused,key]);
  const onTouchMove=useCallback((event:GestureResponderEvent)=>{
    if(Platform.OS!=='web')return;
    const start=touchStart.current;
    if(!isFocused||!start||touchDragging.current)return;
    const deltaX=event.nativeEvent.pageX-start.x;
    const deltaY=event.nativeEvent.pageY-start.y;
    if(Math.abs(deltaY)>4&&Math.abs(deltaY)>Math.abs(deltaX)){
      touchDragging.current=true;
      beginScroll(key);
    }
  },[beginScroll,isFocused,key]);
  const onTouchEnd=useCallback(()=>{
    if(Platform.OS!=='web')return;
    touchActive.current=false;
    touchStart.current=undefined;
    endTouch(key);
    if(!touchDragging.current)return;
    touchDragging.current=false;
    markScrollEnd(key);
  },[endTouch,key,markScrollEnd]);
  const commitScroll=useCallback((event:NativeSyntheticEvent<NativeScrollEvent>)=>{
    onScroll(event);
    if(Platform.OS!=='web'||!touchActive.current)endScroll();
  },[endScroll,onScroll]);
  const scrollToTop=useCallback(()=>{
    try{
      if(ref.current?.scrollToOffset)ref.current.scrollToOffset({offset:0,animated:true});
      else if(ref.current?.scrollToLocation)ref.current.scrollToLocation({sectionIndex:0,itemIndex:0,viewPosition:0,animated:true});
      else ref.current?.scrollTo?.({y:0,animated:true});
    }catch{}
    saveScrollPosition(key,0);showTopRef.current=false;setShowTop(false);
  },[key]);
  return {ref,onScroll,onScrollBeginDrag,onTouchStart,onTouchMove,onTouchEnd,endScroll,commitScroll,onContentSizeChange,onLayout,showTop,scrollToTop};
}

export function ScrollToTopButton({visible,onPress,aboveComposer=false}:{visible:boolean;onPress:()=>void;aboveComposer?:boolean}) {
  const {colors}=useTheme();
  const defaultBottom=useScrollToTopButtonBottom();
  const bottom=aboveComposer?'100%':defaultBottom;
  if(!visible)return null;
  return <Pressable accessibilityRole="button" accessibilityLabel={aboveComposer?'Tin nhắn mới nhất':'Lên đầu trang'} onPress={onPress} style={{position:'absolute',right:18,bottom,width:48,height:48,borderRadius:24,alignItems:'center',justifyContent:'center',backgroundColor:colors.brand,...(Platform.OS==='web'?{boxShadow:'0 3px 8px rgba(0,0,0,0.25)'}:{elevation:6,shadowColor:'#000',shadowOpacity:.25,shadowRadius:6})}}><Text style={{fontSize:25,fontWeight:'800',color:'#fff'}}>{aboveComposer?'↓':'↑'}</Text></Pressable>;
}

export function useScrollToTopButtonBottom(){
  const tabBarHeight=useBottomTabBarHeight();
  const pathname=usePathname();
  const isMessagesPage=pathname==='/chat'||pathname.startsWith('/chat/');
  return isMessagesPage?22:tabBarHeight+12;
}

export function getTabBarContentBottomPadding(tabBarHeight:number,desktopWeb:boolean){
  return Math.max(24,tabBarHeight+(desktopWeb?200:16));
}

export function usePullToRefresh(onRefresh:()=>void|Promise<void>,atTop:boolean){
  const [refreshing,setRefreshing]=useState(false);
  const [pullDistance,setPullDistance]=useState(0);
  const refreshingRef=useRef(false);
  const pullDistanceRef=useRef(0);
  const run=useCallback(async()=>{
    if(refreshingRef.current)return;
    refreshingRef.current=true;
    setRefreshing(true);
    setPullDistance(0);
    pullDistanceRef.current=0;
    try{await onRefresh();}
    finally{refreshingRef.current=false;setRefreshing(false);}
  },[onRefresh]);
  const panResponder=useMemo(()=>PanResponder.create({
    onStartShouldSetPanResponder:()=>false,
    onMoveShouldSetPanResponder:(_,gesture)=>atTop&&!refreshingRef.current&&gesture.dy>8&&Math.abs(gesture.dy)>Math.abs(gesture.dx),
    onPanResponderMove:(_,gesture)=>{
      const distance=Math.max(0,Math.min(80,gesture.dy));
      pullDistanceRef.current=distance;
      setPullDistance(distance);
    },
    onPanResponderRelease:()=>{
      const distance=pullDistanceRef.current;
      pullDistanceRef.current=0;
      if(distance>60)void run();
      else setPullDistance(0);
    },
    onPanResponderTerminate:()=>{pullDistanceRef.current=0;setPullDistance(0);},
  }),[atTop,run]);
  if(Platform.OS==='web')return {refreshControl:undefined,webPullHandlers:panResponder.panHandlers,refreshing,pullDistance};
  return {refreshControl:<RefreshControl refreshing={refreshing} onRefresh={()=>void run()} colors={['#5B5BD6']} tintColor="#5B5BD6"/>,webPullHandlers:{},refreshing,pullDistance:0};
}
