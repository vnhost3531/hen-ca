import {Alert} from 'react-native';
import {isWebRuntime} from './webNotifications';

// react-native-web maps Alert.alert to window.alert, which drops the title and
// silently ignores button handlers, so confirm/cancel flows need real dialogs.

type AlertButton = {text?: string; style?: 'default' | 'cancel' | 'destructive'; onPress?: () => void};

export function showAlert(title: string, message?: string, buttons?: AlertButton[]) {
  if (!isWebRuntime()) {
    Alert.alert(title, message, buttons);
    return;
  }

  const actions = buttons?.length ? buttons : [{text: 'OK'}];
  const cancel = actions.find(action => action.style === 'cancel');
  const confirm = actions.find(action => action.style !== 'cancel') ?? actions[0];

  const text = message ? `${title}\n\n${message}` : title;
  if (actions.length === 1) {
    window.alert(text);
    confirm.onPress?.();
    return;
  }
  if (window.confirm(text)) confirm.onPress?.();
  else cancel?.onPress?.();
}

export function showConfirm(title: string, message: string, onConfirm: () => void, confirmLabel = 'OK') {
  showAlert(title, message, [
    {text: 'Hủy', style: 'cancel'},
    {text: confirmLabel, style: 'destructive', onPress: onConfirm},
  ]);
}

export function showError(title: string, error: unknown, fallback = 'Hãy thử lại.') {
  showAlert(title, error instanceof Error ? error.message : fallback);
}