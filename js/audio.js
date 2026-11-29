/* 极简 WebAudio 音效：点击、刮擦、中奖。首次触摸解锁。 */
class AudioEngine {
  constructor(){ this.ctx=null; this.gain=null; this.enabled=true; }
  init(){
    if(this.ctx) return;
    const AC=window.AudioContext||window.webkitAudioContext;
    if(!AC) return;
    this.ctx=new AC();
    this.gain=this.ctx.createGain();
    this.gain.gain.value=this.enabled?0.3:0;
    this.gain.connect(this.ctx.destination);
  }
  resume(){ if(this.ctx&&this.ctx.state==='suspended') this.ctx.resume(); }
  setEnabled(on){ this.enabled=on; if(this.gain) this.gain.gain.value=on?0.3:0; }
  tone(freq,dur,type='sine',vol=0.25,delay=0){
    if(!this.ctx||!this.enabled) return;
    const t=this.ctx.currentTime+delay, o=this.ctx.createOscillator(), g=this.ctx.createGain();
    o.type=type; o.frequency.value=freq;
    g.gain.setValueAtTime(0,t);
    g.gain.linearRampToValueAtTime(vol,t+0.01);
    g.gain.exponentialRampToValueAtTime(0.001,t+dur);
    o.connect(g); g.connect(this.gain); o.start(t); o.stop(t+dur+0.02);
  }
  click(){ this.tone(500,0.05,'square',0.15); }
  scratch(){ this.tone(900+Math.random()*300,0.02,'sawtooth',0.04); }
  win(){ [523,659,784].forEach((f,i)=>this.tone(f,0.15,'triangle',0.2,i*0.07)); }
  penalty(){ this.tone(200,0.2,'sawtooth',0.2); }
}
document.addEventListener('DOMContentLoaded',()=>{
  window.audio=new AudioEngine();
  const unlock=()=>{ window.audio.init(); window.audio.resume(); };
  document.addEventListener('pointerdown',unlock,{once:true});
});
