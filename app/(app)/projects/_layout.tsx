import {Stack} from 'expo-router';
import {Platform} from 'react-native';
import {WebRouteFade} from '@/components/WebRouteFade';
import {AppBlurTargetScreen} from '@/components/AppBlurTargetScreen';

export default function ProjectsLayout(){return <AppBlurTargetScreen route="projects"><WebRouteFade><Stack screenOptions={{headerShown:false,freezeOnBlur:true,...(Platform.OS==='web'?{animation:'none' as const}:{})}}/></WebRouteFade></AppBlurTargetScreen>;}
