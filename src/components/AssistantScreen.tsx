import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {ActivityIndicator, Platform, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions, type NativeSyntheticEvent} from 'react-native';
import {useIsFocused} from 'expo-router';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {Button, Card, Field, useAppStyles} from '@/components/ui';
import {useAppHeaderToolbar} from '@/components/AppHeaderBar';
import {useTheme} from '@/context/ThemeContext';
import {useAuth} from '@/context/AuthContext';
import {askAssistant, runLiveTool, type AiChatMessage, type AiMode, type AiProposal} from '@/services/ai';
import {executeAiProposal, isProjectOwner, logAiAction, proposalParamsFromFields} from '@/lib/aiActions';
import {Ionicons} from '@expo/vector-icons';
import {useVoiceInput} from '@/lib/useVoiceInput';
import {useLiveVoiceInput} from '@/lib/useLiveVoiceInput';

type ProposalState = 'pending' | 'running' | 'done' | 'cancelled' | 'superseded' | 'error';

type TextEntry = {id: string; role: 'user' | 'assistant'; text: string};
type ProposalEntry = {id: string; role: 'assistant'; proposal: AiProposal; state: ProposalState; note?: string; values: Record<string, string>};
type Entry = TextEntry | ProposalEntry;

const MODES: {key: AiMode; label: string; hint: string}[] = [
  {key: 'schedule', label: 'Lịch hẹn', hint: 'Ví dụ: “Tạo lịch cho chị Lan 0901234567, 15h mai, tốp ca 3 người”.'},
  {key: 'payroll', label: 'Bảng lương', hint: 'Ví dụ: “Tháng này Duy Anh hoa hồng 30%, lương CB 3000, 2 lỗi”.'},
];

let seq = 0;
const nextId = () => `${Date.now().toString(36)}-${seq++}`;

// Compact editors inside the chat so each info box stays around 2-3 lines.
const fieldEditorStyle = {paddingVertical: 8, paddingHorizontal: 10, fontSize: 14, minHeight: 40, marginBottom: 0, borderRadius: 9};
const descriptionEditorStyle = {...fieldEditorStyle, minHeight: 58, textAlignVertical: 'top' as const};
const isScheduleForm = (proposal: AiProposal) => proposal.kind === 'create_event' || proposal.kind === 'edit_event';

export function AssistantScreen({initialMode, projectId, embedded = false, active = true, liveStartRequest = 0}: {initialMode: AiMode; projectId: string; embedded?: boolean; active?: boolean; liveStartRequest?: number}) {
  const s = useAppStyles();
  const {colors} = useTheme();
  const {user} = useAuth();
  const insets = useSafeAreaInsets();
  const {width} = useWindowDimensions();
  const desktopWeb = Platform.OS === 'web' && width >= 1024;
  const scrollRef = useRef<ScrollView>(null);
  const inputRef = useRef<TextInput>(null);
  const sendingRef = useRef(false);
  const [tab, setTab] = useState<AiMode>(initialMode);
  const [entries, setEntries] = useState<Record<AiMode, Entry[]>>({schedule: [], payroll: []});
  const [input, setInput] = useState<Record<AiMode, string>>({schedule: '', payroll: ''});
  const [busy, setBusy] = useState<AiMode | null>(null);
  const [owners, setOwners] = useState<Record<string, boolean>>({});
  const receiveTranscript = useCallback((text: string) => {
    setInput(current => ({...current, [tab]: [current[tab].trim(), text].filter(Boolean).join(' ').slice(0, 1000)}));
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [tab]);
  const [voiceMode, setVoiceMode] = useState<'transcribe' | 'live'>('live');
  const liveToolRef = useRef<(name: string, args: Record<string, unknown>, spokenText: string) => Promise<unknown>>(async () => ({error: 'Trợ lý chưa sẵn sàng.'}));
  const processLiveTool = useCallback((name: string, args: Record<string, unknown>, spokenText: string) => liveToolRef.current(name, args, spokenText), []);
  const liveState = JSON.stringify({mode: tab, projectId, entries: entries[tab].slice(-8).map(entry => 'proposal' in entry ? {id: entry.id, kind: entry.proposal.kind, projectId: entry.proposal.projectId, eventId: entry.proposal.eventId, state: entry.state, note: entry.note, fields: (entry.proposal.fields ?? []).map(field => ({key: field.key, label: field.label, value: entry.values[field.key] ?? field.value}))} : {role: entry.role, text: entry.text})});
  const recordedVoice = useVoiceInput(receiveTranscript, active && voiceMode === 'transcribe');
  const liveVoice = useLiveVoiceInput(processLiveTool, active && voiceMode === 'live', tab, projectId, liveState);
  const voice = voiceMode === 'live' ? liveVoice : recordedVoice;
  const liveToggleRef = useRef(liveVoice.toggle);
  liveToggleRef.current = liveVoice.toggle;
  const handledLiveStart = useRef(liveStartRequest);
  useEffect(() => {
    if (!active || !liveStartRequest || handledLiveStart.current === liveStartRequest) return;
    setVoiceMode('live');
    const timer = setTimeout(() => {
      handledLiveStart.current = liveStartRequest;
      void liveToggleRef.current();
    }, 350);
    return () => clearTimeout(timer);
  }, [active, liveStartRequest]);
  const micDisabled = voice.processing || voice.starting || (busy !== null && !voice.recording);
  const isFocused = useIsFocused();
  const {setToolbar} = useAppHeaderToolbar();
  const headerToolbar = useMemo(() => <Text numberOfLines={1} style={{fontSize:16,fontWeight:'800',color:colors.ink}}>Trợ lý AI</Text>, [colors.ink]);
  useEffect(() => { if (isFocused && !embedded) setToolbar('assistant', headerToolbar); }, [embedded, headerToolbar, isFocused, setToolbar]);
  useEffect(() => { if (!isFocused || embedded) return; return () => setToolbar('assistant', null); }, [embedded, isFocused, setToolbar]);

  const scrollToEnd = useCallback(() => {
    requestAnimationFrame(() => scrollRef.current?.scrollToEnd({animated: true}));
  }, []);

  const patchEntries = useCallback((mode: AiMode, update: (list: Entry[]) => Entry[]) => {
    setEntries(current => ({...current, [mode]: update(current[mode])}));
  }, []);

  const resolveOwners = useCallback(async (proposals: AiProposal[]) => {
    const uid = user?.uid;
    if (!uid) return;
    const ids = [...new Set(proposals.map(item => item.projectId))];
    const result = await Promise.all(ids.map(async projectId => [projectId, await isProjectOwner(uid, projectId).catch(() => false)] as const));
    setOwners(current => ({...current, ...Object.fromEntries(result)}));
  }, [user?.uid]);

  const send = useCallback(async (spokenText?: string): Promise<string> => {
    const mode = tab;
    const text = (spokenText ?? input[mode]).trim().slice(0, 1000);
    if (!text || busy || sendingRef.current || (!spokenText && (voice.recording || voice.processing || voice.starting))) return 'Trợ lý đang xử lý yêu cầu trước. Vui lòng thử lại.';
    sendingRef.current = true;
    const history: AiChatMessage[] = [
      ...entries[mode].flatMap<AiChatMessage>(entry => {
        if (entry.role === 'user') return [{role: 'user', content: entry.text}];
        if ('text' in entry) return [{role: 'assistant', content: entry.text}];
        if (entry.state === 'pending') return [{role: 'assistant', content: `Bản nháp đang chờ xác nhận, chưa thực hiện: ${JSON.stringify({kind: entry.proposal.kind, projectId: entry.proposal.projectId, eventId: entry.proposal.eventId, params: proposalParamsFromFields(entry.proposal, entry.values)})}`}];
        if (entry.state === 'cancelled') return [{role: 'assistant', content: `Người dùng đã hủy đề xuất: ${entry.proposal.summary}`}];
        if (entry.state === 'done') return [{role: 'assistant', content: `Đã thực hiện: ${entry.proposal.summary}${entry.note ? ` (${entry.note})` : ''}`}];
        if (entry.state === 'error') return [{role: 'assistant', content: `Thao tác thất bại: ${entry.proposal.summary}${entry.note ? ` (${entry.note})` : ''}`}];
        return [];
      }),
      {role: 'user', content: text},
    ];
    patchEntries(mode, list => [...list, {id: nextId(), role: 'user', text}]);
    setInput(current => ({...current, [mode]: ''}));
    setBusy(mode);
    requestAnimationFrame(() => inputRef.current?.focus());
    scrollToEnd();
    try {
      const reply = await askAssistant(mode, history, projectId);
      patchEntries(mode, list => {
        const next = list.map(entry => {
          const replacement = reply.proposals.some(proposal => proposal.kind === 'create_event' && 'proposal' in entry && entry.proposal.kind === 'create_event' && proposal.projectId === entry.proposal.projectId);
          return mode === 'schedule' && 'proposal' in entry && entry.state === 'pending' && replacement ? {...entry, state: 'superseded' as const} : entry;
        });
        if (reply.reply.trim()) next.push({id: nextId(), role: 'assistant', text: reply.reply.trim()});
        for (const proposal of reply.proposals) {
          next.push({id: nextId(), role: 'assistant', proposal, state: 'pending', values: Object.fromEntries((proposal.fields ?? []).map(field => [field.key, field.value]))});
        }
        return next;
      });
      void resolveOwners(reply.proposals);
      return JSON.stringify({reply: reply.reply, proposals: reply.proposals.map(proposal => ({summary: proposal.summary, fields: proposal.fields})), requiresConfirmation: reply.proposals.length > 0});
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Không gọi được trợ lý.';
      patchEntries(mode, list => [...list, {id: nextId(), role: 'assistant', text: `Lỗi: ${message}`}]);
      return `Không xử lý được yêu cầu: ${message}`;
    } finally {
      sendingRef.current = false;
      setBusy(null);
      scrollToEnd();
    }
  }, [busy, entries, input, patchEntries, projectId, resolveOwners, scrollToEnd, tab, voice.recording, voice.processing, voice.starting]);
  liveToolRef.current = async (name, args, spokenText) => {
    if (sendingRef.current) return {error: 'Trợ lý đang xử lý yêu cầu trước. Hãy thử lại.'};
    sendingRef.current = true;
    const mode = tab;
    setBusy(mode);
    if (spokenText) patchEntries(mode, list => [...list, {id: nextId(), role: 'user', text: spokenText}]);
    try {
      const result = await runLiveTool(mode, projectId, name, args);
      const proposal = result.proposal;
      if (proposal) {
        patchEntries(mode, list => [
          ...list.map(entry => 'proposal' in entry && entry.state === 'pending' && proposal.kind === 'create_event' && entry.proposal.kind === 'create_event' && proposal.projectId === entry.proposal.projectId ? {...entry, state: 'superseded' as const} : entry),
          {id: nextId(), role: 'assistant', proposal, state: 'pending', values: Object.fromEntries((proposal.fields ?? []).map(field => [field.key, field.value]))},
        ]);
        void resolveOwners([proposal]);
      }
      return result;
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Không thực hiện được công cụ Live.';
      patchEntries(mode, list => [...list, {id: nextId(), role: 'assistant', text: `Lỗi: ${message}`}]);
      return {error: message};
    } finally {
      sendingRef.current = false;
      setBusy(null);
      scrollToEnd();
    }
  };

  const handleInputKeyPress = (event: NativeSyntheticEvent<{key: string}>) => {
    const key = event.nativeEvent as typeof event.nativeEvent & {shiftKey?: boolean; isComposing?: boolean; keyCode?: number};
    if (Platform.OS !== 'web' || key.key !== 'Enter' || key.shiftKey || key.isComposing || key.keyCode === 229) return;
    event.preventDefault();
    void send();
  };

  const updateProposal = useCallback((mode: AiMode, id: string, patch: Partial<ProposalEntry>) => {
    patchEntries(mode, list => list.map(entry => entry.id === id && 'proposal' in entry ? {...entry, ...patch} : entry));
  }, [patchEntries]);

  const confirm = useCallback(async (mode: AiMode, entry: ProposalEntry) => {
    const uid = user?.uid;
    if (!uid) return;
    updateProposal(mode, entry.id, {state: 'running'});
    const proposal: AiProposal = {...entry.proposal, params: proposalParamsFromFields(entry.proposal, entry.values)};
    try {
      const result = await executeAiProposal(proposal, uid);
      updateProposal(mode, entry.id, {state: 'done', note: result, proposal});
      void logAiAction(uid, proposal, result, false);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Thao tác thất bại.';
      updateProposal(mode, entry.id, {state: 'error', note: message});
      void logAiAction(uid, proposal, message, true);
    }
  }, [updateProposal, user?.uid]);

  const activeMode = MODES.find(item => item.key === tab) ?? MODES[0];

  return <View style={[s.page, {minHeight: 0}, desktopWeb && {width: '100%', maxWidth: '100%', alignSelf: 'stretch'}, embedded && {padding: 12}]}>
      {!embedded && <View style={{flexDirection: 'row', gap: 6, marginBottom: 6}}>
        {MODES.map(item => <Pressable key={item.key} accessibilityRole="button" accessibilityState={{selected: tab === item.key}} disabled={voice.recording || voice.processing || voice.starting} onPress={() => setTab(item.key)} style={{flex: 1, paddingVertical: 5, borderRadius: 7, alignItems: 'center', backgroundColor: tab === item.key ? colors.brandButton : colors.secondary}}>
          <Text style={{fontSize: 11, fontWeight: '800', color: tab === item.key ? colors.onBrand : colors.ink}}>{item.label}</Text>
        </Pressable>)}
      </View>}
      <ScrollView
        ref={scrollRef}
        style={{flex: 1, minHeight: 0}}
        contentContainerStyle={{paddingBottom: 12}}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={scrollToEnd}
      >
        {entries[tab].length === 0 && <Text style={{color: colors.muted}}>{activeMode.hint}</Text>}
        {entries[tab].map(entry => 'text' in entry
          ? <View key={entry.id} style={{alignSelf: entry.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '90%', marginVertical: 4, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, backgroundColor: entry.role === 'user' ? colors.brandButton : colors.card}}>
              <Text style={{color: entry.role === 'user' ? colors.onBrand : colors.ink}}>{entry.text}</Text>
            </View>
          : <Card key={entry.id}>
              <Text style={{fontWeight: '800', color: colors.ink}}>Đề xuất</Text>
              <Text style={{color: colors.ink, marginTop: 4}}>{entry.proposal.summary}</Text>
              {entry.state === 'pending' && <>
                <View style={[{marginTop: 8}, isScheduleForm(entry.proposal) && {flexDirection: 'row', flexWrap: 'wrap', columnGap: 8, rowGap: 6}]}>
                  {(entry.proposal.fields ?? []).map(field => field.type === 'enum'
                    ? <View key={field.key} style={{marginBottom: 10}}>
                        <Text style={{fontSize: 12, fontWeight: '700', color: colors.muted, marginBottom: 4}}>{field.label}</Text>
                        <View style={{flexDirection: 'row', flexWrap: 'wrap', gap: 6}}>
                          {(field.options ?? []).map(option => <Pressable key={option.value} accessibilityRole="button" accessibilityState={{selected: entry.values[field.key] === option.value}} onPress={() => updateProposal(tab, entry.id, {values: {...entry.values, [field.key]: option.value}})} style={{paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, backgroundColor: entry.values[field.key] === option.value ? colors.infoButton : colors.secondary}}>
                            <Text style={{color: entry.values[field.key] === option.value ? colors.onInfo : colors.ink}}>{option.label}</Text>
                          </Pressable>)}
                        </View>
                      </View>
                    : <View key={field.key} style={isScheduleForm(entry.proposal) ? {flexBasis: '48%', flexGrow: 1, minWidth: 0} : {marginBottom: 6}}>
                        <Text style={{fontSize: 11, fontWeight: '700', color: colors.muted, marginBottom: 2}}>{field.label}{field.type === 'datetime' && !isScheduleForm(entry.proposal) ? ' (dd/mm/yyyy hh:mm)' : ''}</Text>
                        <Field value={entry.values[field.key] ?? ''} placeholder={field.type === 'datetime' ? 'dd/mm/yyyy hh:mm' : undefined} onChangeText={value => updateProposal(tab, entry.id, {values: {...entry.values, [field.key]: value}})} keyboardType={field.type === 'number' ? 'numeric' : 'default'} multiline={field.key === 'description'} style={[field.key === 'description' ? descriptionEditorStyle : fieldEditorStyle, isScheduleForm(entry.proposal) && {width: '100%', maxWidth: '100%', alignSelf: 'stretch', height: 40, minHeight: 40}]}/>
                      </View>)}
                </View>
                {owners[entry.proposal.projectId] === false
                  ? <Text style={{color: colors.dangerText, marginTop: 6}}>Bạn không phải chủ dự án nên không thể thực hiện.</Text>
                  : <View>
                      <Button title="Xác nhận" success disabled={busy !== null || owners[entry.proposal.projectId] === undefined || (entry.proposal.kind === 'create_event' && (!entry.values.title?.trim() || !entry.values.startsAt?.trim()))} onPress={() => void confirm(tab, entry)}/>
                      <Button title="Huỷ" secondary disabled={busy !== null} onPress={() => updateProposal(tab, entry.id, {state: 'cancelled'})}/>
                    </View>}
              </>}
              {entry.state === 'running' && <Text style={{color: colors.muted, marginTop: 6}}>Đang thực hiện…</Text>}
              {entry.state === 'done' && <Text style={{color: colors.successText, marginTop: 6}}>✅ {entry.note}</Text>}
              {entry.state === 'error' && <Text style={{color: colors.dangerText, marginTop: 6}}>⚠️ {entry.note}</Text>}
              {entry.state === 'cancelled' && <Text style={{color: colors.muted, marginTop: 6}}>Đã bỏ qua.</Text>}
              {entry.state === 'superseded' && <Text style={{color: colors.muted, marginTop: 6}}>Đã cập nhật ở bản nháp bên dưới.</Text>}
            </Card>)}
        {busy === tab && <View style={{flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8}}><ActivityIndicator color={colors.brand}/><Text style={{color: colors.muted}}>Trợ lý đang trả lời…</Text></View>}
      </ScrollView>
      <View style={[{flexShrink: 0, paddingBottom: insets.bottom}, desktopWeb && {width: '100%', maxWidth: 560, alignSelf: 'center'}]}>
        <Field ref={inputRef} placeholder="Nhập tin nhắn cho trợ lý…" value={input[tab]} onChangeText={value => setInput(current => ({...current, [tab]: value}))} multiline maxLength={1000} returnKeyType="send" submitBehavior={Platform.OS === 'web' ? 'newline' : 'submit'} onKeyPress={handleInputKeyPress} onSubmitEditing={Platform.OS === 'web' ? undefined : () => void send()} style={{minHeight: 22, paddingVertical: 4, paddingHorizontal: 10, fontSize: 13, marginBottom: 4, ...(desktopWeb ? {width: '100%', alignSelf: 'stretch' as const} : {})}}/>
        {(voice.recording || voice.processing || voice.starting) && <Text style={{color: colors.muted, fontSize: 12, marginBottom: 4}}>{voice.recording ? voiceMode === 'live' ? 'Đang trò chuyện… Nói yêu cầu, AI tự xử lý. Bấm micro để kết thúc (tối đa 5 phút).' : 'Đang ghi âm… Bấm micro để dừng (tối đa 60 giây).' : voice.processing ? voiceMode === 'live' ? 'Đang kết thúc cuộc trò chuyện…' : 'Đang chuyển giọng nói thành chữ…' : 'Đang mở micro…'}</Text>}
        {!!voice.error && <Text style={{color: colors.dangerText, fontSize: 12, marginBottom: 4}}>{voice.error}</Text>}
        {voiceMode === 'live' && !!liveVoice.preview && <Text style={{color: colors.ink, fontSize: 13, marginBottom: 4}}>{liveVoice.preview}</Text>}
        <View style={{flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 10}}>
          {Platform.OS === 'web' && <Pressable accessibilityRole="button" accessibilityLabel="Đổi chế độ giọng nói" disabled={voice.recording || voice.processing || voice.starting || busy !== null} onPress={() => setVoiceMode(current => current === 'live' ? 'transcribe' : 'live')} style={{padding: 8}}><Text style={{color: colors.brand, fontSize: 12}}>{voiceMode === 'live' ? 'Live 3.1' : 'Ghi âm'}</Text></Pressable>}
          {Platform.OS === 'web' && <Pressable accessibilityRole="button" accessibilityLabel={voice.recording ? 'Dừng micro' : voiceMode === 'live' ? 'Trò chuyện với AI' : 'Nhập bằng giọng nói'} accessibilityState={{disabled: micDisabled, selected: voice.recording}} disabled={micDisabled} onPress={() => void voice.toggle()} style={{width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: voice.recording ? colors.dangerButton : colors.secondary, opacity: micDisabled ? 0.5 : 1}}>
            {voice.processing || voice.starting ? <ActivityIndicator size="small" color={colors.brand}/> : <Ionicons name={voice.recording ? 'stop' : 'mic-outline'} size={22} color={voice.recording ? '#FFFFFF' : colors.ink}/>}
          </Pressable>}
          <Button title={busy === tab ? 'Đang xử lý…' : 'Gửi'} disabled={busy === tab || !input[tab].trim() || voice.recording || voice.processing || voice.starting} onPress={() => void send()} style={desktopWeb ? {alignSelf: 'flex-end'} : undefined}/>
        </View>
      </View>
  </View>;
}
