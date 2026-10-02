import React from 'react';
import {Platform, Text, View} from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import {useTheme} from '@/context/ThemeContext';

type DatePickerFieldProps = {value: Date; onPick: (date: Date) => void; onDismiss: () => void; mode?: 'date'|'time'|'datetime-local'; minimumDate?: Date; maximumDate?: Date};

type WebDateInputProps = {
  type: 'date'|'time'|'datetime-local';
  value: string;
  min?: string;
  max?: string;
  'aria-label': string;
  onChange: (event: {target: {value: string}}) => void;
  onClick: (event: {currentTarget: {showPicker?: () => void}}) => void;
  style: Record<string, string | number>;
};

// The community date picker has no web build (it renders null there), so the
// browser gets its own native input and the day filter keeps working on web.
const createWebDateInput = React.createElement as unknown as (type: 'input', props: WebDateInputProps) => React.ReactElement;

function pad(value: number) {return String(value).padStart(2, '0');}
function pickerDateValue(value: Date) {return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;}
function pickerTimeValue(value: Date) {return `${pad(value.getHours())}:${pad(value.getMinutes())}`;}
function pickerDateTimeValue(value: Date) {return `${pickerDateValue(value)}T${pickerTimeValue(value)}`;}
function displayDateValue(value: Date) {return `${pad(value.getDate())}/${pad(value.getMonth() + 1)}/${value.getFullYear()}`;}
function displayDateTimeValue(value: Date) {return `${displayDateValue(value)} ${pickerTimeValue(value)}`;}
function noonDate(year: number, month: number, day: number) {return new Date(year, month, day, 12);}

export function DatePickerField({value, onPick, onDismiss, mode='date', minimumDate, maximumDate}: DatePickerFieldProps) {
  const {colors,isDark} = useTheme();
  const pickerBackground=isDark?colors.secondaryBorder:'#8894A6';
  const pickerText=isDark?colors.ink:'#FFFFFF';
  if (Platform.OS === 'web') {
    const shown = mode === 'date' ? displayDateValue(value) : mode === 'time' ? pickerTimeValue(value) : displayDateTimeValue(value);
    const min = minimumDate ? (mode === 'date' ? pickerDateValue(minimumDate) : mode === 'datetime-local' ? pickerDateTimeValue(minimumDate) : undefined) : undefined;
    const max = maximumDate ? (mode === 'date' ? pickerDateValue(maximumDate) : mode === 'datetime-local' ? pickerDateTimeValue(maximumDate) : undefined) : undefined;
    return <View style={{position:'relative',width:'100%'}}>
      <View  style={[{pointerEvents: "none"}, {width:'100%',minHeight:42,paddingHorizontal:10,paddingVertical:9,borderRadius:8,borderWidth:1,borderColor:pickerBackground,backgroundColor:pickerBackground,flexDirection:'row',alignItems:'center',justifyContent:'space-between'}]}>
        <Text style={{color:pickerText,fontSize:15}}>{shown}</Text>
        <Text style={{color:pickerText,fontSize:15}}>▾</Text>
      </View>
      {createWebDateInput('input', {
        type: mode,
        value: mode === 'date' ? pickerDateValue(value) : mode === 'time' ? pickerTimeValue(value) : pickerDateTimeValue(value),
        min,
        max,
        'aria-label': mode === 'date' ? 'Ch\u1ecdn ng\u00e0y' : mode === 'time' ? 'Ch\u1ecdn gi\u1edd' : 'Ch\u1ecdn ng\u00e0y v\u00e0 gi\u1edd',
        onClick: event => {
          try {event.currentTarget.showPicker?.();} catch {}
        },
        onChange: event => {
          onDismiss();
          if (mode === 'datetime-local') {
            const [datePart, timePart] = String(event.target.value).split('T');
            const [year, month, day] = (datePart ?? '').split('-').map(Number);
            const [hour, minute] = (timePart ?? '').split(':').map(Number);
            if (!year || !month || !day || !Number.isFinite(hour) || !Number.isFinite(minute)) return;
            onPick(new Date(year, month - 1, day, hour, minute));
            return;
          }
          if (mode === 'time') {
            const [hour, minute] = String(event.target.value).split(':').map(Number);
            if (!Number.isFinite(hour) || !Number.isFinite(minute)) return;
            onPick(new Date(1970, 0, 1, hour, minute));
            return;
          }
          const [year, month, day] = String(event.target.value).split('-').map(Number);
          if (!year || !month || !day) return;
          onPick(noonDate(year, month - 1, day));
        },
        style: {
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          width: '100%',
          height: '100%',
          opacity: 0,
          cursor: 'pointer',
          border: 'none',
          padding: 0,
          margin: 0,
          zIndex: 1,
        },
      })}
    </View>;
  }
  return <DateTimePicker
    value={value}
    mode={mode === 'datetime-local' ? 'datetime' : mode}
    display={Platform.OS === 'android' ? (mode === 'date' ? 'calendar' : mode === 'time' ? 'clock' : 'default') : 'spinner'}
    minimumDate={minimumDate}
    maximumDate={maximumDate}
    onChange={(event, next) => {
      if (Platform.OS !== 'ios') onDismiss();
      if (event.type !== 'set' || !next) return;
      onPick(mode === 'date' ? noonDate(next.getFullYear(), next.getMonth(), next.getDate()) : mode === 'time' ? new Date(1970, 0, 1, next.getHours(), next.getMinutes()) : next);
    }}
  />;
}
