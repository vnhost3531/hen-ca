import {useState} from 'react';
import {Platform, Pressable, Text, View} from 'react-native';
import {DateTimePickerAndroid} from '@react-native-community/datetimepicker';
import {DatePickerField} from './DatePickerField';
import {useTheme} from '@/context/ThemeContext';
import {formatVietnamDate, vietnamPickerDateToInstant} from '@/lib/vietnamTime';

type Props = {first: Date; last: Date; onFirstChange: (date: Date) => void; onLastChange: (date: Date) => void; minimumDate?: Date; maximumDate?: Date; disabled?: boolean};

export function EventDateRangeFields({first, last, onFirstChange, onLastChange, minimumDate, maximumDate, disabled}: Props) {
  const {colors} = useTheme();
  const [open, setOpen] = useState<'first' | 'last' | null>(null);
  function pick(which: 'first' | 'last') {
    if (disabled) return;
    if (Platform.OS !== 'android') return setOpen(which);
    DateTimePickerAndroid.open({value: which === 'first' ? first : last, mode: 'date', minimumDate: which === 'first' ? minimumDate : first, maximumDate, onChange: (event, date) => {
      if (event.type === 'set' && date) (which === 'first' ? onFirstChange : onLastChange)(date);
    }});
  }
  return <View style={{gap: 8, marginBottom: 12}}>
    <View style={{flexDirection: 'row', gap: 10}}>
      {(['first', 'last'] as const).map(which => <View key={which} style={{flex: 1, minWidth: 0}}>
        <Text style={{color: colors.muted, fontSize: 11, fontWeight: '700', marginBottom: 6}}>{which === 'first' ? 'NGÀY BẮT ĐẦU' : 'NGÀY KẾT THÚC'}</Text>
        {Platform.OS === 'web' ? <View style={{opacity: disabled ? 0.5 : 1, pointerEvents: disabled ? 'none' : 'auto'}}><DatePickerField value={which === 'first' ? first : last} onPick={which === 'first' ? onFirstChange : onLastChange} onDismiss={() => {}} minimumDate={which === 'first' ? minimumDate : first} maximumDate={maximumDate}/></View>
          : <Pressable accessibilityRole="button" disabled={disabled} onPress={() => pick(which)} style={{padding: 12, borderRadius: 10, backgroundColor: colors.secondary}}><Text style={{color: colors.ink, fontWeight: '700'}}>{formatVietnamDate(vietnamPickerDateToInstant(which === 'first' ? first : last))}</Text></Pressable>}
      </View>)}
    </View>
    {Platform.OS === 'ios' && open && <DatePickerField value={open === 'first' ? first : last} onPick={open === 'first' ? onFirstChange : onLastChange} onDismiss={() => setOpen(null)} minimumDate={open === 'first' ? minimumDate : first} maximumDate={maximumDate}/>}
    <Text style={{fontSize: 11, color: colors.muted}}>Bao gồm cả ngày kết thúc · Không cần giờ hẹn</Text>
  </View>;
}

export function EventLengthToggle({multiDay, onChange, disabled}: {multiDay: boolean; onChange: (value: boolean) => void; disabled?: boolean}) {
  const {colors} = useTheme();
  return <View style={{flexDirection: 'row', padding: 4, gap: 4, borderRadius: 12, backgroundColor: colors.secondary, marginBottom: 12}}>
    {[false, true].map(value => <Pressable key={String(value)} accessibilityRole="button" accessibilityState={{selected: multiDay === value, disabled}} disabled={disabled} onPress={() => onChange(value)} style={{flex: 1, paddingVertical: 10, borderRadius: 9, backgroundColor: multiDay === value ? colors.brandButton : 'transparent'}}><Text style={{textAlign: 'center', fontSize: 13, fontWeight: '700', color: multiDay === value ? colors.onBrand : colors.ink}}>{value ? 'Nhiều ngày' : 'Một ngày'}</Text></Pressable>)}
  </View>;
}
