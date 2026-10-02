import React, {useEffect, useRef, useState} from 'react';
import {FlatList, Platform, Text, useWindowDimensions, View, ViewStyle} from 'react-native';
import {router} from 'expo-router';
import {useBottomTabBarHeight} from 'expo-router/js-tabs';

import {Button, Card, Field, useAppStyles} from '@/components/ui';
import {useTheme} from '@/context/ThemeContext';
import {useAuth} from '@/context/AuthContext';
import {createProject, deleteProject, subscribeProjects} from '@/services/projects';
import {profileError} from '@/services/auth';
import {Project} from '@/lib/types';
import {formatVietnamDate} from '@/lib/vietnamTime';
import {purgeExpiredTrash} from '@/lib/trash';
import {getTabBarContentBottomPadding, ScrollToTopButton, useScrollMemory} from '@/lib/useScrollMemory';
import {ConfirmDialog} from '@/components/ConfirmDialog';
import {showAlert} from '@/lib/alerts';

export default function Projects() {
  const s=useAppStyles();
  const {width}=useWindowDimensions();
  const tabBarHeight=useBottomTabBarHeight();
  const isDesktopWeb=Platform.OS==='web'&&width>=1024;
  const fullWidthPageWebStyle:ViewStyle|undefined=isDesktopWeb?{width:'100%',maxWidth:'100%',alignSelf:'stretch'}:undefined;
  const centeredContentWebStyle:ViewStyle|undefined=isDesktopWeb?{width:'100%',maxWidth:1440,alignSelf:'center'}:undefined;
  const {colors}=useTheme();
  const {user, displayName, saveName} = useAuth();

  const [items, setItems] = useState<Project[]>([]);
  const [projectName, setProjectName] = useState('');
  const [newDisplayName, setNewDisplayName] = useState(displayName);
  const [savingName, setSavingName] = useState(false);
  const [creating, setCreating] = useState(false);
  const [deletingProjectId, setDeletingProjectId] = useState<string>();
  const [projectToDelete,setProjectToDelete]=useState<Project>();
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [retry, setRetry] = useState(0);
  const renaming = useRef(false);
  const adding = useRef(false);
  const deleting = useRef(false);
  const {ref:listRef,onScroll,onScrollBeginDrag,onTouchStart,onTouchMove,onTouchEnd,commitScroll,onContentSizeChange,onLayout,showTop,scrollToTop}=useScrollMemory('projects-home',loaded);

  useEffect(() => {
    if (!user) return;
    setLoadError(''); setLoaded(false);
    return subscribeProjects(value => {setItems(value); setLoaded(true);}, error => {setLoadError(error.message); setLoaded(true);});
  }, [retry, user]);

  useEffect(() => {
    setNewDisplayName(displayName);
  }, [displayName]);
  useEffect(() => { if (user) void purgeExpiredTrash(user.uid).catch(error => console.info('Chưa dọn được rác lưu trữ.', error)); }, [user]);

  async function addProject() {
    if (!user || !projectName.trim() || adding.current) return;
    adding.current = true; setCreating(true);
    try {
      await createProject(user.uid, displayName, projectName);
      setProjectName('');
    } catch (error) {
      showAlert(
        'Không thể tạo dự án',
        error instanceof Error ? error.message : 'Có lỗi xảy ra.'
      );
    } finally {
      adding.current = false; setCreating(false);
    }
  }

  async function rename() {
    if (!newDisplayName.trim() || renaming.current) return;
    renaming.current = true;
    setSavingName(true);

    try {
      await saveName(newDisplayName);
      showAlert('Đã lưu', 'Tên của bạn đã được cập nhật.');
    } catch (error) {
      showAlert('Không thể đổi tên', profileError(error));
    } finally {
      renaming.current = false;
      setSavingName(false);
    }
  }

  async function removeProject(project: Project) {
    if (!user || project.ownerId !== user.uid || deleting.current) return;
    deleting.current=true;
    setDeletingProjectId(project.id);
    try {
      await deleteProject(project.id);
      setProjectToDelete(undefined);
    } catch (error) {
      showAlert('Chưa xóa được dự án', error instanceof Error ? error.message : 'Hãy thử lại sau.');
    } finally {
      deleting.current=false;
      setDeletingProjectId(undefined);
    }
  }

  function confirmRemoveProject(project: Project) {
    setProjectToDelete(project);
  }

  return (
    <View style={[s.page,fullWidthPageWebStyle]}>
      <FlatList
        ref={listRef as React.RefObject<FlatList<Project>>}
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
        contentContainerStyle={[centeredContentWebStyle,{paddingBottom:getTabBarContentBottomPadding(tabBarHeight,isDesktopWeb)}]}
        keyExtractor={item => item.id}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={<View>
      <Button title="Rác lưu trữ" secondary onPress={()=>router.navigate('/(app)/trash')}/>

      <Card style={centeredContentWebStyle}>
        <Text style={{fontWeight: '700',color:colors.ink}}>
          Tên của bạn
        </Text>

        <Field
          placeholder="Tên của bạn"
          value={newDisplayName}
          onChangeText={setNewDisplayName}
          maxLength={50}
          editable={!savingName}
        />

        <Button
          title={savingName ? 'Đang lưu…' : 'Đổi tên'}
          secondary
          disabled={
            savingName ||
            !newDisplayName.trim() ||
            newDisplayName.trim() === displayName
          }
          onPress={rename}
        />
      </Card>

      <Text style={{fontSize:21,fontWeight:'800',color:colors.ink,marginBottom:8}}>Tất cả dự án</Text>

      <Field
        placeholder="Tên dự án mới"
        value={projectName}
        onChangeText={setProjectName}
        maxLength={100}
        editable={!creating}
      />

      <Button
        title={creating ? 'Đang tạo…' : 'Tạo dự án'}
        disabled={creating || !projectName.trim()}
        onPress={addProject}
      />

        {!!loadError && <Card style={centeredContentWebStyle}><Text style={{color:colors.ink}}>Chưa tải được dự án: {loadError}</Text><Button title="Thử lại" secondary onPress={() => setRetry(v => v + 1)}/></Card>}
        </View>}
        ListEmptyComponent={
          <Text style={s.subtitle}>
            {loadError ? '' : loaded ? 'Chưa có dự án. Hãy tạo dự án đầu tiên.' : 'Đang tải dự án…'}
          </Text>
        }
        renderItem={({item}) => (
          <Card style={centeredContentWebStyle}>
            <Text
              style={{
                fontSize: 19,
                fontWeight: '700',
                color:colors.ink,
              }}
            >
              {item.name}
            </Text>
            <Text style={[s.subtitle,{marginTop:4}]}>Tạo bởi {item.ownerName || 'Người dùng'} · {item.createdAt ? formatVietnamDate(item.createdAt.toDate()) : 'Đang lưu ngày tạo'}</Text>

            <Button
              title="Mở dự án"
              secondary
              onPress={() =>
                router.navigate(
                  `/(app)/projects/${item.id}`
                )
              }
            />
            {item.ownerId === user?.uid && <Button
              title={deletingProjectId === item.id ? 'Đang xóa dự án…' : 'Xóa dự án'}
              danger
              disabled={!!deletingProjectId}
              onPress={() => confirmRemoveProject(item)}
            />}
          </Card>
        )}
      />
      <ConfirmDialog visible={!!projectToDelete} title="Xóa dự án?" message={`Dự án “${projectToDelete?.name ?? ''}” sẽ không còn hiển thị cho mọi người.`} actions={[{title:deletingProjectId===projectToDelete?.id?'Đang xóa dự án…':'Xóa dự án',danger:true,disabled:!!deletingProjectId,onPress:()=>{if(projectToDelete)void removeProject(projectToDelete);}}]} onCancel={()=>setProjectToDelete(undefined)} cancelDisabled={!!deletingProjectId}/>
      <ScrollToTopButton visible={showTop} onPress={scrollToTop}/>
    </View>
  );
}
