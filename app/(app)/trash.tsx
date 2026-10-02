import React,{useEffect,useRef,useState} from 'react';
import {FlatList,Platform,Text,useWindowDimensions,View} from 'react-native';
import {SafeAreaModal as Modal} from '@/components/SafeAreaModal';
import {useBottomTabBarHeight} from 'expo-router/js-tabs';
import {Button,Card,Field,useAppStyles} from '@/components/ui';
import {KeyboardModalContent} from '@/components/KeyboardModalContent';
import {useTheme} from '@/context/ThemeContext';
import {useAuth} from '@/context/AuthContext';
import {permanentlyDeleteAllTrash,permanentlyDeleteTrash,purgeExpiredTrash,restoreTrashedEvent,subscribeTrash,TrashedEvent} from '@/lib/trash';
import {formatVietnamDateTime} from '@/lib/vietnamTime';
import {getTabBarContentBottomPadding,ScrollToTopButton,useScrollMemory} from '@/lib/useScrollMemory';
import {ConfirmDialog} from '@/components/ConfirmDialog';
import {AppBlurTargetScreen} from '@/components/AppBlurTargetScreen';
import {showAlert} from '@/lib/alerts';

const DELETE_ALL_PIN='030601';

function TrashScreen() {
  const s=useAppStyles();
  const {width}=useWindowDimensions();
  const tabBarHeight=useBottomTabBarHeight();
  const isDesktopWeb=Platform.OS==='web'&&width>=1024;
  const {colors}=useTheme();
  const {user}=useAuth();
  const [items,setItems]=useState<TrashedEvent[]>([]);
  const [busy,setBusy]=useState<string>();
  const [confirming,setConfirming]=useState<TrashedEvent>();
  const [pinConfirming,setPinConfirming]=useState(false);
  const [deletePin,setDeletePin]=useState('');
  const [deletingAll,setDeletingAll]=useState(false);
  const deletingAllRef=useRef(false);
  const pending=useRef(new Set<string>());
  const {ref:listRef,onScroll,onScrollBeginDrag,onTouchStart,onTouchMove,onTouchEnd,commitScroll,onContentSizeChange,onLayout,showTop,scrollToTop}=useScrollMemory('trash',items.length>0);

  useEffect(()=>{
    if(!user)return;
    void purgeExpiredTrash(user.uid).catch(error=>console.info('Chưa dọn được rác lưu trữ.',error));
    return subscribeTrash(user.uid,value=>setItems(value.filter(item=>!item.expiresAt||item.expiresAt.toMillis()>Date.now())));
  },[user]);

  async function restore(item:TrashedEvent) {
    if(!user||deletingAllRef.current||pending.current.has(item.id))return;
    pending.current.add(item.id);setBusy(item.id);
    try{await restoreTrashedEvent(user.uid,item);showAlert('Đã hoàn tác','Lịch hẹn đã được đưa về dự án.');}
    catch(error){showAlert('Chưa hoàn tác được',error instanceof Error?error.message:'Hãy thử lại.');}
    finally{pending.current.delete(item.id);setBusy(undefined);}
  }

  async function remove(item:TrashedEvent) {
    if(!user||deletingAllRef.current||pending.current.has(item.id))return;
    pending.current.add(item.id);setBusy(item.id);
    try{await permanentlyDeleteTrash(user.uid,item.id);setConfirming(undefined);}
    catch(error){showAlert('Chưa xóa được',error instanceof Error?error.message:'Hãy thử lại.');}
    finally{pending.current.delete(item.id);setBusy(undefined);}
  }

  async function removeAll() {
    if(!user||deletingAllRef.current||pending.current.size>0)return;
    if(deletePin!==DELETE_ALL_PIN){showAlert('Mã PIN không đúng');setDeletePin('');return;}
    deletingAllRef.current=true;setDeletingAll(true);
    try{
      const count=await permanentlyDeleteAllTrash(user.uid);
      setPinConfirming(false);setDeletePin('');
      showAlert('Đã xóa rác lưu trữ',count?`Đã xóa ${count} mục.`:'Thùng rác đã trống.');
    }catch(error){showAlert('Chưa xóa được rác lưu trữ',error instanceof Error?error.message:'Hãy thử lại.');}
    finally{deletingAllRef.current=false;setDeletingAll(false);}
  }

  return <View style={s.page}>
    <Text style={s.title}>Rác lưu trữ</Text>
    <Button title="Xóa tất cả rác lưu trữ" danger disabled={!items.length||!!busy||deletingAll} onPress={()=>{setDeletePin('');setPinConfirming(true);}}/>
    <FlatList
      ref={listRef as React.RefObject<FlatList<TrashedEvent>>}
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
      data={items}
      contentContainerStyle={{paddingBottom:getTabBarContentBottomPadding(tabBarHeight,isDesktopWeb)}}
      keyExtractor={item=>item.id}
      ListEmptyComponent={<Text style={s.subtitle}>Thùng rác đang trống.</Text>}
      renderItem={({item})=>{
        const busyItem=busy===item.id||deletingAll;
        const completed=item.event.status==='completed';
        return <Card>
          <Text style={{fontSize:18,fontWeight:'800',color:colors.ink}}>{item.title}</Text>
          {completed&&<Text style={{fontWeight:'800',color:colors.successText,marginTop:4}}>Lịch đã thu xong</Text>}
          {!!item.deletionNote&&<Text style={{color:colors.ink,marginTop:4}}>Chú thích xóa: {item.deletionNote}</Text>}
          <Text style={{color:colors.muted,marginTop:4}}>Đã xóa: {item.deletedAt?formatVietnamDateTime(item.deletedAt.toDate()):'Đang lưu'}</Text>
          <Text style={{color:colors.muted}}>{item.expiresAt?`Tự xóa: ${formatVietnamDateTime(item.expiresAt.toDate())}`:'Lưu vĩnh viễn'}</Text>
          <Button title={busyItem?'Đang xử lý…':'Hoàn tác lịch'} success disabled={busyItem} onPress={()=>void restore(item)}/>
          <Button title="Xóa hoàn toàn" danger disabled={busyItem} onPress={()=>setConfirming(item)}/>
        </Card>;
      }}
    />
    <ConfirmDialog visible={!!confirming} title="Xóa hoàn toàn?" message="Lịch này sẽ không thể khôi phục." actions={[{title:busy===confirming?.id?'Đang xóa…':'Xóa hoàn toàn',danger:true,disabled:busy===confirming?.id,onPress:()=>{if(confirming)void remove(confirming);}}]} onCancel={()=>setConfirming(undefined)} cancelDisabled={busy===confirming?.id}/>
    <Modal visible={pinConfirming} transparent animationType="fade" onRequestClose={()=>{if(!deletingAll){setPinConfirming(false);setDeletePin('');}}}>
      <KeyboardModalContent active={pinConfirming} style={{flex:1,justifyContent:'center',padding:isDesktopWeb?16:24,backgroundColor:'#00000066'}}>
        <Card style={isDesktopWeb?{width:'100%',maxWidth:440,alignSelf:'center'}:undefined}>
          <Text style={{fontSize:18,fontWeight:'800',color:colors.ink}}>Xóa toàn bộ rác lưu trữ?</Text>
          <Text style={{marginTop:5,color:colors.muted}}>Thao tác này không thể hoàn tác. Nhập mã PIN để xác nhận.</Text>
          <Field placeholder="Mã PIN" value={deletePin} onChangeText={setDeletePin} secureTextEntry keyboardType="number-pad" editable={!deletingAll}/>
          <Button title={deletingAll?'Đang xóa…':'Xóa tất cả'} danger disabled={deletingAll||!deletePin.trim()} onPress={()=>void removeAll()}/>
          <Button title="Hủy" secondary disabled={deletingAll} onPress={()=>{setPinConfirming(false);setDeletePin('');}}/>
        </Card>
      </KeyboardModalContent>
    </Modal>
    <ScrollToTopButton visible={showTop} onPress={scrollToTop}/>
  </View>;
}

export default function Trash(){return <AppBlurTargetScreen route="trash"><TrashScreen/></AppBlurTargetScreen>;}
