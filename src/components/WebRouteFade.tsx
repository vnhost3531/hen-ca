import {useLayoutEffect,useRef,type ReactNode} from 'react';
import {Animated,Easing,Platform,View,type StyleProp,type ViewStyle} from 'react-native';
import {usePathname} from 'expo-router';

const MAIN_TAB_PATHS=['/schedule','/projects','/payroll','/audio-detector','/settings'];
const mainTabForPath=(pathname:string)=>MAIN_TAB_PATHS.find(path=>pathname===path||pathname.startsWith(`${path}/`));

export function WebRouteFade({children,style}:{children:ReactNode;style?:StyleProp<ViewStyle>}){
  const pathname=usePathname();
  const opacity=useRef(new Animated.Value(1)).current;
  const previousPathname=useRef(pathname);

  useLayoutEffect(()=>{
    if(Platform.OS!=='web'||previousPathname.current===pathname)return;
    const previousTab=mainTabForPath(previousPathname.current);
    const nextTab=mainTabForPath(pathname);
    previousPathname.current=pathname;
    opacity.stopAnimation();
    if(previousTab&&nextTab&&previousTab!==nextTab){opacity.setValue(1);return;}
    opacity.setValue(0.5);
    const animation=Animated.timing(opacity,{toValue:1,duration:240,easing:Easing.out(Easing.cubic),useNativeDriver:false});
    animation.start();
    return()=>animation.stop();
  },[pathname,opacity]);

  return <Animated.View style={[{flex:1},style,Platform.OS==='web'?{opacity}:undefined]}>{children}</Animated.View>;
}
