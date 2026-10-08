import {useEffect, useState} from 'react';
import { Alert, AppState, LogBox, Platform, Pressable, Text, TextInput, useWindowDimensions, View } from 'react-native';
import {BeVietnamPro_400Regular, BeVietnamPro_600SemiBold, BeVietnamPro_800ExtraBold, useFonts} from '@expo-google-fonts/be-vietnam-pro';
import {SafeAreaProvider,useSafeAreaInsets} from 'react-native-safe-area-context';
import {KeyboardAvoidingView, KeyboardProvider} from 'react-native-keyboard-controller';
import { router, Stack, usePathname, type Href } from 'expo-router';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { StatusBar } from 'expo-status-bar';
import {Ionicons} from '@expo/vector-icons';

import {
  listenForEventDeletions,
  reconcileDeletedReminders,
  ensureDeletionChannel,
  listenForChatMessageOpens,
} from '@/lib/notifications';
import {
  listenForForegroundWebPush,
  registerWebPushToken,
  registerWebServiceWorker,
  startWebPushHeartbeat,
} from '@/lib/webNotifications';

import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '@/lib/firebase';
import {ThemeProvider,useTheme} from '@/context/ThemeContext';
import {WebNotifyBanner} from '@/components/WebNotifyBanner';
import {profileError} from '@/services/auth';
import {ConfirmDialog} from '@/components/ConfirmDialog';
import {SkyBlueHeaderBackground} from '@/components/SkyBlueHeaderBackground';
import {APP_HEADER_HEIGHT} from '@/components/AppHeaderBar';
import {KeyboardModalProvider,useKeyboardModalActive} from '@/context/KeyboardModalContext';
import {APP_DESKTOP_SIDE_BACKGROUND,APP_PAGE_OVERLAP,APP_PAGE_RADIUS} from '@/components/AppPageShell';
import {applyWebBackground, applyWebDocumentMetadata, applyWebGlobalFont, applyWebViewportInsets} from '@/lib/webShell';

// Firestore logs a benign error when background garbage collection cannot claim
// the IndexedDB primary tab lease (one-time cache reset or a second open tab).
LogBox.ignoreLogs(['Failed to obtain primary lease']);

export default function Layout() {
  useEffect(() => {
    if (Platform.OS === 'web') {
      applyWebDocumentMetadata();
      const stopInsets = applyWebViewportInsets();
      const serviceWorker = 'serviceWorker' in navigator ? navigator.serviceWorker : undefined;
      const onNotificationClick = (event: MessageEvent) => {
        const message = event.data as {type?: unknown; href?: unknown} | undefined;
        if (message?.type === 'open-chat-notification' && typeof message.href === 'string' && /^\/projects\/[^/]+\/events\/[^/]+$/.test(message.href)) {
          router.push(message.href as Href);
        }
      };
      serviceWorker?.addEventListener('message', onNotificationClick);
      void registerWebServiceWorker();
      let stopForeground: (() => void) | undefined;
      let activeForeground = true;
      listenForForegroundWebPush().then(stop => {
        if (activeForeground) stopForeground = stop;
        else stop();
      }).catch(() => {});
      return () => {
        activeForeground = false;
        stopForeground?.();
        stopInsets();
        serviceWorker?.removeEventListener('message', onNotificationClick);
      };
    }
    ensureDeletionChannel().catch(error =>
      console.info('Không tạo được kênh thông báo.', error)
    );

    const stop = listenForEventDeletions();
    const stopChatMessages = listenForChatMessageOpens();

    const stopAuth = onAuthStateChanged(auth, user => {
      if (user) {
        reconcileDeletedReminders().catch(error =>
          console.info('Chưa đồng bộ được nhắc lịch.', error)
        );
      }
    });

    const subscription = AppState.addEventListener(
      'change',
      state => {
        if (state === 'active') {
          reconcileDeletedReminders().catch(error =>
            console.info('Chưa đồng bộ được nhắc lịch.', error)
          );
        }
      }
    );

    return () => {
      stop();
      stopChatMessages();
      stopAuth();
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    let active = true;
    let stopHeartbeat: (() => void) | undefined;
    const stop = onAuthStateChanged(auth, user => {
      stopHeartbeat?.();
      stopHeartbeat = undefined;
      if (!active || !user) return;
      registerWebPushToken(user.uid).catch(error =>
        console.info('Chưa đăng ký được thông báo web.', error)
      );
      stopHeartbeat = startWebPushHeartbeat(user.uid);
    });
    return () => { active = false; stopHeartbeat?.(); stop(); };
  }, []);

  return <KeyboardProvider><SafeAreaProvider><ThemeProvider><KeyboardModalProvider><ThemedApp/></KeyboardModalProvider></ThemeProvider></SafeAreaProvider></KeyboardProvider>;
}

type DefaultPropsTarget={defaultProps?:Record<string,unknown>};
function ThemedApp(){
  const{isDark,colors}=useTheme();
  const {width}=useWindowDimensions();
  const insets=useSafeAreaInsets();
  const pathname=usePathname();
  const keyboardModalActive=useKeyboardModalActive();
  const fullScreenChat=false;
  const desktopAppPage=Platform.OS==='web'&&width>=1024&&!fullScreenChat&&!['/login','/register'].includes(pathname);
  const isAndroidChatScreen=Platform.OS==='android'&&(pathname.includes('/events/')&&!pathname.endsWith('/events/new'));
  const[fontsLoaded]=useFonts({BeVietnamPro_400Regular,BeVietnamPro_600SemiBold,BeVietnamPro_800ExtraBold,...Ionicons.font});
  const[fontDefaultsApplied,setFontDefaultsApplied]=useState(false);
  useEffect(()=>{if(Platform.OS==='web')applyWebBackground(desktopAppPage?APP_DESKTOP_SIDE_BACKGROUND:colors.bg);},[colors.bg,desktopAppPage]);
  useEffect(()=>{
    if(!fontsLoaded)return;
    const textTarget=Text as unknown as DefaultPropsTarget;
    const inputTarget=TextInput as unknown as DefaultPropsTarget;
    const previousTextDefaults=textTarget.defaultProps;
    const previousInputDefaults=inputTarget.defaultProps;
    const defaultFontStyle={fontFamily:'BeVietnamPro_400Regular'};
    textTarget.defaultProps={...previousTextDefaults,style:[defaultFontStyle,previousTextDefaults?.style]};
    inputTarget.defaultProps={...previousInputDefaults,style:[defaultFontStyle,previousInputDefaults?.style]};
    if(Platform.OS==='web')applyWebGlobalFont();
    setFontDefaultsApplied(true);
    return()=>{textTarget.defaultProps=previousTextDefaults;inputTarget.defaultProps=previousInputDefaults;};
  },[fontsLoaded]);
  const stack = (
    <>
      <SkyBlueHeaderBackground dark={isDark} height={Math.max(0,APP_HEADER_HEIGHT+insets.top-APP_PAGE_OVERLAP+APP_PAGE_RADIUS)}/>
      <View style={{flex:1}}>
        <Stack
          screenOptions={{
            headerShown: false,
            freezeOnBlur: true,
            ...(Platform.OS==='web'?{animation:'none' as const}:{}),
            contentStyle:{backgroundColor:'transparent',overflow:'visible',zIndex:2},
          }}
        >
          <Stack.Screen name="(app)" />

          <Stack.Screen
            name="(auth)"
            options={{
              headerShown: false,
            }}
          />
        </Stack>
      </View>
    </>
  );

  const appContainer=Platform.OS==='web'
    ? <View style={{flex:1,position:'relative',overflow:'hidden'}}>{stack}</View>
    : <KeyboardAvoidingView enabled={!isAndroidChatScreen&&!keyboardModalActive} behavior={Platform.OS==='android'?'padding':'translate-with-padding'} keyboardVerticalOffset={Platform.OS==='android'?-insets.bottom:0} style={{flex:1,position:'relative'}}>
        {stack}
      </KeyboardAvoidingView>;

  if(!fontsLoaded||!fontDefaultsApplied)return null;

  return (
    <AuthProvider>
      <StatusBar style={isDark?'light':'dark'} />
      {Platform.OS === 'web' && <WebTopBanner/>}
      {appContainer}
    </AuthProvider>
  );
}

function WebTopBanner() {
  return <WebNotifyBanner/>;
}

function headerBackFallback(pathname:string):Href {
  const projectMatch=pathname.match(/^\/projects\/([^/]+)/);
  if(!projectMatch)return '/(app)/schedule';
  return pathname===`/projects/${projectMatch[1]}`?'/(app)/projects':`/(app)/projects/${projectMatch[1]}` as Href;
}

export function AppHeaderLeft() {
  const pathname=usePathname();
  const {signOut}=useAuth();
  const {colors}=useTheme();
  const [confirming,setConfirming]=useState(false);
  const [signingOut,setSigningOut]=useState(false);
  const signOutConfirmed=async()=>{if(signingOut)return;setSigningOut(true);try{await signOut();setConfirming(false);}catch(error){Alert.alert('Chưa đăng xuất được',profileError(error));}finally{setSigningOut(false);}};
  if(pathname==='/schedule'||pathname==='/projects'||pathname==='/payroll')return <><Pressable accessibilityRole="button" accessibilityLabel="Đăng xuất" onPress={()=>setConfirming(true)} style={{height:44,justifyContent:'center',paddingHorizontal:8}}><Text style={{fontSize:14,fontWeight:'700',color:colors.brand}}>Đăng xuất</Text></Pressable><ConfirmDialog visible={confirming} title="Đăng xuất" message="Bạn có chắc muốn đăng xuất?" actions={[{title:signingOut?'Đang đăng xuất…':'Đăng xuất',danger:true,disabled:signingOut,onPress:signOutConfirmed}]} onCancel={()=>!signingOut&&setConfirming(false)} cancelDisabled={signingOut}/></>;
  return <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" onPress={()=>{if(router.canGoBack())router.back();else router.replace(headerBackFallback(pathname));}} style={{width:44,height:44,alignItems:'center',justifyContent:'center'}}><Text style={{fontSize:30,color:colors.ink}}>‹</Text></Pressable>;
}
