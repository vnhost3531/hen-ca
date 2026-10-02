import {useCallback, useEffect, useState} from 'react';
import {Linking, Platform, Text, View} from 'react-native';
import {Button, Card} from '@/components/ui';
import {ConfirmDialog} from '@/components/ConfirmDialog';
import {useTheme} from '@/context/ThemeContext';
import {createTelegramLink, getTelegramStatus, unlinkTelegram} from '@/lib/telegramNotifications';

type Connection = {connected: boolean; username: string | null};

function errorText(error: unknown) {
  const code = (error as {code?: string})?.code;
  if (code === 'functions/not-found') return 'Tính năng Telegram chưa được triển khai trên máy chủ.';
  if (code === 'functions/failed-precondition') return 'Cấu hình Telegram trên máy chủ chưa hoàn tất. Hãy kiểm tra bot token và webhook secret.';
  if (code === 'functions/unauthenticated') return 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.';
  return 'Chưa kết nối được Telegram. Vui lòng thử lại.';
}

export function TelegramReminderSettings() {
  const {colors} = useTheme();
  const [connection, setConnection] = useState<Connection | null>(null);
  const [linkUrl, setLinkUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmUnlink, setConfirmUnlink] = useState(false);

  const refresh = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const result = await getTelegramStatus();
      setConnection(result);
      if (result.connected) setLinkUrl('');
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  async function createLink() {
    setBusy(true);
    setError('');
    try {
      const result = await createTelegramLink();
      setLinkUrl(result.url);
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  }

  async function openTelegram() {
    if (!linkUrl) return;
    try {
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        const opened = window.open(linkUrl, '_blank');
        if (!opened) window.location.assign(linkUrl);
        else opened.opener = null;
      } else {
        await Linking.openURL(linkUrl);
      }
    } catch {
      setError('Không mở được Telegram. Hãy sao chép liên kết và mở bằng Telegram.');
    }
  }

  async function disconnect() {
    setBusy(true);
    setError('');
    try {
      await unlinkTelegram();
      setConnection({connected: false, username: null});
      setLinkUrl('');
      setConfirmUnlink(false);
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  }

  const actionButtonStyle={minHeight:44,justifyContent:'center' as const,paddingHorizontal:14};
  const actionLabelStyle={fontSize:14};

  return <Card style={{padding:16,borderRadius:16,marginBottom:12}}>
    <Text style={{fontSize: 16, fontWeight: '800', color: colors.ink}}>Thông báo qua Telegram</Text>
    <Text style={{marginTop: 4, marginBottom: 10, fontSize: 13, lineHeight: 19, color: colors.muted}}>
      Nhận thông báo lịch hẹn mới, sửa, nhắc trước 20 phút, hủy, khôi phục và xóa kể cả khi webapp đã đóng. Tin nhắn trong webapp không gửi qua Telegram; bạn tự chọn âm báo cho chat bot trong Telegram.
    </Text>

    {connection?.connected ? <>
      <Text style={{fontSize: 14, color: colors.ink, marginBottom: 4}}>
        Đã liên kết{connection.username ? ` với @${connection.username}` : ''}.
      </Text>
      <Button title="Ngắt liên kết Telegram" secondary disabled={busy} onPress={() => setConfirmUnlink(true)} style={actionButtonStyle} labelStyle={actionLabelStyle}/>
    </> : <>
      {connection === null && !error
        ? <Text style={{fontSize: 13, lineHeight: 19, color: colors.muted}}>Đang kiểm tra trạng thái liên kết…</Text>
        : <Button title="Liên kết Telegram" disabled={busy} onPress={() => void createLink()} style={actionButtonStyle} labelStyle={actionLabelStyle}/>}
      {!!linkUrl && <View style={{marginTop: 3}}>
        <Text style={{fontSize: 13, lineHeight: 19, color: colors.muted, marginBottom: 4}}>
          Liên kết có hiệu lực 15 phút. Mở bot, bấm Start, rồi quay lại kiểm tra trạng thái.
        </Text>
        <View style={{flexDirection: 'row', gap: 6, flexWrap: 'wrap'}}>
          <Button title="Mở Telegram" disabled={busy} onPress={() => void openTelegram()} style={actionButtonStyle} labelStyle={actionLabelStyle}/>
          <Button title="Kiểm tra liên kết" secondary disabled={busy} onPress={() => void refresh()} style={actionButtonStyle} labelStyle={actionLabelStyle}/>
        </View>
      </View>}
    </>}

    {!!error && <Text accessibilityRole="alert" style={{marginTop: 4, fontSize: 13, lineHeight: 19, color: colors.dangerText}}>{error}</Text>}
    <ConfirmDialog
      visible={confirmUnlink}
      title="Ngắt liên kết Telegram"
      message="Bạn sẽ không còn nhận thông báo lịch hẹn qua Telegram."
      actions={[{title: busy ? 'Đang ngắt…' : 'Ngắt liên kết', danger: true, disabled: busy, onPress: () => void disconnect()}]}
      onCancel={() => !busy && setConfirmUnlink(false)}
      cancelDisabled={busy}
    />
  </Card>;
}
