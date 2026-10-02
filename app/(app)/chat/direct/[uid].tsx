import {Platform, Pressable, Text, useWindowDimensions, View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {router, useLocalSearchParams, type Href} from 'expo-router';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useEffect, useState} from 'react';
import {ChatDeleteButton, ChatHeaderActions, ChatPanel} from '@/components/ChatPanel';
import {useAuth} from '@/context/AuthContext';
import {useTheme} from '@/context/ThemeContext';
import {COMMON_EVENTS_PROJECT_ID} from '@/services/events';
import {subscribePresenceUser} from '@/services/presence';

export default function DirectChat(){
  const {colors,isDark}=useTheme();
  const {user}=useAuth();
  const {width}=useWindowDimensions();
  const insets=useSafeAreaInsets();
  const desktopWeb=Platform.OS==='web'&&width>=1024;
  const {uid,name}=useLocalSearchParams<{uid:string;name?:string}>();
  const [online,setOnline]=useState<boolean>();
  useEffect(()=>subscribePresenceUser(uid,person=>setOnline(person.online)),[uid]);
  if(!uid||uid===user?.uid)return null;
  const displayName=name||'Người dùng';
  const header=({deleteConversation,deleting}:ChatHeaderActions)=><View style={{paddingHorizontal:14,paddingVertical:8,borderBottomWidth:1,borderBottomColor:colors.border}}>
    <View style={{flexDirection:'row',alignItems:'center',gap:10}}>
      <Pressable accessibilityRole="button" accessibilityLabel="Quay lại danh sách trò chuyện" onPress={()=>router.replace('/(app)/chat' as Href)} hitSlop={8} style={{width:38,height:38,borderRadius:19,alignItems:'center',justifyContent:'center',backgroundColor:colors.secondary}}><Ionicons name="arrow-back" size={21} color={colors.ink}/></Pressable>
      <View style={{flex:1,minWidth:0}}>
        <Text numberOfLines={1} style={{fontSize:16,fontWeight:'800',color:colors.ink}}>Trò chuyện với <Text style={{color:colors.dangerText}}>{displayName}</Text></Text>
        <View style={{flexDirection:'row',alignItems:'center',gap:5,marginTop:3}}><View style={{width:7,height:7,borderRadius:4,backgroundColor:online?colors.successText:colors.muted}}/><Text style={{fontSize:12,color:isDark?colors.muted:colors.mutedButtonText}}>{online?'Đang online':'Offline'}</Text></View>
      </View>
    </View>
    <ChatDeleteButton onPress={deleteConversation} busy={deleting}/>
  </View>;
  return <View style={{flex:1,backgroundColor:colors.bg,paddingTop:insets.top}}><ChatPanel projectId={COMMON_EVENTS_PROJECT_ID} directRecipient={{uid}} header={header} desktopCompact={desktopWeb}/></View>;
}
