import React, {useRef, useState} from 'react';
import {ActivityIndicator, Pressable, Text, View} from 'react-native';
import {SafeAreaModal as Modal} from '@/components/SafeAreaModal';
import {Redirect} from 'expo-router';
import {Button, Field, useAppStyles} from '@/components/ui';
import {useAuth} from '@/context/AuthContext';
import {profileError} from '@/services/auth';
import {showAlert} from '@/lib/alerts';
import {useTheme} from '@/context/ThemeContext';

const LOGIN_ACCOUNTS = [
  {label: 'Duy Anh', account: 'duyanh'},
  {label: 'Duy', account: 'duy'},
  {label: 'Sơn', account: 'son'},
] as const;

export default function Login() {
  const s = useAppStyles();
  const {colors} = useTheme();
  const {user, displayName, loading, persistenceError, selectAccount} = useAuth();
  const [account, setAccount] = useState<(typeof LOGIN_ACCOUNTS)[number]['account']>('duyanh');
  const [showAccounts, setShowAccounts] = useState(false);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const selectedAccount = LOGIN_ACCOUNTS.find(item => item.account === account) ?? LOGIN_ACCOUNTS[0];
  async function submit() {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    try {
      await selectAccount(account, selectedAccount.label);
    } catch (error) {
      const code = (error as {code?: string})?.code;
      const message = code === 'auth/operation-not-allowed'
        ? 'Cần bật đăng nhập ẩn danh trong Firebase Authentication.'
        : profileError(error);
      showAlert('Chưa đăng nhập được', message);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  if (loading) return <View style={s.page}><ActivityIndicator /></View>;
  if (user && displayName) return <Redirect href="/(app)/schedule" />;

  return (
    <View style={s.page}>
      <View style={{width: '100%', maxWidth: 420, alignSelf: 'center'}}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Chọn tài khoản"
          onPress={() => setShowAccounts(true)}
          disabled={busy}
          style={{position: 'relative', marginBottom: 12}}
        >
          <Field
            placeholder="Tài khoản"
            accessibilityLabel={selectedAccount.label}
            value={selectedAccount.label}
            editable={false}
            
            style={[{pointerEvents: "none"}, {width: '100%', marginBottom: 0, paddingRight: 54}]}
          />
          <View  style={[{pointerEvents: "none"}, {position: 'absolute', right: 0, top: 0, bottom: 0, width: 50, alignItems: 'center', justifyContent: 'center'}]}>
            <Text style={{fontSize: 23, fontWeight: '800', color: colors.ink}}>⌄</Text>
          </View>
        </Pressable>
        {!!persistenceError && <Text style={s.subtitle}>{persistenceError}</Text>}
        <Button
          title={busy ? 'Đang đăng nhập…' : 'Đăng nhập'}
          onPress={submit}
          disabled={busy}
          style={{width: '100%'}}
        />
      </View>
      <Modal visible={showAccounts} transparent animationType="fade" onRequestClose={() => setShowAccounts(false)}>
        <Pressable
          onPress={() => setShowAccounts(false)}
          style={{flex: 1, justifyContent: 'center', padding: 24, backgroundColor: '#00000066'}}
        >
          <Pressable
            onPress={event => event.stopPropagation()}
            style={{backgroundColor: colors.card, borderRadius: 18, padding: 18}}
          >
            <Text style={{fontSize: 20, fontWeight: '800', color: colors.ink, marginBottom: 8}}>Chọn tài khoản</Text>
            {LOGIN_ACCOUNTS.map(item => (
              <Pressable
                key={item.account}
                accessibilityRole="button"
                accessibilityState={{selected: account === item.account}}
                onPress={() => {
                  setAccount(item.account);
                  setShowAccounts(false);
                }}
                style={{paddingVertical: 14, borderBottomWidth: 1, borderColor: colors.border}}
              >
                <Text style={{fontSize: 16, color: colors.ink}}>{item.label}</Text>
              </Pressable>
            ))}
            <Button title="Đóng" secondary onPress={() => setShowAccounts(false)} />
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}
