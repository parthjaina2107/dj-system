"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {suggestQueue,auditionQueue,planQueue,planSequence}=require("../transitions.js");
function track(letter,bpm=120,quiet=0,level=0.1) {
  const frames=Array.from({length:1200},(_,i)=>({
    level:i<quiet*20 ? 0 : level, attack:i%10 ? 0 : 0.1, bass:level*0.7, body:level*0.6
  }));
  return {letter,bpm,rate:1,beatOrigin:0,duration:60,analysis:{frames,frameTime:0.05}};
}
test("requested beat counts change both overlaps and preserve short-track limits",()=>{
  const tracks=["A","B","C"].map(letter=>track(letter));
  for(const beats of [4,8,16,32]){
    const plan=planSequence(tracks,60,false,beats);
    assert.deepEqual(plan.slice(1).map(t=>t.mix.overlap),[beats/2,beats/2]);
    assert.equal(plan[2].end,180-beats);
  }
  const short=planSequence(tracks,10,false,32);
  assert.ok(short.slice(1).every(t=>t.mix.overlap<=10/3));
  tracks[1].uncertain=true;
  assert.ok(planSequence(tracks,60,false,32).slice(1).every(t=>t.mix.overlap<=1.5));
});
test("find active sections but preserve a manual cue at zero and full-length intros",()=>{
  const pool=[track("A",120,12),track("B")];
  assert.equal(planSequence(pool,30)[0].offset,12);
  assert.equal(planSequence(pool,0)[0].offset,0);
  assert.equal(planSequence([{...pool[0],cue:0,hasCue:true},pool[1]],30)[0].offset,0);
  assert.throws(()=>planSequence([{...pool[0],cue:60,hasCue:true},pool[1]],30),/Deck A/);
});
test("optional order keeps first deck and chooses closer tempo and key",()=>{
  const pool=[track("A"),track("B",164),track("C",122)];
  assert.deepEqual(planSequence(pool,30).map(t=>t.index),[0,1,2]);
  assert.deepEqual(planSequence(pool,30,true).map(t=>t.index),[0,2,1]);
  const keys=[0,1,7].map(root=>({...track("A"),key:{root}}));
  assert.deepEqual(planSequence(keys,30,true).map(t=>t.index),[0,2,1]);
  assert.ok(planSequence(keys,30)[1].mix.clash);
});
test("bar-aligned overlap, half-time sync, bounded attenuation and uncertain fallback",()=>{
  const [a,b,c]=planSequence([track("A"),track("B",61,0,0.28),{...track("C"),uncertain:true}],30);
  assert.equal(b.start,22);
  assert.equal(b.rate,120/122);
  assert.ok(b.mix.bassSwap && b.mix.sync);
  assert.equal(b.trim,0.63);
  assert.equal(a.trim,1);
  assert.equal(c.mix.sync,false);
  assert.ok(c.mix.overlap<=1.5);
});
test("short tracks keep positive overlaps without stacking three transitions",()=>{
  for(const duration of [0.11,0.2,1,2,3.1,7,17,30]){
    const [a,b,c]=planSequence(["A","B","C"].map(x=>({...track(x),duration})),30);
    assert.ok(b.start<a.end && c.start<b.end && c.start>a.end);
    if (duration<1) assert.equal(b.mix.sync,false);
  }
});

const songs=Array.from("ABCDEFG",title=>({title,audio:track(title),duration:60,bpm:120,offset:0}));
test("play once rotates three decks and schedules each handoff in queue order",()=>{
  const {duration,events}=planQueue(songs,0,8);
  assert.equal(duration,7*60-6*4);
  assert.deepEqual(events.map(e=>e.lane),[0,1,2,0,1,2,0]);
  assert.deepEqual(events.map(e=>e.track),songs);
  for (const [i,e] of events.entries()) {
    assert.equal(e.nextMix,events[i+1]?.mix);
    if (i) assert.ok(e.mix.sync && e.mix.bassSwap);
    if (i>=3) assert.ok(e.start>events[i-3].end+0.5);
  }
});
test("queue respects cues, caps excerpts and avoids uncertain beat matching",()=>{
  const {events}=planQueue([{...songs[0],cued:true,offset:55},{...songs[1],uncertain:true,bpm:122}],10);
  assert.equal(events[0].offset,55);
  assert.equal(events[0].length,5);
  assert.equal(events[1].length,10);
  assert.equal(events[1].rate,1);
  assert.equal(events[1].mix.sync,false);
  assert.throws(()=>planQueue(songs.slice(0,1)),/two tracks/);
  assert.throws(()=>planQueue([...songs,{...songs[0],cued:true,offset:59.8}]),/one second/);
  assert.throws(()=>planQueue([...songs,{...songs[0],bpm:-1}]),/BPM/);
});

test("smart ordering keeps opener and duplicates, improves sync and leaves ties alone",()=>{
  const slow={...songs[1],bpm:95};
  const plan=planQueue([songs[0],slow,songs[2],slow]);
  const result=suggestQueue(plan);
  assert.deepEqual(result.events.map(e=>e.track),[songs[0],songs[2],slow,slow]);
  assert.equal(result.events.filter(e=>e.mix?.sync).length,2);
  assert.equal(plan.events[1].track,slow);
  assert.equal(suggestQueue(result),result);
  const uncertain=planQueue(songs.map(t=>({...t,uncertain:true})));
  assert.equal(suggestQueue(uncertain),uncertain);
});
test("smart ordering breaks tempo ties by key compatibility",()=>{
  const p=planQueue([0,2,7].map((root,i)=>({...songs[i],key:{root,minor:false}})));
  assert.deepEqual(suggestQueue(p).events.map(e=>e.key.root),[0,7,2]);
});
test("audition retains the exact handoff across deck C to A at adjusted speed",()=>{
  const p=planQueue(songs.map((t,i)=>({...t,bpm:i===2 ? 125 : 120})),30);
  const clip=auditionQueue(p,3);
  const [a,b]=clip.events, prev=p.events[2];
  assert.deepEqual([a.lane,b.lane],[2,0]);
  assert.equal(a.mix,null);
  assert.equal(b.nextMix,null);
  assert.equal(a.nextMix,b.mix);
  assert.ok(Math.abs(a.end-b.start-b.mix.overlap)<1e-8);
  assert.ok(Math.abs(a.offset+a.length*a.rate-prev.offset-prev.length*prev.rate)<1e-8);
  assert.ok(clip.duration<=b.mix.overlap+6.00001);
  assert.throws(()=>auditionQueue(p,0));
});
test("short auditions stay between adjacent overlaps",()=>{
  const p=planQueue(songs.map(t=>({...t,duration:1})));
  const [a,b]=auditionQueue(p,2).events;
  assert.ok(a.offset>=0.33 && a.length<0.68 && b.length<0.68);
  assert.ok(b.start>0 && b.end>a.end);
});

test("export repeats blend into the opener without changing the live queue",()=>{
  const {queueForPlays}=require("../transitions.js");
  const plan=planQueue(songs.slice(0,3),30,8);
  assert.equal(queueForPlays(plan,1,30,8),plan);
  const loop=queueForPlays(plan,3,30,8);
  assert.equal(loop.duration,9*30-8*4);
  assert.equal(loop.events[3].track,plan.events[0].track);
  assert.equal(loop.events[2].nextMix,loop.events[3].mix);
  assert.ok(loop.events[3].mix.sync);
  assert.equal(plan.events.length,3);
  assert.equal(plan.events.at(-1).nextMix,undefined);
  for(const n of [0,1.5,9]) assert.throws(()=>queueForPlays(plan,n,30,8));
});

test("two-song live repeats rotate decks, keep cues and isolate the return blend",()=>{
  const {queueForPlays,auditionQueue}=require("../transitions.js");
  const opener={...songs[0],offset:5,cued:true};
  const once=planQueue([opener,songs[1]],20,4);
  const live=queueForPlays(once,8,20,4);
  assert.equal(live.tracksPerPlay,2);
  assert.equal(live.plays,8);
  assert.equal(live.events.length,16);
  assert.equal(live.duration,16*20-15*2);
  for (const [i,e] of live.events.entries()) {
    assert.equal(e.lane,i%3);
    if (i%2===0) assert.equal(e.offset,5);
    if (i>=3) assert.ok(e.start>live.events[i-3].end);
  }
  const clip=auditionQueue(live,2);
  assert.deepEqual(clip.events.map(e=>e.track),[songs[1],opener]);
  assert.equal(clip.events[1].mix.overlap,2);
  assert.equal(live.events.at(-1).nextMix,undefined);
  assert.throws(()=>queueForPlays(clip,2,20,4));
});

test("queue overrides follow the track across repeats, respect zero and cap at available audio",()=>{
  const {queueForPlays}=require("../transitions.js");
  const a={...songs[0],offset:20,cued:true,queueCue:0,queueLength:0};
  const b={...songs[1],queueCue:12.5,queueLength:6.25};
  const c={...songs[2],queueCue:56};
  const plan=planQueue([a,b,c],10);
  assert.deepEqual(queueForPlays(plan,2,10,16).events.map(e=>[e.offset,e.length]),
    [[0,60],[12.5,6.25],[56,4],[0,60],[12.5,6.25],[56,4]]);
  assert.equal(a.offset,20);
  for(const queueCue of [-1,NaN,59.01]) assert.throws(()=>planQueue([a,{...b,queueCue}]));
  for(const queueLength of [0.5,-1,Infinity]) assert.throws(()=>planQueue([a,{...b,queueLength}]));
});

test("incoming blend and bass overrides follow each song through the return",()=>{
  const {queueForPlays}=require("../transitions.js");
  const tracks=[{...songs[0],queueBlend:4,queueBass:false},
    {...songs[1],queueBlend:8,queueBass:true,audio:{}},songs[2]];
  const once=planQueue(tracks,0,16);
  const plan=queueForPlays(once,2,0,16);
  assert.deepEqual(plan.events.slice(1).map(e=>e.mix.overlap),[4,8,2,4,8]);
  assert.equal(plan.events[1].mix.bassSwap,true);
  assert.equal(plan.events[3].mix.bassSwap,false);
  assert.equal(plan.events[0].mix,undefined);
  for(const invalid of [{queueBlend:6},{queueBass:"false"}])
    assert.throws(()=>planQueue([tracks[0],{...tracks[1],...invalid}]),/transition/);
});
test("short fade keeps natural tempo and forced bass respects sync and duration",()=>{
  const fade={...songs[1],bpm:122,queueBlend:0,queueBass:true};
  const e=planQueue([songs[0],fade]).events[1];
  assert.equal(e.rate,1);
  assert.equal(e.mix.overlap,1.5);
  assert.equal(e.mix.sync,false);
  assert.equal(e.mix.bassSwap,false);
  for(const extra of [{duration:2},{uncertain:true}]) {
    const short={...fade,queueBlend:32,...extra};
    assert.equal(planQueue([songs[0],short]).events[1].mix.bassSwap,false);
  }
});

test("waveform cues snap to the source grid and leave one second to play",()=>{
  const {timingCue}=require("../transitions.js");
  const track={duration:10,bpm:120,offset:2.125};
  assert.equal(timingCue(track,2.46,true),2.625);
  assert.equal(timingCue(track,10,true),8.625);
  assert.equal(timingCue(track,-2,true),0.125);
  assert.equal(timingCue(track,12),9);
  assert.equal(timingCue({...track,bpm:null},2.4,true),2.4);
  assert.equal(timingCue({...track,duration:1},0.5,true),0);
  assert.throws(()=>timingCue(track,NaN));
});
test("cue audition uses planned speed, starts solo and never changes the queue",()=>{
  const {auditionCue}=require("../transitions.js");
  const plan=planQueue([songs[0],{...songs[1],bpm:125,queueCue:11},songs[2]]);
  const clip=auditionCue(plan,1);
  assert.equal(clip.events.length,1);
  assert.equal(clip.events[0].offset,11);
  assert.equal(clip.events[0].rate,120/125);
  assert.equal(clip.events[0].start,0);
  assert.equal(clip.duration,6);
  assert.equal(clip.events[0].nextMix,null);
  assert.ok(plan.events[1].nextMix);
  assert.equal(auditionCue(planQueue([songs[0],{...songs[1],queueLength:2}]),1).duration,2);
});

test("fixed source end survives tempo changes, repeats and tail auditions",()=>{
  const {queueForPlays,auditionCue,timingCue}=require("../transitions.js");
  const track={...songs[1],bpm:125,queueCue:5,queueEnd:22};
  const once=planQueue([songs[0],track],10);
  const live=queueForPlays(once,2,10,8);
  for(const i of [1,3]) {
    const e=live.events[i];
    assert.equal(e.rate,0.96);
    assert.equal(e.offset+e.length*e.rate,22);
    const tail=auditionCue(live,i,true).events[0];
    assert.equal(tail.offset+tail.length*tail.rate,22);
    assert.equal(tail.length,6);
  }
  assert.equal(timingCue(songs[0],0,true,3.1,60),3.5);
  assert.equal(timingCue(songs[0],60,true,3.1,60),60);
  for(const queueEnd of [5,5.5,61,Infinity]) assert.throws(()=>planQueue([songs[0],{...track,queueEnd}]));
  assert.throws(()=>planQueue([songs[0],{...track,queueLength:10}]));
});

test("zoom follows source points, respects both edges and projects the beat grid",()=>{
  const {cueWindow}=require("../transitions.js");
  const track={duration:240,bpm:120,offset:0.25};
  const view=cueWindow(track,120,16);
  assert.equal(view.span,15);
  assert.equal(view.start,112.5);
  assert.equal(view.ticks[0].time,112.75);
  assert.ok(view.ticks.every(t=>t.time>=112.5 && t.time<=127.5));
  assert.ok(view.ticks.some(t=>t.accent && t.time===120.25));
  assert.equal(cueWindow(track,0,4).start,0);
  assert.equal(cueWindow(track,240,4).start,180);
  assert.deepEqual(cueWindow({duration:2},1,64),{start:0.5,span:1,ticks:[]});
});
test("beat presets keep the chosen start and reject incomplete phrases",()=>{
  const {beatSelectionEnd}=require("../transitions.js");
  const t={duration:30,bpm:120};
  assert.equal(beatSelectionEnd(t,1.25,8),5.25);
  assert.equal(beatSelectionEnd(t,14,32),30);
  assert.equal(beatSelectionEnd(t,15,32),null);
  assert.equal(beatSelectionEnd({...t,bpm:null},0,4),null);
  assert.equal(beatSelectionEnd({...t,bpm:300},0,4),null);
});

test("preview both sides of an edited track without applying edits",()=>{
  const {auditionBoundary}=require("../transitions.js");
  const plan=planQueue([songs[0],{...songs[1],queueCue:8,queueEnd:20,queueBlend:4},songs[2]],30,8);
  const incoming=auditionBoundary(plan,1,false,30,8);
  const outgoing=auditionBoundary(plan,1,true,30,8);
  assert.equal(incoming.events[incoming.focus].offset,8);
  assert.equal(incoming.events[1].mix.overlap,2);
  assert.equal(outgoing.events[1].mix.overlap,4);
  const focus=outgoing.events[outgoing.focus];
  assert.equal(focus.offset+focus.length*focus.rate,20);
  assert.equal(plan.events[1].length,12);
  assert.equal(outgoing.wrap,false);
  assert.throws(()=>auditionBoundary(plan,-1,true,30,8));
});
test("preview returns from either end of a two-track queue",()=>{
  const {auditionBoundary}=require("../transitions.js");
  const plan=planQueue([{...songs[0],queueBlend:0},songs[1]],30,8);
  const a=auditionBoundary(plan,0,false,30,8);
  const b=auditionBoundary(plan,1,true,30,8);
  assert.ok(a.wrap && b.wrap);
  assert.deepEqual(a.events,b.events);
  assert.deepEqual(a.events.map(e=>e.lane),[1,2]);
  assert.equal(a.events[1].mix.sync,false);
  assert.equal(plan.events.length,2);
});

test("crossfade shapes are monotone and complementary across every automation segment",()=>{
  const {fadeLevel}=require("../transitions.js");
  for (const curve of ["linear","power","smooth"]) {
    assert.equal(fadeLevel(0,curve),0);
    assert.equal(fadeLevel(1,curve),1);
    for(let i=1;i<=32;i++) {
      const a=fadeLevel(i/32,curve), b=fadeLevel(1-i/32,curve);
      assert.ok(a>=fadeLevel((i-1)/32,curve));
      assert.ok(Math.abs((curve==="linear" ? a+b : a*a+b*b)-1)<1e-12);
    }
  }
  assert.ok(fadeLevel(0.25,"smooth")<fadeLevel(0.25,"power"));
  assert.equal(fadeLevel(0.5),fadeLevel(0.5,"power"));
});
test("incoming choice drives both faders, repeated entries and audition clips",()=>{
  const {automateHandoff,queueForPlays,auditionBoundary}=require("../transitions.js");
  const plan=planQueue([{...songs[0],queueCurve:"smooth"},{...songs[1],queueCurve:"linear"}]);
  const live=queueForPlays(plan,2,0,16);
  assert.equal(live.events[1].nextMix.curve,"smooth");
  assert.equal(auditionBoundary(plan,0,false,0,16).events[1].mix.curve,"smooth");
  for(const e of plan.events){
    const values=new Map();
    const param={cancelScheduledValues(){},setValueAtTime(){},linearRampToValueAtTime(v,t){values.set(t,v)}};
    automateHandoff(param,{...param,linearRampToValueAtTime(){}},0,e,e.nextMix,e.start,e.end,0);
    assert.equal(values.get(56),0.5);
  }
  assert.throws(()=>planQueue([songs[0],{...songs[1],queueCurve:"bad"}]));
});
