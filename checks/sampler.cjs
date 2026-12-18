"use strict";
const {app,BrowserWindow} = require("electron");
const path = require("node:path");
app.whenReady().then(async()=>{
  const win = new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});
  await win.loadFile(path.resolve("index.html"));
  await win.webContents.executeJavaScript(`(async()=>{
    for (const rate of [44100,48000]) {
      const clock = new OfflineAudioContext(2,rate*3,rate);
      const deck = {letter:"C",voice:{},bpm:120,rate:1,startedAt:0,audible:true,beatOrigin:0.125,positionAt:()=>0};
      const timed = sampleBank(()=>({context:clock,mixBus:clock.destination}),()=>{},[deck]);
      const pulse = clock.createBuffer(1,rate/10,rate);
      pulse.getChannelData(0).fill(1);
      timed.assign(0,pulse);
      timed.assign(1,pulse);
      await timed.trigger(0,{grid:"beat",reference:"C",hits:8});
      await timed.trigger(1,{grid:"bar",hits:4});
      timed.stop(1);
      const samples = (await clock.startRendering()).getChannelData(0);
      const attacks=[];
      for(let i=1;i<samples.length;i++) if(samples[i]>0 && samples[i-1]===0) attacks.push(i);
      if(attacks.length!==8 || attacks.some((n,i)=>Math.abs(n-(0.125+i*0.25)*rate)>2))
        throw Error("Launch timing "+attacks);
      if(samples.some(v=>v>0.501)) throw Error("Cancelled hit leaked");
      for (const swing of [50,65]) {
      const seq = new OfflineAudioContext(2,rate*5,rate);
      const kit = sampleBank(()=>({context:seq,mixBus:seq.destination}),()=>{},[deck]);
      const rows = [[],[],[],[]].map((_,i)=>Array.from({length:16},(_,step)=>step===i*4 || step===15));
      for(let i=0;i<4;i++){
        const sound = seq.createBuffer(2,Math.floor(rate*0.05),rate);
        sound.getChannelData(i%2).fill(0.5);
        kit.assign(i,sound);
      }
      const accents = rows.map(row=>row.map((_,i)=>i===15 && swing>50));
      await kit.sequence(rows,{bars:2,swing,accents});
      const out = await seq.startRendering();
      for (let c=0;c<2;c++) {
        const pcm = out.getChannelData(c), starts=[];
        for(let i=1;i<pcm.length;i++) if(pcm[i]>0 && pcm[i-1]===0) starts.push(i);
        const expected = [0,2].flatMap(bar=>[c*4,8+c*4,15].map(step=>(bar+0.125+step*0.125+(step%2)*(swing-50)/400)*rate));
        if(starts.length!==6 || starts.some((v,i)=>Math.abs(v-expected[i])>2))
          throw Error("Sequencer timing "+starts);
        const hit = 2.02+(swing-50)/400;
        for (const bar of [0,2]) {
          if(Math.abs(pcm[Math.round((bar+hit)*rate)]-(swing===50?0.5:0.625))>0.001) throw Error("Accent level");
          if(Math.abs(pcm[Math.round((bar+0.145+c*0.5)*rate)]-0.25)>0.001) throw Error("Normal level");
        }
      }
      }
      const chainClock = new OfflineAudioContext(1,rate*5,rate);
      const player = sampleBank(()=>({context:chainClock,mixBus:chainClock.destination}),()=>{},[deck]);
      const sample = chainClock.createBuffer(1,rate*3,rate);
      sample.getChannelData(0).fill(0.6);
      player.assign(0,sample);
      const hitsAt = n=>Array.from({length:4},(_,i)=>Array.from({length:16},(_,j)=>i===0 && j===n));
      await player.chain([{rows:hitsAt(15),accents:hitsAt(15),swing:75},{rows:hitsAt(1)}]);
      const chainAudio = (await chainClock.startRendering()).getChannelData(0);
      for (const [time,value] of [[2.04,0],[2.09,0.375],[2.15,0],[2.28,0.3],[4.15,0]]) {
        if(Math.abs(chainAudio[Math.round(time*rate)]-value)>0.0001) throw Error("Chain boundary at "+time);
      }
      const context = new OfflineAudioContext(2,rate/4,rate);
      const mixBus = context.createGain();
      mixBus.connect(context.destination);
      const bank = sampleBank(()=>({context,mixBus}),()=>{});
      for (let i=0;i<4;i++) {
        const buffer = context.createBuffer(2,rate/5,rate);
        buffer.getChannelData(0).fill(0.2);
        buffer.getChannelData(1).fill(-0.1);
        bank.assign(i,buffer);
        await bank.trigger(i);
      }
      const pause = context.suspend(0.05);
      const result = context.startRendering();
      await pause;
      await bank.trigger(0);
      const second = context.suspend(0.11);
      await context.resume();
      await second;
      bank.stopAll();
      await context.resume();
      const audio = await result;
      for(let c=0;c<2;c++) {
        const pcm = audio.getChannelData(c);
        if(Math.abs(pcm[Math.floor(rate*0.03)]-(c?-0.2:0.4))>0.0001) throw Error("Mix level");
        for(let i=1;i<pcm.length;i++) {
          if(!Number.isFinite(pcm[i]) || Math.abs(pcm[i]-pcm[i-1])>0.002) throw Error("Discontinuity at "+i+" "+pcm.slice(i-2,i+5));
          if(i>rate*0.13 && pcm[i]!==0) throw Error("Still playing");
        }
      }
    }
  })()`);
  console.log("Swing, accent gain, eight-hit timing, queued cancellation, four stereo pads, smooth retrigger and master stop passed at 44.1/48 kHz");
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
