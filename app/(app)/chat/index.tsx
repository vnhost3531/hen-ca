import {FlatList, Platform, Pressable, Text, useWindowDimensions, View} from 'react-native';
import {router} from 'expo-router';
import {useBottomTabBarHeight} from 'expo-router/js-tabs';
import {Ionicons} from '@expo/vector-icons';
import {useEffect, useMemo, useState} from 'react';
import {useAuth} from '@/context/AuthContext';
import {useTheme} from '@/context/ThemeContext';
import {getTabBarContentBottomPadding,useScrollMemory} from '@/lib/useScrollMemory';
import {PresenceUser, subscribePresence} from '@/services/presence';
import {DirectChatPreview,subscribeDirectChatPreviews} from '@/services/chat';

export default function ChatHome(){
  const {colors,isDark}=useTheme();
  const {user}=useAuth();
  const {width}=useWindowDimensions();
  const tabBarHeight=useBottomTabBarHeight();
  const isDesktopWeb=Platform.OS==='web'&&width>=1024;
  const [users,setUsers]=useState<PresenceUser[]>([]);
  const [previewState,setPreviewState]=useState<{uid:string;previews:Record<string,DirectChatPreview>}>({uid:'',previews:{}});
  const previews=previewState.uid===user?.uid?previewState.previews:{};
  const [loaded,setLoaded]=useState(false);
  const {ref:listRef,onScroll,onScrollBeginDrag,onTouchStart,onTouchMove,onTouchEnd,commitScroll,onContentSizeChange,onLayout}=useScrollMemory('chat-home',loaded);
  useEffect(()=>{if(isDesktopWeb)return;return subscribePresence(next=>{setUsers(next);setLoaded(true);});},[isDesktopWeb]);
  const contacts=useMemo(()=>users.filter(person=>person.uid!==user?.uid),[users,user?.uid]);
  useEffect(()=>{
    if(isDesktopWeb||!user?.uid)return;
    const uid=user.uid;
    return subscribeDirectChatPreviews(uid,next=>setPreviewState({uid,previews:next}));
  },[isDesktopWeb,user?.uid]);
  const openChat=(person:PresenceUser)=>router.push({pathname:'/(app)/chat/direct/[uid]',params:{uid:person.uid,name:person.displayName}});

  if(isDesktopWeb)return <View style={{flex:1,minWidth:0,alignItems:'center',justifyContent:'center',backgroundColor:colors.bg,paddingHorizontal:24,paddingVertical:24}}>
    <View style={{width:76,height:76,borderRadius:38,alignItems:'center',justifyContent:'center',backgroundColor:colors.secondary,marginBottom:16}}><Ionicons name="chatbubbles-outline" size={36} color={colors.brand}/></View>
    <Text style={{fontSize:18,fontWeight:'800',color:colors.ink}}>Chọn một cuộc trò chuyện</Text>
    <Text style={{marginTop:6,textAlign:'center',fontSize:13,color:colors.muted}}>Chọn người dùng ở danh sách bên trái để bắt đầu.</Text>
  </View>;

  return <View style={{flex:1,backgroundColor:colors.bg}}>
    <FlatList
      ref={listRef as React.RefObject<FlatList<PresenceUser>>}
      showsVerticalScrollIndicator={false}
      onScroll={onScroll}
      onScrollBeginDrag={onScrollBeginDrag}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={onTouchEnd}
      onScrollEndDrag={commitScroll}
      onMomentumScrollEnd={commitScroll}
      onContentSizeChange={onContentSizeChange}
      onLayout={onLayout}
      scrollEventThrottle={16}
      data={contacts}
      keyExtractor={person=>person.uid}
      contentContainerStyle={{paddingHorizontal:16,paddingTop:12,paddingBottom:getTabBarContentBottomPadding(tabBarHeight,isDesktopWeb)}}
      ListHeaderComponent={<View>
        <Pressable accessibilityRole="button" onPress={()=>router.push('/(app)/chat/group')} style={{flexDirection:'row',alignItems:'center',gap:isDesktopWeb?10:12,padding:isDesktopWeb?10:14,marginBottom:isDesktopWeb?14:20,borderRadius:14,backgroundColor:colors.secondary,borderWidth:1,borderColor:colors.border}}>
          <View style={{width:isDesktopWeb?38:42,height:isDesktopWeb?38:42,borderRadius:isDesktopWeb?19:21,alignItems:'center',justifyContent:'center',backgroundColor:colors.brand}}><Ionicons name="chatbubbles-outline" size={21} color="#FFFFFF"/></View>
          <View style={{flex:1}}><Text style={{fontSize:15,fontWeight:'800',color:colors.ink}}>Trò chuyện chung</Text><Text style={{fontSize:12,color:colors.muted,marginTop:2}}>Trao đổi với mọi người</Text></View>
          <Ionicons name="chevron-forward" size={18} color={colors.muted}/>
        </Pressable>
        <Text style={{fontSize:16,fontWeight:'800',color:colors.ink,marginBottom:8}}>Người dùng</Text>
      </View>}
      renderItem={({item})=>{const preview=previews[item.uid];const isUserStatus=!preview;const subtitle=preview?`${preview.lastSenderId===user?.uid?'Bạn: ':''}${preview.lastMessage}`:item.online?'Đang hoạt động':'Ngoại tuyến';const subtitleColor=isUserStatus&&!isDark?colors.mutedButtonText:colors.muted;return <Pressable accessibilityRole="button" accessibilityLabel={`Trò chuyện với ${item.displayName}`} onPress={()=>openChat(item)} style={{flexDirection:'row',alignItems:'center',gap:12,paddingVertical:isDesktopWeb?9:12,borderBottomWidth:1,borderBottomColor:colors.border}}>
        <View style={{width:isDesktopWeb?40:44,height:isDesktopWeb?40:44,borderRadius:isDesktopWeb?20:22,alignItems:'center',justifyContent:'center',backgroundColor:colors.secondary}}><Text style={{fontSize:17,fontWeight:'800',color:colors.brand}}>{item.displayName.trim().charAt(0).toUpperCase()}</Text><View style={{position:'absolute',right:0,bottom:0,width:12,height:12,borderRadius:6,backgroundColor:item.online?colors.successText:colors.muted,borderWidth:2,borderColor:colors.bg}}/></View>
        <View style={{flex:1,minWidth:0}}><Text numberOfLines={1} style={{fontSize:15,fontWeight:'700',color:colors.ink}}>{item.displayName}</Text><Text numberOfLines={1} style={{fontSize:12,color:subtitleColor,marginTop:3}}>{subtitle}</Text></View>
        <Ionicons name="chatbubble-outline" size={19} color={colors.brand}/>
      </Pressable>;}}
      ListEmptyComponent={<Text style={{paddingVertical:24,textAlign:'center',color:colors.muted}}>{loaded?'Chưa có người dùng khác.':'Đang tải danh sách người dùng…'}</Text>}
    />
  </View>;
}
