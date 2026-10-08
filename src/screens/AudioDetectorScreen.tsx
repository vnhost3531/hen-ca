import {Text,View} from 'react-native';
import {useAppStyles} from '@/components/ui';
export default function AudioDetectorScreen(){const s=useAppStyles();return <View style={s.page}><Text style={s.title}>Pitch / Key Detector</Text><Text style={s.subtitle}>Tính năng này hiện hỗ trợ phiên bản web.</Text></View>;}
