"use strict";
const {app,BrowserWindow}=require("electron");
const path=require("node:path");
const assert=require("node:assert/strict");

// Send a pulse through each effect, then cancel the return before another repeat.
async function verify() {
  const rate = 24000;
  const ui = Object.fromEntries([...document.querySelector(".deck").querySelectorAll("[data-part]")].map(el=>[el.dataset.part,el]));
  const results = {};
  for (const name of ["Echo","Delay","Reverb","Flanger","Cut","Cancel"]) {
    const context = new OfflineAudioContext(2,rate*4,rate);
    const source = context.createBufferSource();
    const buffer = context.createBuffer(1,rate*4,rate);
    const data = buffer.getChannelData(0);
    const tone = name==="Cut" || name==="Cancel";
    if (tone) {
      for(let i=0;i<data.length;i++) data[i]=0.5*Math.sin(2*Math.PI*i*60/rate);
    } else {
      data[rate/8]=0.5;
      data[rate*3]=0.5;
    }
    const fx = createEffects({ui,audible:true,bpm:120,rate:1,beatOrigin:0,positionAt:t=>t});
    const input = context.createGain();
    fx.connect(context,input,context.destination);
    source.buffer = buffer;
    source.connect(input);
    source.start();
    ui.fxAmount.value = "100";
    fx.render();
    if(tone) ui.bassCut.click();
    else ui.fxPanel.querySelector('[data-effect="'+name+'"]').click();
    const suspended = context.suspend(name==="Cut"?2.75:name==="Cancel"?0.25:0.82);
    const output = context.startRendering();
    await suspended;
    ui.fxReset.click();
    await context.resume();
    const pcm=(await output).getChannelData(0);
    const peak=(a,b)=>pcm.subarray(Math.round(a*rate),Math.round(b*rate)).reduce((m,x)=>Math.max(m,Math.abs(x)),0);
    results[name] = [peak(0.126,0.81),peak(1,2),peak(2.9,3.1)];
  }
  return results;
}
app.whenReady().then(async()=>{
  const w=new BrowserWindow({show:false,webPreferences:{partition:"effects-test",backgroundThrottling:false}});
  await w.loadFile(path.resolve("index.html"));
  const results=await w.webContents.executeJavaScript("("+verify.toString()+")()",true);
  console.log(results);
  for(const name of ["Echo","Delay","Reverb","Flanger"]) {
    const [wet,tail,dry]=results[name];
    assert.ok(wet>0.00001);
    assert.ok(tail<0.00001);
    assert.ok(Math.abs(dry-0.5)<0.0001);
  }
  assert.ok(results.Cut[1]<0.1 && results.Cut[2]>0.49);
  assert.ok(results.Cancel[1]>0.49);
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
