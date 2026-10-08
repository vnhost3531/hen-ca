import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {Animated, PanResponder, Platform, Pressable, Text, View, useWindowDimensions} from 'react-native';
import {Ionicons, MaterialCommunityIcons} from '@expo/vector-icons';
import {usePathname} from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useTheme} from '@/context/ThemeContext';
import type {AiMode} from '@/services/ai';
import {AssistantScreen} from '@/components/AssistantScreen';
import {DesktopCompactProvider} from '@/components/ui';
import {APP_HEADER_HEIGHT} from '@/components/AppHeaderBar';
import {useWakeWord} from '@/lib/useWakeWord';

const STORAGE_KEY = 'ai-fab-position-v1';
const SIZE = 52;
const EDGE = 12;
const TAB_BAR_ALLOWANCE = 150;
const TAP_SLOP = 4;

function routeMode(pathname: string): AiMode | null {
  if (pathname === '/payroll') return 'payroll';
  if (pathname === '/schedule') return 'schedule';
  if (/^\/projects\/[^/]+$/.test(pathname)) return 'schedule';
  return pathname === '/assistant' ? null : 'schedule';
}

// The default project for the current page: the common schedule unless the
// user is inside a specific project.
function routeProjectId(pathname: string): string {
  const match = /^\/projects\/([^/]+)(?:\/|$)/.exec(pathname);
  return match ? decodeURIComponent(match[1]) : '_common';
}

// Draggable shortcut and optional voice wake-up across app pages.
export function AiFloatingButton() {
  const pathname = usePathname();
  const {colors} = useTheme();
  const insets = useSafeAreaInsets();
  const {width, height} = useWindowDimensions();
  const mode = routeMode(pathname);
  const projectId = routeProjectId(pathname);
  const [pan] = useState(() => new Animated.ValueXY());
  const [expanded, setExpanded] = useState(false);
  const [liveStartRequest, setLiveStartRequest] = useState(0);
  const wake = useWakeWord(useCallback(() => {
    setExpanded(true);
    setLiveStartRequest(current => current + 1);
  }, []), expanded || !mode);

  useEffect(() => { setExpanded(false); }, [pathname]);

  const clamp = useCallback((x: number, y: number) => {
    const minX = EDGE;
    const maxX = Math.max(EDGE, width - SIZE - EDGE);
    const minY = insets.top + EDGE;
    const maxY = Math.max(insets.top + EDGE, height - TAB_BAR_ALLOWANCE - SIZE);
    return {x: Math.min(maxX, Math.max(minX, x)), y: Math.min(maxY, Math.max(minY, y))};
  }, [height, insets.top, width]);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY).then(raw => {
      let next = {x: width - SIZE - EDGE, y: height - TAB_BAR_ALLOWANCE - SIZE};
      if (raw) {
        try {
          const parsed = JSON.parse(raw) as {x?: number; y?: number};
          if (typeof parsed.x === 'number' && typeof parsed.y === 'number') next = {x: parsed.x, y: parsed.y};
        } catch {
          // ignore malformed cache
        }
      }
      pan.setValue(clamp(next.x, next.y));
    }).catch(() => {});
  }, [clamp, height, pan, width]);

  const open = useCallback(() => {
    if (!mode) return;
    setExpanded(current => !current);
  }, [mode]);

  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => Platform.OS !== 'web',
    onMoveShouldSetPanResponder: (_event, gesture) => Math.abs(gesture.dx) + Math.abs(gesture.dy) > TAP_SLOP,
    onPanResponderGrant: () => {
      // Freeze the current resting position as the offset, then track deltas.
      pan.stopAnimation(value => {
        pan.setOffset({x: value.x, y: value.y});
        pan.setValue({x: 0, y: 0});
      });
    },
    onPanResponderMove: Animated.event([null, {dx: pan.x, dy: pan.y}], {useNativeDriver: false}),
    onPanResponderRelease: (_event, gesture) => {
      pan.flattenOffset();
      const isTap = Math.abs(gesture.dx) + Math.abs(gesture.dy) <= TAP_SLOP;
      pan.stopAnimation(value => {
        if (isTap) { open(); return; }
        const final = clamp(value.x, value.y);
        pan.setValue(final);
        AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(final)).catch(() => {});
      });
    },
    onPanResponderTerminate: () => {
      pan.flattenOffset();
      pan.stopAnimation(value => pan.setValue(clamp(value.x, value.y)));
    },
  }), [clamp, open, pan]);

  if (!mode) return null;

  return <>
    <View pointerEvents={expanded ? 'box-none' : 'none'} style={{display: expanded ? 'flex' : 'none', position: 'absolute', left: 0, right: 0, top: APP_HEADER_HEIGHT + insets.top, bottom: 0, zIndex: 39, elevation: 39, backgroundColor: colors.bg}}>
      <View style={{flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12}}>
        <Text style={{fontSize: 16, fontWeight: '800', color: colors.ink}}>{mode === 'payroll' ? 'Trợ lý AI bảng lương' : 'Trợ lý AI lịch hẹn'}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Đóng trợ lý AI" onPress={() => setExpanded(false)} style={{padding: 8}}><Ionicons name="chevron-down" size={24} color={colors.ink}/></Pressable>
      </View>
      <DesktopCompactProvider enabled><AssistantScreen key={`${mode}:${projectId}`} initialMode={mode} projectId={projectId} embedded active={expanded} liveStartRequest={liveStartRequest}/></DesktopCompactProvider>
    </View>
    <Animated.View {...responder.panHandlers} style={{position: 'absolute', left: 0, top: 0, zIndex: 40, elevation: 40, transform: pan.getTranslateTransform()}}>
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${expanded ? 'Đóng' : 'Mở'} trợ lý AI - ${mode === 'payroll' ? 'bảng lương' : 'lịch hẹn'}`}
      accessibilityState={{expanded}}
      onPress={Platform.OS === 'web' ? open : undefined}
      style={{width: SIZE, height: SIZE, borderRadius: SIZE / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0084FF', ...(Platform.OS === 'web' ? {boxShadow: '0 4px 14px rgba(0,0,0,0.28)'} : {elevation: 8, shadowColor: '#000', shadowOpacity: 0.28, shadowRadius: 8, shadowOffset: {width: 0, height: 4}})}}
    >
      <MaterialCommunityIcons name="robot-outline" size={26} color="#FFFFFF"/>
      <Text style={{fontSize: 10, fontWeight: '800', lineHeight: 12, color: '#FFFFFF'}}>AI</Text>
    </Pressable>
    {Platform.OS === 'web' && <Pressable accessibilityRole="button" accessibilityLabel={wake.enabled && !wake.needsActivation ? 'Tắt nghe xin chào' : 'Bật nghe xin chào'} accessibilityState={{selected: wake.enabled}} onPress={wake.toggle} style={{marginTop: 5, paddingHorizontal: 5, paddingVertical: 5, borderRadius: 8, backgroundColor: wake.enabled ? '#0084FF' : colors.secondary, alignItems: 'center'}}><Text style={{fontSize: 10, color: wake.enabled ? '#FFFFFF' : colors.ink}}>{wake.needsActivation ? 'Bật nghe xin chào' : wake.listening ? '● Xin chào' : wake.enabled ? 'Xin chào: bật' : 'Xin chào: tắt'}</Text></Pressable>}
    {!!wake.error && <Text style={{width: 170, alignSelf: 'flex-end', color: colors.dangerText, backgroundColor: colors.bg, padding: 6, fontSize: 11}}>{wake.error}</Text>}
  </Animated.View></>;
}
