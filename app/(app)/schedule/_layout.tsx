import {Stack} from 'expo-router';
import {Platform} from 'react-native';
import {WebRouteFade} from '@/components/WebRouteFade';
import {AppBlurTargetScreen} from '@/components/AppBlurTargetScreen';

export const unstable_settings={anchor:'index'};

export default function ScheduleLayout(){return <AppBlurTargetScreen route="schedule"><WebRouteFade><Stack screenOptions={{headerShown:false,freezeOnBlur:true,...(Platform.OS==='web'?{animation:'none' as const}:{})}}/></WebRouteFade></AppBlurTargetScreen>;}
