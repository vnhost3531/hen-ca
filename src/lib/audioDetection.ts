export type PitchReading={frequency:number;note:string;cents:number;clarity:number};

export function detectPitch(input:Float32Array,sampleRate:number):PitchReading|null {
  const stride=Math.max(1,Math.floor(sampleRate/16000));
  const size=Math.floor(input.length/stride);
  const samples=new Float32Array(size);
  let energy=0;
  for(let i=0;i<size;i++){samples[i]=input[i*stride];energy+=samples[i]*samples[i];}
  if(Math.sqrt(energy/size)<0.008)return null;
  const rate=sampleRate/stride;
  const maxLag=Math.min(Math.floor(rate/55),Math.floor(size/2));
  const minLag=Math.max(2,Math.floor(rate/1400));
  const difference=new Float32Array(maxLag+1);
  let total=0,lag=-1;
  difference[0]=1;
  for(let tau=1;tau<=maxLag;tau++){
    let sum=0;
    for(let i=0;i<size-maxLag;i++){const delta=samples[i]-samples[i+tau];sum+=delta*delta;}
    total+=sum;
    difference[tau]=total>0?sum*tau/total:1;
  }
  for(let tau=minLag;tau<maxLag;tau++){
    if(difference[tau]<0.15){
      while(tau+1<=maxLag&&difference[tau+1]<difference[tau])tau++;
      lag=tau;break;
    }
  }
  if(lag<0)return null;
  const left=difference[Math.max(1,lag-1)],center=difference[lag],right=difference[Math.min(maxLag,lag+1)];
  const denominator=2*(2*center-right-left);
  const offset=denominator!==0?(right-left)/denominator:0;
  const frequency=rate/(lag+offset);
  if(!Number.isFinite(frequency)||frequency<55||frequency>1400)return null;
  const midi=69+12*Math.log2(frequency/440),nearest=Math.round(midi);
  const notes=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
  return {frequency,note:`${notes[((nearest%12)+12)%12]}${Math.floor(nearest/12)-1}`,cents:100*(midi-nearest),clarity:1-center};
}

export type KeyCandidate={name:string;score:number};
export type KeyResult={candidates:KeyCandidate[];confidence:number;frames:number};

// Self-contained so the compiled function can run in a Blob worker without imports.
export function analyseAudioKey(samples:Float32Array,sampleRate:number,progress:(value:number)=>void):KeyResult {
  const n=8192;
  if(samples.length<n)throw new Error('Audio quá ngắn để phân tích (cần ít nhất 1 giây).');
  const frames=Math.min(600,Math.floor(samples.length/(sampleRate*0.25)));
  const chroma=new Float64Array(12);
  const re=new Float64Array(n),im=new Float64Array(n),window=new Float64Array(n);
  for(let i=0;i<n;i++)window[i]=0.5-0.5*Math.cos(2*Math.PI*i/(n-1));
  let usable=0;
  for(let frame=0;frame<frames;frame++){
    const start=Math.floor((samples.length-n)*frame/Math.max(1,frames-1));
    let energy=0;
    for(let i=0;i<n;i++){const value=samples[start+i];energy+=value*value;re[i]=value*window[i];im[i]=0;}
    if(energy/n<0.00001)continue;
    for(let i=1,j=0;i<n;i++){
      let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;
      if(i<j){const r=re[i];re[i]=re[j];re[j]=r;}
    }
    for(let len=2;len<=n;len<<=1){
      const angle=-2*Math.PI/len,wr0=Math.cos(angle),wi0=Math.sin(angle);
      for(let base=0;base<n;base+=len){
        let wr=1,wi=0;
        for(let j=0;j<len/2;j++){
          const a=base+j,b=a+len/2,tr=re[b]*wr-im[b]*wi,ti=re[b]*wi+im[b]*wr;
          re[b]=re[a]-tr;im[b]=im[a]-ti;re[a]+=tr;im[a]+=ti;
          const next=wr*wr0-wi*wi0;wi=wr*wi0+wi*wr0;wr=next;
        }
      }
    }
    const bins=new Float64Array(12);
    for(let bin=Math.ceil(65*n/sampleRate);bin<Math.min(n/2,Math.floor(4000*n/sampleRate));bin++){
      const magnitude=Math.hypot(re[bin],im[bin]);
      if(magnitude<Math.hypot(re[bin-1],im[bin-1])||magnitude<Math.hypot(re[bin+1],im[bin+1]))continue;
      const midi=69+12*Math.log2(bin*sampleRate/n/440);
      const nearest=Math.round(midi),distance=Math.abs(midi-nearest);
      if(distance>0.4)continue;
      bins[((nearest%12)+12)%12]+=Math.sqrt(magnitude)*(1-distance/0.5);
    }
    let squaredNorm=0;for(let k=0;k<12;k++)squaredNorm+=bins[k]*bins[k];
    const norm=Math.sqrt(squaredNorm);
    if(norm>0){usable++;for(let k=0;k<12;k++)chroma[k]+=bins[k]/norm;}
    if(frame%10===0)progress(Math.round((frame+1)/frames*100));
  }
  if(usable<3)throw new Error('Không đủ tín hiệu âm nhạc để xác định key.');
  const profiles=[[6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88],[6.33,2.68,3.52,5.38,2.6,3.53,2.54,4.75,3.98,2.69,3.34,3.17]];
  const names=['C','C♯ / D♭','D','D♯ / E♭','E','F','F♯ / G♭','G','G♯ / A♭','A','A♯ / B♭','B'];
  const mean=chroma.reduce((a,b)=>a+b,0)/12;
  const candidates:KeyCandidate[]=[];
  for(let mode=0;mode<2;mode++)for(let root=0;root<12;root++){
    const profile=profiles[mode],profileMean=profile.reduce((a,b)=>a+b,0)/12;
    let numerator=0,denA=0,denB=0;
    for(let k=0;k<12;k++){const a=chroma[(k+root)%12]-mean,b=profile[k]-profileMean;numerator+=a*b;denA+=a*a;denB+=b*b;}
    candidates.push({name:`${names[root]} ${mode===0?'major (trưởng)':'minor (thứ)'}`,score:denA*denB>0?numerator/Math.sqrt(denA*denB):0});
  }
  candidates.sort((a,b)=>b.score-a.score);
  progress(100);
  return {candidates:candidates.slice(0,3),confidence:Math.max(0,Math.min(1,(candidates[0].score-candidates[1].score)*4)),frames:usable};
}
