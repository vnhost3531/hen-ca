import type {ReactNode} from 'react';
import {Platform,useWindowDimensions,View} from 'react-native';
import {useTheme} from '@/context/ThemeContext';

export const APP_PAGE_RADIUS = 24;
export const APP_PAGE_OVERLAP = 8;
export const APP_DESKTOP_CONTENT_MAX_WIDTH = 1320;
export const APP_DESKTOP_PAGE_MAX_WIDTH = 1480;
export const APP_DESKTOP_SIDE_BACKGROUND = '#4B5563';

export function AppPageShell({children,fullScreen=false,centeredFullScreen=false}:{children:ReactNode;fullScreen?:boolean;centeredFullScreen?:boolean}){
  const {colors}=useTheme();
  const {width}=useWindowDimensions();
  const desktopWeb=Platform.OS==='web'&&width>=1024;
  const desktopPage=desktopWeb&&(!fullScreen||centeredFullScreen);
  const topRadius=fullScreen||desktopPage?0:APP_PAGE_RADIUS;
  return <View style={{flex:1,position:'relative',marginTop:fullScreen?0:desktopPage?24:-APP_PAGE_OVERLAP,zIndex:10,elevation:10,backgroundColor:desktopPage?APP_DESKTOP_SIDE_BACKGROUND:'transparent'}}>
    <View style={{flex:1,minWidth:0,width:'100%',maxWidth:desktopPage?APP_DESKTOP_PAGE_MAX_WIDTH:undefined,alignSelf:'center',paddingTop:0,borderTopLeftRadius:topRadius,borderTopRightRadius:topRadius,overflow:'hidden',backgroundColor:colors.bg}}>
      <View style={{flex:1,minWidth:0,paddingTop:desktopPage&&!fullScreen?24:0}}>
        {children}
      </View>
    </View>
  </View>;
}
