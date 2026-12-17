"use strict";
const {app,BrowserWindow} = require("electron");
const path = require("node:path");
app.whenReady().then(async()=>{
  const win = new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});
  await win.loadFile(path.resolve("index.html"));
  await win.webContents.executeJavaScript(`(async()=>{
    for (const rate of [44100,48000]) {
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
  console.log("Four stereo pads, smooth retrigger and master stop passed at 44.1/48 kHz");
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
