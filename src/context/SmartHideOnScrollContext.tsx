import {createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import {Animated, Easing, Platform} from 'react-native';

const SCROLL_IDLE_DELAY_MS=200;
const HIDE_ON_SCROLL_ENABLED=false;

type SmartHideOnScrollContextValue={
  progress:Animated.Value;
  isScrolling:boolean;
  syncScrollPosition:(key:string,offset:number)=>void;
  beginTouch:(key:string)=>void;
  endTouch:(key:string)=>void;
  reportScroll:(key:string,offset:number)=>void;
  beginScroll:(key:string)=>void;
  endScroll:(key:string)=>void;
  reveal:(immediate?:boolean)=>void;
};

const EMPTY_CONTEXT:SmartHideOnScrollContextValue={
  progress:new Animated.Value(0),
  isScrolling:false,
  syncScrollPosition:()=>{},
  beginTouch:()=>{},
  endTouch:()=>{},
  reportScroll:()=>{},
  beginScroll:()=>{},
  endScroll:()=>{},
  reveal:()=>{},
};

const SmartHideOnScrollContext=createContext<SmartHideOnScrollContextValue>(EMPTY_CONTEXT);

export function SmartHideOnScrollProvider({children}:{children:ReactNode}) {
  const progress=useRef(new Animated.Value(0)).current;
  const scrollState=useRef({offsets:new Map<string,number>(),hidden:false,draggingKeys:new Set<string>(),touchKeys:new Set<string>()});
  const idleTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  const [isScrolling,setIsScrolling]=useState(false);

  const setHidden=useCallback((hidden:boolean)=>{
    const state=scrollState.current;
    if(state.hidden===hidden)return;
    state.hidden=hidden;
    progress.stopAnimation();
    Animated.timing(progress,{
      toValue:hidden?1:0,
      duration:hidden?100:220,
      easing:Easing.out(Easing.cubic),
      useNativeDriver:Platform.OS!=='web',
      isInteraction:false,
    }).start();
  },[progress]);

  const clearIdleTimer=useCallback(()=>{
    if(idleTimer.current)clearTimeout(idleTimer.current);
    idleTimer.current=undefined;
  },[]);

  const revealWhenIdle=useCallback(()=>{
    if(!HIDE_ON_SCROLL_ENABLED)return;
    clearIdleTimer();
    idleTimer.current=setTimeout(()=>{
      idleTimer.current=undefined;
      if(scrollState.current.draggingKeys.size>0||scrollState.current.touchKeys.size>0)return;
      setIsScrolling(false);
      setHidden(false);
    },SCROLL_IDLE_DELAY_MS);
  },[clearIdleTimer,setHidden]);

  const beginScroll=useCallback((key:string)=>{
    if(!HIDE_ON_SCROLL_ENABLED)return;
    clearIdleTimer();
    const state=scrollState.current;
    state.draggingKeys.add(key);
    setIsScrolling(true);
    setHidden(true);
  },[clearIdleTimer,setHidden]);

  const endScroll=useCallback((key:string)=>{
    if(!HIDE_ON_SCROLL_ENABLED)return;
    const state=scrollState.current;
    if(!state.draggingKeys.delete(key))return;
    revealWhenIdle();
  },[revealWhenIdle]);

  const beginTouch=useCallback((key:string)=>{
    if(!HIDE_ON_SCROLL_ENABLED)return;
    clearIdleTimer();
    scrollState.current.touchKeys.add(key);
  },[clearIdleTimer]);

  const endTouch=useCallback((key:string)=>{
    if(!HIDE_ON_SCROLL_ENABLED)return;
    const state=scrollState.current;
    if(!state.touchKeys.delete(key)||state.touchKeys.size>0||state.draggingKeys.size>0)return;
    if(state.hidden)revealWhenIdle();
  },[revealWhenIdle]);

  const syncScrollPosition=useCallback((key:string,offset:number)=>{
    if(Number.isFinite(offset))scrollState.current.offsets.set(key,offset);
  },[]);

  const reportScroll=useCallback((key:string,offset:number)=>{
    if(!Number.isFinite(offset))return;
    const state=scrollState.current;
    const previousOffset=state.offsets.get(key);
    state.offsets.set(key,offset);
    if(!HIDE_ON_SCROLL_ENABLED)return;
    if(previousOffset===undefined)return;
    const delta=offset-previousOffset;
    if(Math.abs(delta)<0.5)return;
    setIsScrolling(true);
    setHidden(true);
    revealWhenIdle();
  },[revealWhenIdle,setHidden]);

  const reveal=useCallback((immediate=false)=>{
    clearIdleTimer();
    const state=scrollState.current;
    state.draggingKeys.clear();
    state.touchKeys.clear();
    setIsScrolling(false);
    if(immediate){
      state.hidden=false;
      progress.stopAnimation();
      progress.setValue(0);
    }else setHidden(false);
  },[clearIdleTimer,progress,setHidden]);

  useEffect(()=>()=>{
    clearIdleTimer();
    progress.stopAnimation();
  },[clearIdleTimer,progress]);

  useEffect(()=>{
    if(HIDE_ON_SCROLL_ENABLED)return;
    clearIdleTimer();
    const state=scrollState.current;
    state.hidden=false;
    state.draggingKeys.clear();
    state.touchKeys.clear();
    setIsScrolling(false);
    progress.stopAnimation();
    progress.setValue(0);
  },[clearIdleTimer,progress]);

  const value=useMemo(()=>({progress,isScrolling,syncScrollPosition,beginTouch,endTouch,reportScroll,beginScroll,endScroll,reveal}),[progress,isScrolling,syncScrollPosition,beginTouch,endTouch,reportScroll,beginScroll,endScroll,reveal]);
  return <SmartHideOnScrollContext.Provider value={value}>{children}</SmartHideOnScrollContext.Provider>;
}

export function useSmartHideOnScroll(){
  return useContext(SmartHideOnScrollContext);
}
