import {createContext,useContext,type RefObject} from 'react';
import {Platform, type View} from 'react-native';
import {BlurTargetView} from 'expo-blur';
import type {ReactNode} from 'react';

export type AppBlurTargetRoute='schedule'|'projects'|'payroll'|'settings'|'trash'|'audio-detector';
export const AppBlurTargetRefsContext=createContext<Record<AppBlurTargetRoute,RefObject<View|null>>|null>(null);

export function useAppBlurTarget(route:AppBlurTargetRoute){
  const refs=useContext(AppBlurTargetRefsContext);
  return refs?.[route];
}

export function AppBlurTargetScreen({route,children}:{route:AppBlurTargetRoute;children:ReactNode}){
  const refs=useContext(AppBlurTargetRefsContext);
  const targetRef=refs?.[route];
  if(Platform.OS!=='android'||!targetRef)return <>{children}</>;
  return <BlurTargetView ref={targetRef} style={{flex:1}}>{children}</BlurTargetView>;
}
