import {useEffect, useMemo, useRef, useState} from 'react';
import {FlatList, Platform, Pressable, Text, TextInput, useWindowDimensions, View, type GestureResponderEvent} from 'react-native';
import {router, usePathname} from 'expo-router';
import {useBottomTabBarHeight} from 'expo-router/js-tabs';
import {Ionicons} from '@expo/vector-icons';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useAuth} from '@/context/AuthContext';
import {useTheme} from '@/context/ThemeContext';
import {useSmartHideOnScroll} from '@/context/SmartHideOnScrollContext';
import {PresenceUser, subscribePresence} from '@/services/presence';
import {DirectChatPreview,subscribeDirectChatPreviews} from '@/services/chat';
import {SkyBlueHeaderBackground} from '@/components/SkyBlueHeaderBackground';
import {useChatHeaderBackground} from '@/context/ChatHeaderBackgroundContext';
import {getTabBarContentBottomPadding} from '@/lib/useScrollMemory';

export function ChatSidebar(){
  const {colors,isDark}=useTheme();
  const {height:headerBackgroundHeight}=useChatHeaderBackground();
  const {user}=useAuth();
  const {syncScrollPosition,beginTouch,endTouch,reportScroll,beginScroll,endScroll}=useSmartHideOnScroll();
  const insets=useSafeAreaInsets();
  const {width}=useWindowDimensions();
  const tabBarHeight=useBottomTabBarHeight();
  const isDesktopWeb=Platform.OS==='web'&&width>=1024;
  const pathname=usePathname();
  const [users,setUsers]=useState<PresenceUser[]>([]);
  const [previewState,setPreviewState]=useState<{uid:string;previews:Record<string,DirectChatPreview>}>({uid:'',previews:{}});
  const previews=previewState.uid===user?.uid?previewState.previews:{};
  const [loaded,setLoaded]=useState(false);
  const [search,setSearch]=useState('');
  const touchStart=useRef<{x:number;y:number}|undefined>(undefined);
  const touchActive=useRef(false);
  const touchDragging=useRef(false);
  const offsetRef=useRef(0);

  const onSidebarTouchStart=(event:GestureResponderEvent)=>{touchActive.current=true;beginTouch('chat-sidebar');touchStart.current={x:event.nativeEvent.pageX,y:event.nativeEvent.pageY};touchDragging.current=false;};
  const onSidebarTouchMove=(event:GestureResponderEvent)=>{
    const start=touchStart.current;
    if(!start||touchDragging.current)return;
    const deltaX=event.nativeEvent.pageX-start.x;
    const deltaY=event.nativeEvent.pageY-start.y;
    if(Math.abs(deltaY)>4&&Math.abs(deltaY)>Math.abs(deltaX)){touchDragging.current=true;beginScroll('chat-sidebar');}
  };
  const onSidebarTouchEnd=()=>{touchActive.current=false;touchStart.current=undefined;endTouch('chat-sidebar');if(!touchDragging.current)return;touchDragging.current=false;endScroll('chat-sidebar');};

  useEffect(()=>subscribePresence(next=>{setUsers(next);setLoaded(true);}),[]);
  useEffect(()=>{syncScrollPosition('chat-sidebar',offsetRef.current);},[pathname,syncScrollPosition]);
  const contacts=useMemo(()=>users
    .filter(person=>person.uid!==user?.uid&&person.displayName.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))
    .sort((a,b)=>Number(b.online)-Number(a.online)||a.displayName.localeCompare(b.displayName)),[users,user?.uid,search]);
  useEffect(()=>{
    if(!user?.uid)return;
    const uid=user.uid;
    return subscribeDirectChatPreviews(uid,next=>setPreviewState({uid,previews:next}));
  },[user?.uid]);
  const selectedUid=pathname.match(/\/chat\/direct\/([^/]+)/)?.[1];
  const isChatListPage=pathname==='/chat';
  const groupSelected=pathname.endsWith('/chat/group');
  const openChat=(person:PresenceUser)=>router.push({pathname:'/(app)/chat/direct/[uid]',params:{uid:person.uid,name:person.displayName}});

  const topPadding=Math.max(insets.top,16);
  return <View style={{width:340,maxWidth:'38%',minWidth:280,position:'relative',backgroundColor:colors.card,borderRightWidth:1,borderRightColor:colors.border,paddingTop:topPadding,paddingHorizontal:14,paddingBottom:12}}>
    {!isChatListPage&&<View  style={[{pointerEvents: "none"}, {position:'absolute',top:0,left:0,right:0,height:headerBackgroundHeight,backgroundColor:'#5DA2E8'}]}><SkyBlueHeaderBackground dark={isDark} height={headerBackgroundHeight}/></View>}
    <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginBottom:16,paddingHorizontal:4}}>
      <Text style={{fontSize:23,fontWeight:'800',color:isChatListPage?colors.ink:'#FFFFFF',...(Platform.OS==='web'?{textShadow:isChatListPage?'none':'0 0.8px 1.6px #00000066'}:{textShadowColor:isChatListPage?'transparent':'#00000066',textShadowOffset:{width:0,height:0.8},textShadowRadius:isChatListPage?0:1.6})}}>Trò chuyện</Text>
      <Ionicons name="chatbubbles" size={22} color={isChatListPage?colors.brand:'#FFFFFF'}/>
    </View>
    <View style={{height:40,flexDirection:'row',alignItems:'center',gap:8,paddingHorizontal:12,borderRadius:12,backgroundColor:colors.input,borderWidth:1,borderColor:colors.border,marginBottom:12}}>
      <Ionicons name="search-outline" size={17} color={colors.muted}/>
      <TextInput value={search} onChangeText={setSearch} placeholder="Tìm người dùng" placeholderTextColor={colors.placeholder} style={{flex:1,minWidth:0,paddingVertical:0,color:colors.ink,fontSize:13}}/>
    </View>
    <Pressable accessibilityRole="button" onPress={()=>router.push('/(app)/chat/group')} style={({pressed})=>({flexDirection:'row',alignItems:'center',gap:10,padding:10,borderRadius:12,backgroundColor:groupSelected?colors.secondary:'transparent',marginBottom:14,opacity:pressed?0.8:1})}>
      <View style={{width:40,height:40,borderRadius:20,alignItems:'center',justifyContent:'center',backgroundColor:colors.brand}}><Ionicons name="people-outline" size={20} color="#FFFFFF"/></View>
      <View style={{flex:1,minWidth:0}}><Text numberOfLines={1} style={{fontSize:14,fontWeight:'700',color:colors.ink}}>Trò chuyện chung</Text><Text numberOfLines={1} style={{fontSize:11,color:colors.muted,marginTop:2}}>Trao đổi với mọi người</Text></View>
      <Ionicons name="chevron-forward" size={16} color={colors.muted}/>
    </Pressable>
    <Text style={{fontSize:11,fontWeight:'800',letterSpacing:0.6,color:colors.muted,paddingHorizontal:8,paddingBottom:6}}>NGƯỜI DÙNG</Text>
    <FlatList
      style={{flex:1}}
      onScroll={event=>{const offset=event.nativeEvent.contentOffset.y;offsetRef.current=offset;reportScroll('chat-sidebar',offset);}}
      onScrollBeginDrag={()=>{if(touchActive.current)touchDragging.current=true;beginScroll('chat-sidebar');}}
      onScrollEndDrag={()=>{if(!touchActive.current&&!touchDragging.current)endScroll('chat-sidebar');}}
      {...(Platform.OS==='web'?{onTouchStart:onSidebarTouchStart,onTouchMove:onSidebarTouchMove,onTouchEnd:onSidebarTouchEnd,onTouchCancel:onSidebarTouchEnd}:{})}
      scrollEventThrottle={16}
      data={contacts}
      contentContainerStyle={{paddingBottom:getTabBarContentBottomPadding(tabBarHeight,isDesktopWeb)}}
      keyExtractor={person=>person.uid}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      renderItem={({item})=>{
        const selected=selectedUid===item.uid;
        const preview=previews[item.uid];
        const subtitle=preview?`${preview.lastSenderId===user?.uid?'Bạn: ':''}${preview.lastMessage}`:item.online?'Đang hoạt động':'Ngoại tuyến';
        return <Pressable accessibilityRole="button" accessibilityLabel={`Trò chuyện với ${item.displayName}`} onPress={()=>openChat(item)} style={({pressed})=>({flexDirection:'row',alignItems:'center',gap:10,padding:9,borderRadius:12,backgroundColor:selected?colors.secondary:'transparent',opacity:pressed?0.78:1})}>
          <View style={{width:42,height:42,borderRadius:21,alignItems:'center',justifyContent:'center',backgroundColor:colors.secondary}}>
            <Text style={{fontSize:16,fontWeight:'800',color:colors.brand}}>{item.displayName.trim().charAt(0).toUpperCase()}</Text>
            <View style={{position:'absolute',right:0,bottom:0,width:11,height:11,borderRadius:6,backgroundColor:item.online?colors.successText:colors.muted,borderWidth:2,borderColor:colors.card}}/>
          </View>
          <View style={{flex:1,minWidth:0}}><Text numberOfLines={1} style={{fontSize:13,fontWeight:'700',color:colors.ink}}>{item.displayName}</Text><Text numberOfLines={1} style={{fontSize:11,color:colors.muted,marginTop:3}}>{subtitle}</Text></View>
          <Ionicons name="chatbubble-outline" size={17} color={selected?colors.brand:colors.muted}/>
        </Pressable>;
      }}
      ListEmptyComponent={<Text style={{paddingHorizontal:8,paddingVertical:18,color:colors.muted,fontSize:12}}>{loaded?(search?'Không tìm thấy người dùng.':'Chưa có người dùng khác.'):'Đang tải danh sách…'}</Text>}
    />
  </View>;
}
