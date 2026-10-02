import type {PropsWithChildren} from 'react';
import {Platform, type StyleProp, View, type ViewStyle} from 'react-native';
import {KeyboardAwareScrollView} from 'react-native-keyboard-controller';
import {useKeyboardModalRegistration,useKeyboardModalToken} from '@/context/KeyboardModalContext';

type KeyboardModalContentProps=PropsWithChildren<{
  active:boolean;
  style:StyleProp<ViewStyle>;
  contentContainerStyle?:StyleProp<ViewStyle>;
}>;

export function KeyboardModalContent({children,active,style,contentContainerStyle}:KeyboardModalContentProps){
  const token=useKeyboardModalToken();
  useKeyboardModalRegistration(token,Platform.OS==='android'&&active);
  if(Platform.OS!=='android')return <View style={style}>{children}</View>;
  return <View style={style}>
    <KeyboardAwareScrollView
      style={{flex:1}}
      contentContainerStyle={[{flexGrow:1,justifyContent:'center'},contentContainerStyle]}
      keyboardShouldPersistTaps="handled"
      bottomOffset={20}
    >
      {children}
    </KeyboardAwareScrollView>
  </View>;
}
