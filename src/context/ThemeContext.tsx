import AsyncStorage from '@react-native-async-storage/async-storage';
import React, {createContext, useContext, useEffect, useMemo, useState} from 'react';
import {useColorScheme} from 'react-native';

export type ThemeMode='light'|'dark'|'system';
export const lightTheme={brand:'#5B5BD6',brandButton:'#5B5BD6',onBrand:'#FFFFFF',ink:'#172033',muted:'#667085',bg:'#F8FAFC',card:'#FFFFFF',danger:'#C43232',dangerButton:'#DC2626',onDanger:'#FFFFFF',border:'#E2E8F0',input:'#FFFFFF',placeholder:'#98A2B3',secondary:'#EEF0FF',secondaryText:'#5B5BD6',secondaryBorder:'#C7CCFF',successButton:'#16A34A',onSuccess:'#FFFFFF',infoButton:'#93C5FD',onInfo:'#000000',mutedButton:'rgba(107,114,128,0.10)',mutedButtonText:'#4B5563',mutedButtonBorder:'rgba(107,114,128,0.28)',description:'#F8FAFC',descriptionText:'#344054',header:'#F8FAFC',deleteBg:'#FEE4E2',dangerText:'#DC2626',successText:'#16A34A',amount:'#2563EB',notArrived:'#93C5FD'};
export const darkTheme={brand:'#818CF8',brandButton:'#4F46E5',onBrand:'#FFFFFF',ink:'#F3F4F6',muted:'#9CA3AF',bg:'#0F1115',card:'#181B22',danger:'#F87171',dangerButton:'#B91C1C',onDanger:'#FFFFFF',border:'#303640',input:'#20242D',placeholder:'#9CA3AF',secondary:'#252A36',secondaryText:'#C7D2FE',secondaryBorder:'#3B4260',successButton:'#16A34A',onSuccess:'#FFFFFF',infoButton:'#60A5FA',onInfo:'#0B1220',mutedButton:'#2A2F3A',mutedButtonText:'#CBD5E1',mutedButtonBorder:'#3B4352',description:'#20242D',descriptionText:'#D1D5DB',header:'#181B22',deleteBg:'#3B2024',dangerText:'#F87171',successText:'#4ADE80',amount:'#60A5FA',notArrived:'#60A5FA'};
type ThemeValue={mode:ThemeMode;isDark:boolean;colors:typeof lightTheme;themeLabel:string;setThemeMode:(mode:ThemeMode)=>void;cycleTheme:()=>void;toggleTheme:()=>void};
const ThemeContext=createContext<ThemeValue|null>(null);
const STORAGE_KEY='hen-ca-theme';
const MODE_ORDER:ThemeMode[]=['system','light','dark'];
const MODE_LABELS:Record<ThemeMode,string>={system:'Theo hệ thống',light:'Sáng',dark:'Tối'};

export function ThemeProvider({children}:{children:React.ReactNode}){
  const systemScheme=useColorScheme();
  const[mode,setMode]=useState<ThemeMode>('system');
  useEffect(()=>{AsyncStorage.getItem(STORAGE_KEY).then(saved=>{if(saved==='light'||saved==='dark'||saved==='system')setMode(saved);}).catch(()=>{});},[]);
  // 'system' follows the phone setting, so the app no longer flashes light mode on start.
  const isDark=mode==='system'?systemScheme==='dark':mode==='dark';
  const value=useMemo<ThemeValue>(()=>{
    const persist=(next:ThemeMode)=>{setMode(next);AsyncStorage.setItem(STORAGE_KEY,next).catch(()=>{});};
    return {
      mode,
      isDark,
      colors:isDark?darkTheme:lightTheme,
      themeLabel:MODE_LABELS[mode],
      setThemeMode:persist,
      cycleTheme:()=>persist(MODE_ORDER[(MODE_ORDER.indexOf(mode)+1)%MODE_ORDER.length]),
      toggleTheme:()=>persist(isDark?'light':'dark'),
    };
  },[mode,isDark]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
export function useTheme(){const value=useContext(ThemeContext);if(!value)throw new Error('ThemeProvider is missing');return value;}
