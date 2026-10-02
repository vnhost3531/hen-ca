import type {ComponentProps} from 'react';
import {Modal as NativeModal, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';

type SafeAreaModalProps=ComponentProps<typeof NativeModal>;

export function SafeAreaModal({children,...props}:SafeAreaModalProps){
  const insets=useSafeAreaInsets();
  return <NativeModal {...props}><View style={{flex:1,paddingBottom:insets.bottom}}>{children}</View></NativeModal>;
}
