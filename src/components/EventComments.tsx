import {useEffect,useState,type ReactElement} from 'react';
import {KeyboardAvoidingView,Platform,ScrollView,Text,View} from 'react-native';
import {useBottomTabBarHeight} from 'expo-router/js-tabs';
import {Button,Card,Field} from '@/components/ui';
import {useTheme} from '@/context/ThemeContext';
import {useAuth} from '@/context/AuthContext';
import {subscribeEventComments,sendEventComment} from '@/services/eventComments';
import type {ChatMessage} from '@/lib/types';
import {getTabBarContentBottomPadding,useScrollMemory} from '@/lib/useScrollMemory';
import {formatVietnamDateTime} from '@/lib/vietnamTime';

export function EventComments({projectId,eventId,header}:{projectId:string;eventId:string;header:ReactElement}){
  const {colors}=useTheme();const {user,displayName}=useAuth();
  const height=useBottomTabBarHeight();
  const [items,setItems]=useState<ChatMessage[]>([]),[count,setCount]=useState(30);
  const [body,setBody]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const {onScroll,onScrollBeginDrag,onTouchStart,onTouchMove,onTouchEnd,commitScroll}=useScrollMemory(`event-comments:${projectId}:${eventId}`,true);
  useEffect(()=>subscribeEventComments(projectId,eventId,count,setItems,e=>setError(e.message)),[projectId,eventId,count]);
  async function send(){
    if(!user||busy||!body.trim())return;
    const text=body;setBusy(true);setError('');
    try{await sendEventComment(projectId,eventId,user.uid,displayName,text);setBody(current=>current===text?'':current);}
    catch(e){setError(e instanceof Error?e.message:'Không gửi được bình luận.');}
    finally{setBusy(false);}
  }
  return <KeyboardAvoidingView style={{flex:1}} enabled={Platform.OS!=='web'} behavior="padding">
    <ScrollView onScroll={onScroll} onScrollBeginDrag={onScrollBeginDrag} onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onTouchCancel={onTouchEnd} onScrollEndDrag={commitScroll} onMomentumScrollEnd={commitScroll} scrollEventThrottle={16} keyboardShouldPersistTaps="handled">
      {header}<Text style={{color:colors.ink,fontSize:18,fontWeight:'800',marginBottom:12}}>Bình luận lịch hẹn</Text>
      {items.length>=count&&<Button secondary title="Xem bình luận cũ hơn" onPress={()=>setCount(value=>value+30)}/>}
      {items.map(item=><Card key={item.id}><Text style={{color:colors.brand,fontWeight:'800'}}>{item.authorName}</Text><Text style={{color:colors.ink,marginTop:6}}>{item.body}</Text>{item.createdAt&&<Text style={{color:colors.muted,fontSize:10,marginTop:6}}>{formatVietnamDateTime(item.createdAt.toDate())}</Text>}</Card>)}
    </ScrollView>
    <View style={{paddingBottom:getTabBarContentBottomPadding(height,false)}}>
      {!!error&&<Text style={{color:colors.dangerText}}>{error}</Text>}
      <Field placeholder="Viết bình luận…" value={body} onChangeText={setBody} multiline maxLength={1000} editable={!busy} style={{maxHeight:100}}/>
      <Button title={busy?'Đang gửi…':'Gửi bình luận'} disabled={busy||!body.trim()} onPress={()=>void send()}/>
    </View>
  </KeyboardAvoidingView>;
}
