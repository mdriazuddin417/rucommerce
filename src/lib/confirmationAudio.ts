import { GoogleGenAI, Modality, type Session } from '@google/genai';
import { spokenDecision, type CustomerDecision } from '../utils/confirmationPolicy';

export function talkToShop(options: {
  issue: () => Promise<{key:string;model:string}>;
  ready: () => void;
  transcript: (text:string) => void;
  decide: (choice:CustomerDecision) => void;
  ended: (error:boolean) => void;
}) {
  const context = new AudioContext();
  let stopped = false;
  let stream: MediaStream | undefined;
  let mic: AudioWorkletNode | undefined;
  let session: Session | undefined;
  let cursor = 0;
  let input = '';
  let output = '';
  const playing = new Set<AudioBufferSourceNode>();
  let timer = setTimeout(()=>stop(true),30000);
  function silence() {
    for (const sound of playing) sound.stop();
    playing.clear();
    cursor = 0;
  }
  function stop(error=false) {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    silence();
    mic?.disconnect();
    stream?.getTracks().forEach(t=>t.stop());
    session?.close();
    void context.close();
    options.ended(error);
  }
  function play(data:string, rate:number) {
    const samples = new Int16Array(Uint8Array.from(atob(data),c=>c.charCodeAt(0)).buffer);
    const sound = context.createBufferSource();
    const buffer = context.createBuffer(1,samples.length,rate);
    const channel = buffer.getChannelData(0);
    for (let i=0;i<samples.length;i++) channel[i]=samples[i]/32768;
    sound.buffer=buffer;
    sound.connect(context.destination);
    playing.add(sound);
    sound.onended=()=>playing.delete(sound);
    cursor=Math.max(cursor,context.currentTime);
    sound.start(cursor);
    cursor+=buffer.duration;
  }
  async function start() {
    await context.resume();
    if (stopped) return;
    stream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,channelCount:1}});
    if (stopped) { stream.getTracks().forEach(t=>t.stop()); return; }
    await context.audioWorklet.addModule('/confirmation-mic.js');
    if (stopped) return;
    const {key,model} = await options.issue();
    if (stopped) return;
    const client = new GoogleGenAI({apiKey:key,httpOptions:{apiVersion:'v1beta'}});
    let setup = false;
    function begin() {
      if (!session || !setup || stopped || mic || !stream) return;
      clearTimeout(timer);
      timer=setTimeout(()=>stop(), 210000);
      mic = new AudioWorkletNode(context,'order-microphone');
      mic.port.onmessage=({data})=>{
        if (stopped) return;
        try {
          session?.sendRealtimeInput({audio:{data:btoa(String.fromCharCode(...new Uint8Array(data))),mimeType:'audio/pcm;rate=16000'}});
        } catch { stop(true); }
      };
      context.createMediaStreamSource(stream).connect(mic);
      mic.connect(context.destination);
      session.sendRealtimeInput({text:'Please introduce yourself and read my order now.'});
      options.ready();
    }
    session=await client.live.connect({model,config:{responseModalities:[Modality.AUDIO],inputAudioTranscription:{},outputAudioTranscription:{}},
      callbacks:{
        onclose:()=>stop(false), onerror:()=>stop(true),
        onmessage(message) {
          if (stopped) return;
          if (message.setupComplete) { setup=true; begin(); }
          const content=message.serverContent;
          if (!content) return;
          if (content.interrupted) { silence(); input=''; output=''; return; }
          for (const part of content.modelTurn?.parts || []) {
            const audio=part.inlineData;
            if (audio?.data && audio.mimeType?.startsWith('audio/pcm')) {
              play(audio.data,Number(audio.mimeType.match(/rate=(\d+)/)?.[1] || 24000));
            }
          }
          input+=content.inputTranscription?.text || '';
          if (content.outputTranscription?.text) {
            output+=content.outputTranscription.text;
            options.transcript(output);
          }
          if (content.turnComplete) {
            const decision=spokenDecision(input);
            input=''; output='';
            if (decision) { stop(); options.decide(decision); }
          }
        },
      }});
    if (stopped) session.close();
    else begin();
  }
  void start().catch(()=>stop(true));
  return () => stop();
}
