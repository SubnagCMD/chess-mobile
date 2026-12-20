// Original synthetic hardwood taps and short result motifs; no external recordings.
let context,master,enabled=true,volume=.65;
const samples=new Map();
const patterns={
 move:[[0,.60,'wood',1]],
 capture:[[0,.68,'wood',.82],[.024,.40,'wood',1.25]],
 captureCheck:[[0,.65,'wood',.82],[.024,.40,'wood',1.25],[.066,.32,'chime',1.15]],
 castle:[[0,.55,'wood',1],[.052,.42,'wood',.89]],
 check:[[0,.55,'wood',1.13],[.046,.35,'chime',1.15]],
 promotion:[[0,.55,'wood',1],[.075,.35,'chime',1.32],[.15,.31,'chime',1.63]],
 victory:[[0,.54,'wood',.95],[.12,.38,'chime',1.0],[.25,.38,'chime',1.26],[.40,.43,'chime',1.68]],
 defeat:[[0,.53,'wood',.79],[.13,.32,'chime',.93],[.31,.32,'chime',.70]],
 draw:[[0,.48,'wood',1],[.12,.29,'chime',1.00],[.28,.27,'chime',1.00]],
 brilliant:[[0,.38,'chime',1.15],[.08,.34,'chime',1.55]],
};
export function configureSound(on,level){
 enabled=!!on;volume=Math.max(0,Math.min(1,Number(level)||0));
 if(master&&context)master.gain.setTargetAtTime(enabled?volume:0,context.currentTime,.012);
}
function sample(kind,pitch){
 const key=kind+pitch;if(samples.has(key))return samples.get(key);
 const rate=context.sampleRate,duration=kind==='wood'?.115:.34;
 const buffer=context.createBuffer(1,Math.ceil(rate*duration),rate),data=buffer.getChannelData(0);
 let seed=17231,low=0;
 for(let i=0;i<data.length;i++){
  const t=i/rate;seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  const noise=seed/2147483648-1;low=.68*low+.32*noise;
  const sin=f=>Math.sin(2*Math.PI*f*pitch*t);
  const env=Math.min(1,t*(kind==='wood'?2400:210));
  data[i]=kind==='wood'?env*(.52*sin(240)*Math.exp(-t*104)+.23*sin(580)*Math.exp(-t*170)+.10*sin(1280)*Math.exp(-t*260)+.30*low*Math.exp(-t*290)):
    env*(.45*sin(436)*Math.exp(-t*13)+.14*sin(873)*Math.exp(-t*22)+.06*sin(1308)*Math.exp(-t*38))*Math.max(0,Math.min(1,(duration-t)*35));
 }
 samples.set(key,buffer);return buffer;
}
export function unlockSound(){
 if(!enabled)return;
 try{
  if(!context){const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;context=new AC();master=context.createGain();master.gain.value=volume;master.connect(context.destination);}
  if(context.state!=='running')context.resume().catch(()=>{});
 }catch{}
}
export function sound(kind){
 if(!enabled||!context||!master||!patterns[kind])return;
 try{
  for(const [delay,level,type,pitch] of patterns[kind]){
   const source=context.createBufferSource(),gain=context.createGain();gain.gain.value=level;source.buffer=sample(type,pitch);
   source.connect(gain).connect(master);source.onended=()=>{try{source.disconnect();gain.disconnect();}catch{}};
   source.start(context.currentTime+delay);
  }
 }catch{}
}
