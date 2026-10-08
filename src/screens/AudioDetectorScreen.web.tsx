import React,{useCallback,useRef,useState} from 'react';
import {ScrollView,Text,View,useWindowDimensions} from 'react-native';
import {useFocusEffect} from 'expo-router';
import {useBottomTabBarHeight} from 'expo-router/js-tabs';
import {Button,Card,useAppStyles} from '@/components/ui';
import {useTheme} from '@/context/ThemeContext';
import {AppBlurTargetScreen} from '@/components/AppBlurTargetScreen';
import {getTabBarContentBottomPadding,useScrollMemory} from '@/lib/useScrollMemory';
import {analyseAudioKey,detectPitch,type KeyResult,type PitchReading} from '@/lib/audioDetection';

export default function AudioDetectorScreen(){
  const s=useAppStyles();const {colors}=useTheme();const {width}=useWindowDimensions();
  const tabBarHeight=useBottomTabBarHeight();
  const {ref:listRef,onScroll,onScrollBeginDrag,onTouchStart,onTouchMove,onTouchEnd,commitScroll,onContentSizeChange,onLayout}=useScrollMemory('audio-detector',true);
  const [tab,setTab]=useState<'pitch'|'key'>('pitch');
  const [running,setRunning]=useState(false),[starting,setStarting]=useState(false);
  const [reading,setReading]=useState<PitchReading|null>(null);
  const [error,setError]=useState(''),[fileName,setFileName]=useState('');
  const [busy,setBusy]=useState(false),[progress,setProgress]=useState(0),[result,setResult]=useState<KeyResult|null>(null);
  const stream=useRef<MediaStream|null>(null),context=useRef<AudioContext|null>(null);
  const timer=useRef<ReturnType<typeof setInterval>|null>(null),worker=useRef<Worker|null>(null);
  const generation=useRef(0),active=useRef(false),startLock=useRef(false);
  const stop=useCallback(()=>{
    generation.current++;startLock.current=false;
    if(timer.current)clearInterval(timer.current);timer.current=null;
    stream.current?.getTracks().forEach(track=>track.stop());stream.current=null;
    if(context.current)void context.current.close().catch(()=>{});context.current=null;
    worker.current?.terminate();worker.current=null;
    setRunning(false);setStarting(false);setBusy(false);setReading(null);
  },[]);
  useFocusEffect(useCallback(()=>{
    active.current=true;
    const hide=()=>{if(document.visibilityState==='hidden')stop();};
    document.addEventListener('visibilitychange',hide);
    return()=>{active.current=false;document.removeEventListener('visibilitychange',hide);stop();};
  },[stop]));

  async function startPitch(){
    if(startLock.current||running)return;
    if(!navigator.mediaDevices?.getUserMedia){setError('Microphone cần HTTPS hoặc localhost và trình duyệt hỗ trợ Web Audio.');return;}
    startLock.current=true;setStarting(true);setError('');
    const token=++generation.current;
    try{
      const audio=new AudioContext();context.current=audio;
      await audio.resume();
      const media=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
      if(token!==generation.current||!active.current){media.getTracks().forEach(track=>track.stop());return;}
      stream.current=media;
      const source=audio.createMediaStreamSource(media),analyser=audio.createAnalyser();
      analyser.fftSize=4096;source.connect(analyser);
      const samples=new Float32Array(analyser.fftSize);
      setRunning(true);setStarting(false);startLock.current=false;
      timer.current=setInterval(()=>{
        analyser.getFloatTimeDomainData(samples);
        setReading(detectPitch(samples,audio.sampleRate));
      },100);
    }catch(e){if(token===generation.current){stop();setError(e instanceof Error?e.message:'Không mở được microphone.');}}
  }

  async function analyseFile(file:File){
    stop();setError('');setResult(null);setFileName(file.name);setProgress(0);setBusy(true);
    const token=generation.current;
    try{
      if(file.size>80*1024*1024)throw new Error('Chọn file tối đa 80 MB.');
      const decoder=new OfflineAudioContext(1,1,22050);
      const decoded=await decoder.decodeAudioData(await file.arrayBuffer());
      if(token!==generation.current||!active.current)return;
      if(decoded.duration<1||decoded.duration>15*60)throw new Error('Chọn audio dài từ 1 giây đến 15 phút.');
      const pcm=new Float32Array(decoded.length);
      for(let channel=0;channel<decoded.numberOfChannels;channel++){
        const data=decoded.getChannelData(channel);
        for(let i=0;i<pcm.length;i++)pcm[i]+=data[i]/decoded.numberOfChannels;
      }
      const code=`self.onmessage=e=>{try{const result=(${analyseAudioKey.toString()})(e.data.samples,e.data.rate,p=>self.postMessage({progress:p}));self.postMessage({result});}catch(error){self.postMessage({error:error.message});}};`;
      const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
      let task:Worker;
      try{task=new Worker(url);}finally{URL.revokeObjectURL(url);}
      worker.current=task;
      task.onmessage=event=>{
        if(token!==generation.current)return;
        const data=event.data as {progress?:number;result?:KeyResult;error?:string};
        if(data.progress!==undefined)setProgress(data.progress);
        if(data.result||data.error){setBusy(false);if(data.result)setResult(data.result);if(data.error)setError(data.error);task.terminate();worker.current=null;}
      };
      task.onerror=()=>{if(token===generation.current){setError('Không chạy được bộ phân tích audio.');setBusy(false);task.terminate();worker.current=null;}};
      task.postMessage({samples:pcm,rate:decoded.sampleRate},[pcm.buffer]);
    }catch(e){if(token===generation.current){setBusy(false);setError(e instanceof Error?e.message:'Không đọc được audio. Thử WAV hoặc MP3.');}}
  }
  function chooseFile(){
    const input=document.createElement('input');input.type='file';input.accept='audio/*,.mp3,.wav,.m4a,.ogg,.flac';
    input.onchange=()=>{const file=input.files?.[0];if(file&&active.current)void analyseFile(file);};input.click();
  }
  const label={color:colors.ink,fontSize:16};
  return <AppBlurTargetScreen route="audio-detector"><View style={s.page}>
    <Text style={s.title}>Pitch / Key Detector</Text>
    <ScrollView ref={listRef as React.RefObject<ScrollView>} onScroll={onScroll} onScrollBeginDrag={onScrollBeginDrag} onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onTouchCancel={onTouchEnd} onScrollEndDrag={commitScroll} onMomentumScrollEnd={commitScroll} onContentSizeChange={onContentSizeChange} onLayout={onLayout} scrollEventThrottle={16} contentContainerStyle={{paddingBottom:getTabBarContentBottomPadding(tabBarHeight,width>=1024)}}>
      <View style={{flexDirection:'row',gap:8,justifyContent:'center',marginBottom:12}}>{(['pitch','key'] as const).map(value=><Button key={value} title={value==='pitch'?'Pitch · Microphone':'Key · File audio'} secondary={tab!==value} onPress={()=>{stop();setError('');setTab(value);}}/>)}</View>
      {tab==='pitch'?<Card>
        <Text style={label}>Đo nốt từ giọng hát hoặc nhạc cụ đơn âm</Text>
        <Text style={{color:colors.brand,fontSize:64,fontWeight:'800',textAlign:'center',marginVertical:16}}>{reading?.note??'—'}</Text>
        <Text style={[label,{textAlign:'center'}]}>{reading?`${reading.frequency.toFixed(1)} Hz · ${reading.cents>=0?'+':''}${reading.cents.toFixed(0)} cents`:(running?'Hãy hát hoặc chơi một nốt rõ ràng.':'Chuẩn A4 = 440 Hz · Dải 55–1400 Hz')}</Text>
        <View style={{height:18,backgroundColor:colors.secondary,borderRadius:9,marginVertical:16,position:'relative'}}>
          <View style={{position:'absolute',left:'50%',width:2,height:18,backgroundColor:colors.muted}}/>
          {reading&&<View style={{position:'absolute',left:`${Math.max(1,Math.min(99,50+reading.cents))}%`,marginLeft:-4,width:8,height:18,borderRadius:4,backgroundColor:Math.abs(reading.cents)<10?colors.successText:colors.dangerText}}/>}
        </View>
        <Text style={[s.subtitle,{textAlign:'center'}]}>Thấp ← · Đúng nốt · → Cao</Text>
        <Button title={running||starting?'Dừng microphone':'Bắt đầu microphone'} danger={running||starting} onPress={()=>{if(running||starting)stop();else void startPitch();}}/>
        <Text style={s.subtitle}>Dùng tai nghe, tránh nhạc nền. Microphone tự tắt khi rời trang hoặc ẩn tab.</Text>
      </Card>:<Card>
        <Text style={label}>Phân tích key trưởng / thứ từ file nhạc</Text>
        <Button title={busy?'Đang phân tích…':'Chọn file audio'} disabled={busy} onPress={chooseFile}/>
        {!!fileName&&<Text style={label}>{fileName}</Text>}
        {busy&&<><Text style={s.subtitle}>{progress===0?'Đang giải mã audio…':`Phân tích: ${progress}%`}</Text><Button secondary title="Hủy phân tích" onPress={stop}/></>}
        {result&&<View style={{gap:10,marginVertical:16}}><Text style={{color:colors.brand,fontSize:26,fontWeight:'800'}}>{result.candidates[0].name}</Text><Text style={label}>Độ phân biệt: {result.confidence>0.6?'cao':result.confidence>0.25?'vừa':'thấp — nên nghe kiểm tra'}</Text>{result.candidates.slice(1).map(item=><Text key={item.name} style={label}>Key thay thế: {item.name}</Text>)}</View>}
        <Text style={s.subtitle}>Tối đa 80 MB / 15 phút. WAV, MP3 và các định dạng trình duyệt hỗ trợ. Key chỉ là dự đoán; nhạc chuyển key, bộ gõ hoặc trưởng/thứ tương đối có thể gây nhầm.</Text>
      </Card>}
      {!!error&&<Text accessibilityRole="alert" style={{color:colors.dangerText,marginBottom:12}}>{error}</Text>}
      <Text style={s.subtitle}>Audio được xử lý ngay trong trình duyệt, không tải lên server.</Text>
    </ScrollView>
  </View></AppBlurTargetScreen>;
}
