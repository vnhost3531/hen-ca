import { Redirect } from 'expo-router'; import { ActivityIndicator,View } from 'react-native'; import { useAuth } from '@/context/AuthContext';
export default function Index(){const{user,displayName,loading}=useAuth();if(loading)return <View style={{flex:1,justifyContent:'center'}}><ActivityIndicator/></View>;return <Redirect href={user&&displayName?'/(app)/schedule':'/(auth)/login'}/>}
