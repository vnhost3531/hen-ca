import React,{useEffect,useRef,useState} from 'react';
import {Alert,Platform,ScrollView,Text,useWindowDimensions,View} from 'react-native';
import {router} from 'expo-router';
import {useBottomTabBarHeight} from 'expo-router/js-tabs';
import {Button,Card,Field,useAppStyles} from '@/components/ui';
import {ConfirmDialog} from '@/components/ConfirmDialog';
import {TelegramReminderSettings} from '@/components/TelegramReminderSettings';
import {useAuth} from '@/context/AuthContext';
import {useTheme} from '@/context/ThemeContext';
import {profileError} from '@/services/auth';
import {getTabBarContentBottomPadding,ScrollToTopButton,useScrollMemory} from '@/lib/useScrollMemory';
import {AppBlurTargetScreen} from '@/components/AppBlurTargetScreen';

function SettingsScreen(){
  const s=useAppStyles();
  const {width}=useWindowDimensions();
  const tabBarHeight=useBottomTabBarHeight();
  const desktopWeb=Platform.OS==='web'&&width>=1024;
  const {colors}=useTheme();
  const {displayName,saveName,signOut}=useAuth();
  const [newName,setNewName]=useState(displayName);
  const [savingName,setSavingName]=useState(false);
  const [confirming,setConfirming]=useState(false);
  const [signingOut,setSigningOut]=useState(false);
  const savingNameRef=useRef(false);
  const {ref:scrollRef,onScroll,onScrollBeginDrag,onTouchStart,onTouchMove,onTouchEnd,commitScroll,onContentSizeChange,onLayout,showTop,scrollToTop}=useScrollMemory('settings');
  const settingsCardStyle={padding:16,borderRadius:16,marginBottom:12};
  const sectionTitleStyle={fontSize:16,fontWeight:'800' as const,color:colors.ink};
  const descriptionStyle={marginTop:4,fontSize:14,lineHeight:20,color:colors.muted};
  const nameFieldStyle={fontSize:16,paddingVertical:12,paddingHorizontal:14,marginBottom:10,borderRadius:10,minHeight:48};
  const actionButtonStyle={minHeight:44,justifyContent:'center' as const,paddingHorizontal:14};
  const actionLabelStyle={fontSize:14};

  useEffect(()=>setNewName(displayName),[displayName]);

  const rename=async()=>{
    const name=newName.trim();
    if(!name||name===displayName||savingNameRef.current)return;
    savingNameRef.current=true;
    setSavingName(true);
    try{await saveName(name);Alert.alert('Đã lưu','Tên của bạn đã được cập nhật.');}
    catch(error){Alert.alert('Không thể đổi tên',profileError(error));}
    finally{savingNameRef.current=false;setSavingName(false);}
  };

  const signOutConfirmed=async()=>{
    if(signingOut)return;
    setSigningOut(true);
    try{await signOut();setConfirming(false);}
    catch(error){Alert.alert('Chưa đăng xuất được',profileError(error));}
    finally{setSigningOut(false);}
  };

  return <View style={[s.page,desktopWeb&&{width:'100%',maxWidth:'100%',alignSelf:'stretch'}]}>
    <ScrollView
      ref={scrollRef as React.RefObject<ScrollView>}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{flexGrow:1,paddingBottom:getTabBarContentBottomPadding(tabBarHeight,desktopWeb)}}
      keyboardShouldPersistTaps="handled"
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
    >
      <View style={desktopWeb?{width:'100%',maxWidth:'100%',alignSelf:'stretch'}:undefined}>
        <Card style={settingsCardStyle}>
          <Text style={sectionTitleStyle}>Tên của bạn</Text>
          <Field accessibilityLabel="Tên của bạn" placeholder="Tên của bạn" value={newName} onChangeText={setNewName} maxLength={50} editable={!savingName} style={nameFieldStyle}/>
          <Button title={savingName?'Đang lưu…':'Đổi tên'} secondary disabled={savingName||!newName.trim()||newName.trim()===displayName} onPress={()=>void rename()} style={actionButtonStyle} labelStyle={actionLabelStyle}/>
        </Card>
        <Card style={settingsCardStyle}>
          <Text style={sectionTitleStyle}>Trợ lý AI</Text>
          <Text style={descriptionStyle}>Chat tiếng Việt để tạo/sửa/hủy lịch, xem lương, gửi thông báo.</Text>
          <Button title="Mở trợ lý AI" secondary onPress={()=>router.push('/(app)/assistant')} style={actionButtonStyle} labelStyle={actionLabelStyle}/>
        </Card>
        <Card style={settingsCardStyle}>
          <Text style={sectionTitleStyle}>Lưu trữ</Text>
          <Text style={descriptionStyle}>Xem và khôi phục lịch đã xóa.</Text>
          <Button title="Rác lưu trữ" secondary onPress={()=>router.push('/(app)/trash')} style={actionButtonStyle} labelStyle={actionLabelStyle}/>
        </Card>
        {Platform.OS==='web'&&<TelegramReminderSettings/>}
        <Card style={settingsCardStyle}>
          <Text style={sectionTitleStyle}>Tài khoản</Text>
          <Text style={descriptionStyle}>Đăng xuất khỏi ứng dụng trên thiết bị này.</Text>
          <Button title="Đăng xuất" danger disabled={signingOut} onPress={()=>setConfirming(true)} style={actionButtonStyle} labelStyle={actionLabelStyle}/>
        </Card>
      </View>
    </ScrollView>
    <ScrollToTopButton visible={showTop} onPress={scrollToTop}/>
    <ConfirmDialog visible={confirming} title="Đăng xuất" message="Bạn có chắc muốn đăng xuất?" actions={[{title:signingOut?'Đang đăng xuất…':'Đăng xuất',danger:true,disabled:signingOut,onPress:signOutConfirmed}]} onCancel={()=>!signingOut&&setConfirming(false)} cancelDisabled={signingOut}/>
  </View>;
}

export default function Settings(){return <AppBlurTargetScreen route="settings"><SettingsScreen/></AppBlurTargetScreen>;}
