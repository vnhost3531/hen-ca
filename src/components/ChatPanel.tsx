import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, FlatList, NativeScrollEvent, NativeSyntheticEvent, Platform, Pressable, StyleSheet, Text, TextInput, View, type LayoutChangeEvent, type ListRenderItemInfo, type ScrollViewProps, type TextStyle } from 'react-native';
import {SafeAreaModal as Modal} from '@/components/SafeAreaModal';
import {useFocusEffect,usePathname} from 'expo-router';
import {Ionicons} from '@expo/vector-icons';
import {useBottomTabBarHeight} from 'expo-router/js-tabs';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {KeyboardChatScrollView, KeyboardStickyView} from 'react-native-keyboard-controller';
import {useSharedValue} from 'react-native-reanimated';
import { useAuth } from '@/context/AuthContext';
import { CHAT_PAGE_SIZE, ChatCursor, ChatPage, cleanupExpiredDirectMessages, deleteDirectMessages, directChatId, ensureDirectChat, loadOlderDirectMessages, loadOlderMessages, markChatNotificationsRead, sendDirectMessage, subscribeDirectMessages, subscribeMessages, sendMessage } from '@/services/chat';
import { ChatMessage } from '@/lib/types';
import { Button, Card, DesktopCompactProvider, Field } from './ui';
import {KeyboardModalContent} from './KeyboardModalContent';
import { validateMessage } from '@/lib/validation';
import {useTheme} from '@/context/ThemeContext';
import {clearPresentedChatNotification} from '@/lib/notifications';
import {ScrollToTopButton, useScrollMemory} from '@/lib/useScrollMemory';
import {formatVietnamDate,formatVietnamTime,vietnamDayNumber} from '@/lib/vietnamTime';
import {showAlert} from '@/lib/alerts';
import {SkyBlueHeaderBackground} from '@/components/SkyBlueHeaderBackground';
import {useChatHeaderBackground} from '@/context/ChatHeaderBackgroundContext';
import {isChatPanelRoute} from '@/lib/chatRoutes';

const DELETE_ALL_PIN='030601';

function shouldAutoFocusChatInput(){
  if(Platform.OS!=='web')return true;
  const mobileUserAgent=typeof navigator!=='undefined'&&/Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  const coarsePointer=typeof window!=='undefined'&&window.matchMedia?.('(pointer: coarse)').matches;
  return mobileUserAgent||!!coarsePointer;
}

function conversationDayLabel(date:Date){
  const daysAgo=vietnamDayNumber(new Date())-vietnamDayNumber(date);
  if(daysAgo===0)return 'Hôm nay';
  if(daysAgo===1)return 'Hôm qua';
  return formatVietnamDate(date);
}

function mergeChatMessages(...groups:ChatMessage[][]){
  const byId=new Map<string,ChatMessage>();
  groups.flat().forEach(message=>byId.set(message.id,message));
  return [...byId.values()].sort((left,right)=>{
    const timeDifference=(left.createdAt?.toMillis()??Number.MAX_SAFE_INTEGER)-(right.createdAt?.toMillis()??Number.MAX_SAFE_INTEGER);
    return timeDifference||left.id.localeCompare(right.id);
  });
}

export type ChatHeaderActions={deleteConversation:()=>void;deleting:boolean};
export function ChatDeleteButton({onPress,busy}:{onPress:()=>void;busy:boolean}){
  return <Button compact danger title={busy?'Đang xóa…':'Xóa toàn bộ tin nhắn'} onPress={onPress} disabled={busy} style={{alignSelf:'flex-start',marginVertical:3}}/>;
}

function ChatSendButton({onPress,busy,compact=false}:{onPress:()=>void;busy:boolean;compact?:boolean}){
  const size=compact?38:44;
  return <Pressable accessibilityRole="button" accessibilityLabel={busy?'Đang gửi tin nhắn':'Gửi tin nhắn'} accessibilityState={{disabled:busy}} disabled={busy} onPress={onPress} style={({pressed})=>[{width:size,height:size,alignItems:'center',justifyContent:'center'},busy&&{opacity:0.5},pressed&&!busy&&{opacity:0.65,transform:[{scale:0.96}]}]}>
    {busy?<ActivityIndicator size="small" color="#0084FF"/>:<Ionicons name="send" size={compact?18:22} color="#0084FF"/>}
  </Pressable>;
}

type HoverTimestamp={left:number;top:number;date:Date};

const styles=StyleSheet.create({
  container:{flex:1,minHeight:0},
  panel:{flex:1,position:'relative',overflow:'visible'},
  listContainer:{flex:1,minHeight:0},
  list:{flex:1,minHeight:0},
  listContent:{paddingBottom:12},
  compactListContent:{paddingHorizontal:12},
  composer:{flexShrink:0,flexDirection:'row',alignItems:'center',gap:8},
  composerStack:{position:'relative'},
  stickyComposer:{zIndex:1,elevation:1},
  composerStandard:{paddingTop:8,paddingBottom:8},
  composerCompact:{padding:10},
  composerInput:{flex:1,marginBottom:0,paddingVertical:8,borderRadius:20,minHeight:40,maxHeight:100},
});

type ChatMessageRowProps={
  item:ChatMessage;
  previousTimestamp?:number;
  directRecipient:boolean;
  desktopCompact:boolean;
  userId?:string;
  ownMessageColor:string;
  otherMessageColor:string;
  inkColor:string;
  mutedColor:string;
  revealed:boolean;
  onReveal:(messageId:string)=>void;
  onMessageRef:(messageId:string,node:View|null)=>void;
  onHoverTimestamp:(messageId:string,date:Date,allowOutside:boolean)=>void;
  onHoverOut:()=>void;
};

const ChatMessageRow=React.memo(function ChatMessageRow({item,previousTimestamp,directRecipient,desktopCompact,userId,ownMessageColor,otherMessageColor,inkColor,mutedColor,revealed,onReveal,onMessageRef,onHoverTimestamp,onHoverOut}:ChatMessageRowProps){
  const messageDate=item.createdAt?.toDate();
  const previousDate=previousTimestamp===undefined?undefined:new Date(previousTimestamp);
  const startsNewDay=!!messageDate&&(!previousDate||vietnamDayNumber(messageDate)!==vietnamDayNumber(previousDate));
  const messageGap=messageDate&&previousDate?messageDate.getTime()-previousDate.getTime():undefined;
  const showTime=startsNewDay||(!startsNewDay&&messageGap!==undefined&&messageGap>=5*60*1000);
  const separator=messageDate&&showTime?(startsNewDay?`${conversationDayLabel(messageDate)} · ${formatVietnamTime(messageDate)}`:formatVietnamTime(messageDate)):undefined;
  const mine=item.authorId===userId;
  const directStyle=directRecipient?{alignSelf:mine?'flex-end' as const:'flex-start' as const,maxWidth:Platform.OS==='web'?'100%' as const:'60%' as const,backgroundColor:mine?ownMessageColor:otherMessageColor,padding:desktopCompact?12:18,borderRadius:18,marginBottom:desktopCompact?8:16}:undefined;
  const messageColor=directRecipient&&mine?'#FFFFFF':inkColor;
  const timeColor=directRecipient&&mine?'rgba(255,255,255,0.78)':mutedColor;
  const messageBubble=<Card style={directStyle}>
    {!directRecipient&&<Text style={{fontWeight:'700',color:messageColor}}>{item.authorName}</Text>}
    <Text style={[{color:messageColor,maxWidth:'100%',flexShrink:1},Platform.OS==='web'?({wordBreak:'break-word'} as unknown as TextStyle):undefined]}>{item.body}</Text>
    {!item.createdAt&&<Text style={{alignSelf:'flex-end',color:timeColor,fontSize:11,marginTop:5}}>Đang gửi…</Text>}
  </Card>;
  return <Pressable
    onPress={Platform.OS==='web'?undefined:()=>onReveal(item.id)}
    style={{width:'100%',overflow:'visible'}}
  >
    {separator&&<Text style={{alignSelf:'center',color:mutedColor,fontSize:11,fontWeight:'600',marginTop:12,marginBottom:8}}>{separator}</Text>}
    {Platform.OS==='web'?<View style={{width:'100%',flexDirection:'row',alignItems:'center',justifyContent:mine?'flex-end':'flex-start',overflow:'visible'}}><Pressable
      ref={node=>{onMessageRef(item.id,node as unknown as View|null);}}
      onHoverIn={messageDate?()=>onHoverTimestamp(item.id,messageDate,!mine):undefined}
      onHoverOut={onHoverOut}
      style={{alignSelf:mine?'flex-end':'flex-start',maxWidth:directRecipient?'60%':'100%',minWidth:0,overflow:'visible',flexShrink:1}}
    >{messageBubble}</Pressable></View>:<View>{messageBubble}{revealed&&messageDate&&<Text style={{alignSelf:mine?'flex-end':'flex-start',color:mutedColor,fontSize:11,marginTop:-10,marginBottom:8}}>{formatVietnamTime(messageDate)}</Text>}</View>}
  </Pressable>;
});

export function ChatPanel({projectId,eventId,header,directRecipient,overlayHeader=false,desktopCompact=false,headerBackgroundVariant='sky'}:{projectId:string;eventId?:string;header?:React.ReactElement|((actions:ChatHeaderActions)=>React.ReactElement);directRecipient?:{uid:string};overlayHeader?:boolean;desktopCompact?:boolean;headerBackgroundVariant?:'sky'|'plain'}) {
  const {colors,isDark}=useTheme();
  const autoFocusChatInput=shouldAutoFocusChatInput();
  const {height:headerBackgroundHeight,reportHeight:reportHeaderBackgroundHeight}=useChatHeaderBackground();
  const shouldOverlayHeader=!!directRecipient||overlayHeader;
  const panelHeaderPosition=shouldOverlayHeader
    ?{position:'absolute' as const,top:0,left:0,right:0,zIndex:20,elevation:20}
    :{position:'relative' as const};
  const measuredTabBarHeight=useBottomTabBarHeight();
  const tabBarHeight=isChatPanelRoute(usePathname())?0:measuredTabBarHeight;
  const insets=useSafeAreaInsets();
  const composerBottomOffset=Math.max(eventId?tabBarHeight:0,insets.bottom);
  const extraComposerPadding=useSharedValue(0);
  const { user, displayName } = useAuth();
  const userId=user?.uid;
  const directRecipientUid=directRecipient?.uid;
  const [items, setItems] = useState<ChatMessage[]>([]);
  const [initialListReady,setInitialListReady]=useState(false);
  const bodyRef=useRef('');
  const [revealedMessageId,setRevealedMessageId]=useState<string>();
  const [hoverTimestamp,setHoverTimestamp]=useState<HoverTimestamp>();
  const hoverTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  const inputRef=useRef<TextInput>(null);
  useFocusEffect(useCallback(()=>{
    if(!autoFocusChatInput||eventId)return;
    const focusTimer=setTimeout(()=>inputRef.current?.focus(),300);
    return()=>clearTimeout(focusTimer);
  },[autoFocusChatInput,directRecipientUid,eventId,projectId]));
  const panelRef=useRef<View|null>(null);
  const messageRefs=useRef<Record<string,View|null>>({});
  const [sending,setSending]=useState(false);
  const sendingRef=useRef(false);
  const [deletingConversation,setDeletingConversation]=useState(false);
  const deletingConversationRef=useRef(false);
  const [pinConfirming,setPinConfirming]=useState(false);
  const [deletePin,setDeletePin]=useState('');
  const chatId=directRecipient&&user?directChatId(user.uid,directRecipient.uid):undefined;
  const {ref:listRef,onScroll,onScrollBeginDrag,onTouchStart,onTouchMove,onTouchEnd,endScroll,showTop,scrollToTop}=useScrollMemory(directRecipient?`direct-chat:${chatId}`:`chat:${projectId}:${eventId??'project'}`,false);
  const scrollToLatest=useCallback((animated:boolean)=>{
    listRef.current?.scrollToOffset?.({offset:0,animated});
  },[listRef]);
  const hasInitialSnapshot=useRef(false);
  const itemsRef=useRef<ChatMessage[]>([]);
  const oldestCursor=useRef<ChatCursor|undefined>(undefined);
  const hasMoreOlder=useRef(false);
  const hasLoadedOlder=useRef(false);
  const loadingOlder=useRef(false);
  const chatGeneration=useRef(0);
  const scrollMetrics=useRef({offset:0,contentHeight:0,viewportHeight:0});
  const pendingPrepend=useRef<{offset:number;contentHeight:number}|undefined>(undefined);
  const initialScrollComplete=useRef(false);
  const nearLatest=useRef(true);
  const forceNextMessageToEnd=useRef(false);
  const pendingScrollToEnd=useRef(false);
  const handleBodyChange=useCallback((value:string)=>{bodyRef.current=value;},[]);
  const scheduleHoverTimestamp=useCallback((messageId:string,messageDate:Date,allowOutside:boolean)=>{
    if(hoverTimer.current)clearTimeout(hoverTimer.current);
    hoverTimer.current=setTimeout(()=>{
      setRevealedMessageId(messageId);
      setHoverTimestamp(undefined);
      const messageRef=messageRefs.current[messageId];
      const panel=panelRef.current;
      if(messageRef&&panel){
        messageRef.measureInWindow((messageX,messageY,_messageWidth,messageHeight)=>{
          panel.measureInWindow((panelX,panelY)=>{
            const left=messageX-panelX-48;
            setHoverTimestamp({left:allowOutside?left:Math.max(0,left),top:messageY-panelY+messageHeight/2-10,date:messageDate});
          });
        });
      }
      hoverTimer.current=undefined;
    },250);
  },[]);
  const clearHoverTimestamp=useCallback(()=>{
    if(hoverTimer.current)clearTimeout(hoverTimer.current);
    hoverTimer.current=undefined;
    setRevealedMessageId(undefined);
    setHoverTimestamp(undefined);
  },[]);
  const updateItems=useCallback((page:ChatPage)=>{
    const isInitialSnapshot=!hasInitialSnapshot.current;
    const previousCount=itemsRef.current.length;
    const previousLastId=itemsRef.current[previousCount-1]?.id;
    const nextItems=mergeChatMessages(itemsRef.current,page.messages);
    const nextLastId=nextItems[nextItems.length-1]?.id;
    const isNewMessage=hasInitialSnapshot.current&&(nextItems.length>previousCount||nextLastId!==previousLastId);
    hasInitialSnapshot.current=true;
    itemsRef.current=nextItems;
    setItems(nextItems);
    if(isInitialSnapshot){
      forceNextMessageToEnd.current=false;
      if(nextItems.length>0)pendingScrollToEnd.current=true;
      else {
        initialScrollComplete.current=true;
        setInitialListReady(true);
      }
    }else if(isNewMessage&&(nearLatest.current||forceNextMessageToEnd.current)){
      pendingScrollToEnd.current=true;
      forceNextMessageToEnd.current=false;
    }
    if(!hasLoadedOlder.current){
      oldestCursor.current=page.cursor;
      hasMoreOlder.current=page.hasMore;
    }
  },[]);
  const handleContentSizeChange=(_width:number,height:number)=>{
    scrollMetrics.current.contentHeight=height;
    const prepend=pendingPrepend.current;
    if(prepend&&height>prepend.contentHeight){
      pendingPrepend.current=undefined;
      const offset=prepend.offset+height-prepend.contentHeight;
      requestAnimationFrame(()=>listRef.current?.scrollToOffset?.({offset,animated:false}));
      return;
    }
    if(!pendingScrollToEnd.current)return;
    scrollToLatest(false);
    const generation=chatGeneration.current;
    requestAnimationFrame(()=>{
      if(generation!==chatGeneration.current)return;
      scrollToLatest(false);
      pendingScrollToEnd.current=false;
      initialScrollComplete.current=true;
      setInitialListReady(true);
    });
  };
  const handleLayout=(event:LayoutChangeEvent)=>{
    scrollMetrics.current.viewportHeight=event.nativeEvent.layout.height;
  };
  const loadOlder=useCallback(async()=>{
    if(!hasMoreOlder.current||loadingOlder.current||!oldestCursor.current)return;
    loadingOlder.current=true;
    const generation=chatGeneration.current;
    try{
      const page=directRecipientUid&&chatId
        ?await loadOlderDirectMessages(chatId,oldestCursor.current)
        :await loadOlderMessages(projectId,oldestCursor.current,eventId);
      if(generation!==chatGeneration.current)return;
      hasLoadedOlder.current=true;
      oldestCursor.current=page.cursor;
      hasMoreOlder.current=page.hasMore;
      if(!page.messages.length){hasMoreOlder.current=false;return;}
      const merged=mergeChatMessages(page.messages,itemsRef.current);
      if(merged.length===itemsRef.current.length)return;
      pendingPrepend.current={offset:scrollMetrics.current.offset,contentHeight:scrollMetrics.current.contentHeight};
      itemsRef.current=merged;
      setItems(merged);
    }catch(error){
      console.info('Unable to load older chat messages.',error);
    }finally{
      if(generation===chatGeneration.current)loadingOlder.current=false;
    }
  },[directRecipientUid,chatId,projectId,eventId]);
  const handleScroll=useCallback((event:NativeSyntheticEvent<NativeScrollEvent>)=>{
    onScroll(event);
    const {contentOffset,contentSize,layoutMeasurement}=event.nativeEvent;
    const offset=contentOffset.y;
    const previousOffset=scrollMetrics.current.offset;
    scrollMetrics.current={offset,contentHeight:contentSize.height,viewportHeight:layoutMeasurement.height};
    nearLatest.current=offset<=120;
    const distanceFromOlder=Math.max(0,contentSize.height-layoutMeasurement.height-offset);
    if(initialScrollComplete.current&&distanceFromOlder<=60&&offset>previousOffset+4)void loadOlder();
  },[loadOlder,onScroll]);
  const handleScrollEnd=useCallback((event:NativeSyntheticEvent<NativeScrollEvent>)=>{
    handleScroll(event);
    endScroll();
  },[endScroll,handleScroll]);
  useEffect(()=>{
    const generation=++chatGeneration.current;
    hasInitialSnapshot.current=false;
    itemsRef.current=[];
    oldestCursor.current=undefined;
    hasMoreOlder.current=false;
    hasLoadedOlder.current=false;
    loadingOlder.current=false;
    scrollMetrics.current={offset:0,contentHeight:0,viewportHeight:0};
    pendingPrepend.current=undefined;
    initialScrollComplete.current=false;
    setInitialListReady(false);
    setRevealedMessageId(undefined);
    setHoverTimestamp(undefined);
    messageRefs.current={};
    nearLatest.current=true;
    forceNextMessageToEnd.current=false;
    pendingScrollToEnd.current=false;
    setItems([]);
    const notificationThreadKey=directRecipientUid?(chatId?`direct:${chatId}`:null):eventId?`event:${projectId}:${eventId}`:`project:${projectId}`;
    const receivePage=(page:ChatPage)=>{
      if(generation!==chatGeneration.current)return;
      updateItems(page);
      if(userId&&notificationThreadKey){
        if(Platform.OS==='ios')void markChatNotificationsRead(notificationThreadKey).then(()=>clearPresentedChatNotification(notificationThreadKey)).catch(error=>console.info('Unable to clear read chat notification.',error));
        else if(Platform.OS==='android')void clearPresentedChatNotification(notificationThreadKey).catch(error=>console.info('Unable to clear read chat notification.',error));
      }
    };
    if(directRecipientUid){
      if(!chatId||!userId){initialScrollComplete.current=true;return()=>{if(chatGeneration.current===generation)chatGeneration.current++;};}
      let active=true;
      let unsubscribeAfterEnsure:()=>void=()=>{};
      const unsubscribe=subscribeDirectMessages(chatId,receivePage);
      void ensureDirectChat(chatId,userId,directRecipientUid).catch(error=>console.info('Unable to initialize direct chat.',error)).finally(()=>{
        if(!active)return;
        unsubscribeAfterEnsure=subscribeDirectMessages(chatId,receivePage);
        cleanupExpiredDirectMessages(chatId).catch(error=>console.info('Unable to clean expired direct messages.',error));
      });
      return()=>{active=false;unsubscribe();unsubscribeAfterEnsure();if(chatGeneration.current===generation)chatGeneration.current++;};
    }
    const unsubscribe=subscribeMessages(projectId,receivePage,eventId);
    return()=>{unsubscribe();if(chatGeneration.current===generation)chatGeneration.current++;};
  },[projectId,eventId,directRecipientUid,chatId,userId,updateItems]);
  useEffect(()=>{
    if(Platform.OS!=='web'||typeof navigator==='undefined'||!('serviceWorker' in navigator))return;
    const threadKey=directRecipientUid?(chatId?`direct:${chatId}`:null):eventId?null:`project:${projectId}`;
    if(!threadKey)return;
    let active=true;
    navigator.serviceWorker.ready.then(registration=>{
      if(active)registration.active?.postMessage({type:'clear-chat-notification',threadKey});
    }).catch(()=>{});
    return()=>{active=false;};
  },[chatId,directRecipientUid,eventId,projectId]);
  useEffect(()=>()=>{
    if(hoverTimer.current)clearTimeout(hoverTimer.current);
  },[]);
  async function send() {
    const body=bodyRef.current;
    if (!user || !validateMessage(body) || sendingRef.current) return;
    inputRef.current?.focus();
    forceNextMessageToEnd.current=true;
    nearLatest.current=true;
    scrollToLatest(true);
    sendingRef.current=true;
    setSending(true);
    try {
      if(directRecipient&&chatId)await sendDirectMessage(chatId,user.uid,displayName || 'Thành viên',directRecipient.uid,body);
      else await sendMessage(projectId,user.uid,displayName || 'Thành viên',body,eventId);
      bodyRef.current='';
      inputRef.current?.clear();
    } catch (error) {
      forceNextMessageToEnd.current=false;
      showAlert('Chưa gửi được tin nhắn',error instanceof Error?error.message:'Hãy thử lại.');
    } finally {
      sendingRef.current=false;
      setSending(false);
    }
  }
  function handleWebComposerKeyPress(event:NativeSyntheticEvent<{key:string}>){
    const keyEvent=event.nativeEvent as typeof event.nativeEvent&{shiftKey?:boolean;isComposing?:boolean;keyCode?:number};
    if(keyEvent.key!=='Enter'||keyEvent.shiftKey||keyEvent.isComposing||keyEvent.keyCode===229)return;
    event.preventDefault();
    void send();
  }
  async function deleteConversation(){
    if(!chatId||deletingConversationRef.current)return;
    if(deletePin!==DELETE_ALL_PIN){
      if(deletePin)showAlert('Mã PIN không đúng');
      setPinConfirming(true);
      return;
    }
    setPinConfirming(false);
    setDeletePin('');
    deletingConversationRef.current=true;
    setDeletingConversation(true);
    try{
      const deletedCount=await deleteDirectMessages(chatId);
      hasInitialSnapshot.current=false;
      itemsRef.current=[];
      setItems([]);
      oldestCursor.current=undefined;
      hasMoreOlder.current=false;
      hasLoadedOlder.current=false;
      pendingScrollToEnd.current=false;
      initialScrollComplete.current=true;
      setInitialListReady(true);
      showAlert('Đã xóa tin nhắn',`Đã xóa ${deletedCount} tin nhắn khỏi cuộc trò chuyện.`);
    }catch(error){
      const code=(error as {code?:string})?.code;
      showAlert('Chưa xóa được tin nhắn',code==='permission-denied'?'Firebase Rules hiện tại chưa cho phép xóa tin nhắn. Hãy triển khai lại firestore.rules rồi thử lại.':error instanceof Error?error.message:'Hãy thử lại.');
    }finally{
      deletingConversationRef.current=false;
      setDeletingConversation(false);
    }
  }
  function requestDeleteConversation(){
    if(!chatId||deletingConversationRef.current)return;
    setDeletePin('');
    setPinConfirming(true);
  }
  const ownMessageColor=isDark?'#1D4ED8':'#2563EB';
  const otherMessageColor=isDark?'#2A2F3A':'#E5E7EB';
  const displayItems=useMemo(()=>items.slice().reverse(),[items]);
  const chronologicalIndexById=useMemo(()=>new Map(items.map((item,index)=>[item.id,index])),[items]);
  const handleRevealMessage=useCallback((messageId:string)=>{
    setRevealedMessageId(current=>current===messageId?undefined:messageId);
  },[]);
  const handleMessageRef=useCallback((messageId:string,node:View|null)=>{
    messageRefs.current[messageId]=node;
  },[]);
  const keyExtractor=useCallback((item:ChatMessage)=>item.id,[]);
  const renderMessage=useCallback(({item}:ListRenderItemInfo<ChatMessage>)=>{
    const chronologicalIndex=chronologicalIndexById.get(item.id)??0;
    return <ChatMessageRow
      item={item}
      previousTimestamp={items[chronologicalIndex-1]?.createdAt?.toMillis()}
      directRecipient={!!directRecipient}
      desktopCompact={desktopCompact}
      userId={user?.uid}
      ownMessageColor={ownMessageColor}
      otherMessageColor={otherMessageColor}
      inkColor={colors.ink}
      mutedColor={colors.muted}
      revealed={revealedMessageId===item.id}
      onReveal={handleRevealMessage}
      onMessageRef={handleMessageRef}
      onHoverTimestamp={scheduleHoverTimestamp}
      onHoverOut={clearHoverTimestamp}
    />;
  },[chronologicalIndexById,items,directRecipient,desktopCompact,user?.uid,ownMessageColor,otherMessageColor,colors.ink,colors.muted,revealedMessageId,handleRevealMessage,handleMessageRef,scheduleHoverTimestamp,clearHoverTimestamp]);
  const handleInputFocus=(event?:unknown)=>{
    if(Platform.OS==='web'){
      const target=(event as {currentTarget?:{setAttribute?:(name:string,value:string)=>void}}|undefined)?.currentTarget;
      target?.setAttribute?.('autocomplete','off');
      target?.setAttribute?.('autocorrect','off');
      target?.setAttribute?.('spellcheck','false');
      target?.setAttribute?.('inputmode','text');
      target?.setAttribute?.('name','chat-message');
      target?.setAttribute?.('data-lpignore','true');
      target?.setAttribute?.('data-1p-ignore','true');
    }
  };
  const handleComposerInputLayout=useCallback((event:LayoutChangeEvent)=>{
    extraComposerPadding.value=Math.max(event.nativeEvent.layout.height-44,0)+composerBottomOffset;
  },[composerBottomOffset,extraComposerPadding]);
  const renderChatScrollView=useCallback((props:ScrollViewProps)=><KeyboardChatScrollView {...props} inverted offset={tabBarHeight} extraContentPadding={extraComposerPadding} automaticallyAdjustContentInsets={false} contentInsetAdjustmentBehavior="never"/>,[tabBarHeight,extraComposerPadding]);
  const nativeComposer=desktopCompact?<View style={[styles.composer,styles.composerCompact,Platform.OS==='android'&&{paddingBottom:2},{backgroundColor:colors.bg}]}>
    <Field ref={inputRef} placeholder="Nhập tin nhắn…" autoFocus={autoFocusChatInput&&!eventId} onChangeText={handleBodyChange} onLayout={handleComposerInputLayout} autoComplete="off" importantForAutofill="no" textContentType="none" autoCorrect={false} spellCheck={false} multiline returnKeyType="send" onSubmitEditing={()=>void send()} style={styles.composerInput}/>
    <ChatSendButton onPress={send} busy={sending} compact/>
  </View>:<View style={[styles.composer,styles.composerStandard,Platform.OS==='android'&&{paddingBottom:2},{backgroundColor:colors.bg}]}>
    <Field ref={inputRef} placeholder="Nhập tin nhắn…" autoFocus={autoFocusChatInput&&!eventId} onChangeText={handleBodyChange} onLayout={handleComposerInputLayout} autoComplete="off" importantForAutofill="no" textContentType="none" autoCorrect={false} spellCheck={false} multiline returnKeyType="send" onSubmitEditing={()=>void send()} style={styles.composerInput}/>
    <ChatSendButton onPress={send} busy={sending}/>
  </View>;
  const composerWithScrollTop=<View style={styles.composerStack}><ScrollToTopButton visible={showTop} onPress={scrollToTop} aboveComposer/>{nativeComposer}</View>;
  const panelHeader=shouldOverlayHeader
    ?(typeof header==='function'?header({deleteConversation:requestDeleteConversation,deleting:deletingConversation}):header)
    :(typeof header==='function'?undefined:header);
  return <View style={styles.container}>
    <View ref={panelRef} style={styles.panel}>
    {panelHeader&&<Animated.View  onLayout={event=>reportHeaderBackgroundHeight(event.nativeEvent.layout.height)} style={[{pointerEvents: "auto"}, [panelHeaderPosition,{alignSelf:'stretch',backgroundColor:headerBackgroundVariant==='sky'?'#5DA2E8':colors.bg}]]}>
      {headerBackgroundVariant==='sky'&&<View  style={[{pointerEvents: "none"}, {position:'absolute',top:0,left:0,right:0,height:headerBackgroundHeight,backgroundColor:'#5DA2E8'}]}><SkyBlueHeaderBackground dark={isDark} height={headerBackgroundHeight}/></View>}
      {panelHeader}
    </Animated.View>}
    <View style={styles.listContainer}>
    <FlatList
      ref={listRef as React.RefObject<FlatList<ChatMessage>>}
      inverted
      onScroll={handleScroll}
      onScrollBeginDrag={onScrollBeginDrag}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={onTouchEnd}
      onScrollEndDrag={handleScrollEnd}
      onMomentumScrollEnd={handleScrollEnd}
      onContentSizeChange={handleContentSizeChange}
      onLayout={handleLayout}
      style={[styles.list,{opacity:initialListReady?1:0}]}
      scrollEventThrottle={16}
      initialNumToRender={CHAT_PAGE_SIZE}
      data={displayItems}
      keyExtractor={keyExtractor}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode={Platform.OS==='ios'?'interactive':'none'}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={[styles.listContent,desktopCompact&&styles.compactListContent]}
      renderScrollComponent={Platform.OS==='android'?renderChatScrollView:undefined}
      renderItem={renderMessage}
    />
    </View>
    {Platform.OS==='web'&&hoverTimestamp&&<View  style={[{pointerEvents: "none"}, {position:'absolute',left:hoverTimestamp.left,top:hoverTimestamp.top,zIndex:10000,elevation:20,paddingHorizontal:6,paddingVertical:3,borderRadius:8,borderWidth:1,borderColor:colors.border,backgroundColor:colors.card,boxShadow:'0 2px 8px rgba(0,0,0,0.18)'}]}><Text style={{color:colors.muted,fontSize:11}}>{formatVietnamTime(hoverTimestamp.date)}</Text></View>}
    {Platform.OS==='web'?<View style={[styles.composer,desktopCompact?styles.composerCompact:styles.composerStandard,{backgroundColor:colors.bg,marginBottom:composerBottomOffset}]}>
      <Field ref={inputRef} placeholder="Nhập tin nhắn…" onChangeText={handleBodyChange} autoComplete="off" importantForAutofill="no" textContentType="none" autoCorrect={false} spellCheck={false} multiline returnKeyType="send" onFocus={handleInputFocus} onKeyPress={handleWebComposerKeyPress} onSubmitEditing={()=>void send()} style={styles.composerInput}/>
      <ChatSendButton onPress={send} busy={sending} compact/>
    </View>:Platform.OS==='android'?<KeyboardStickyView style={styles.stickyComposer} offset={{closed:-composerBottomOffset,opened:eventId?0:tabBarHeight}}>{composerWithScrollTop}</KeyboardStickyView>:Platform.OS==='ios'&&composerBottomOffset>0?<View style={{marginBottom:composerBottomOffset}}>{composerWithScrollTop}</View>:composerWithScrollTop}
    {Platform.OS==='web'&&<ScrollToTopButton visible={showTop} onPress={scrollToTop}/>}
    <Modal visible={pinConfirming} transparent animationType="fade" onRequestClose={()=>{if(!deletingConversation){setPinConfirming(false);setDeletePin('')}}}>
      <KeyboardModalContent active={pinConfirming} style={{flex:1,justifyContent:'center',padding:desktopCompact?16:24,backgroundColor:'#00000066'}}>
        <DesktopCompactProvider enabled={desktopCompact}><View style={[{backgroundColor:colors.card,borderRadius:12,padding:16},desktopCompact&&{width:'100%',maxWidth:440,alignSelf:'center',padding:14}]}>
          <Text style={{fontSize:18,fontWeight:'800',color:colors.ink}}>Nhập mã PIN để xóa tin nhắn</Text>
          <Field placeholder="Mã PIN" value={deletePin} onChangeText={setDeletePin} secureTextEntry keyboardType="number-pad" editable={!deletingConversation}/>
          <Button danger title={deletingConversation?'Đang xóa…':'Xác nhận xóa'} onPress={()=>void deleteConversation()} disabled={deletingConversation}/>
          <Button secondary title="Hủy" onPress={()=>{setPinConfirming(false);setDeletePin('')}} disabled={deletingConversation}/>
        </View></DesktopCompactProvider>
      </KeyboardModalContent>
    </Modal>
    </View>
  </View>;
}
