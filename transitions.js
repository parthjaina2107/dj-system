"use strict";

// Inputs are in source seconds. All event times returned are in mix seconds.
function sectionStats(track, offset, length) {
  const {frames,frameTime} = track.analysis || {};
  if (!frames?.length) return null;
  const first = Math.max(0, Math.floor(offset/frameTime));
  const last = Math.min(frames.length, Math.ceil((offset+length)/frameTime));
  let energy=0, bass=0, body=0, attack=0;
  for (let i=first;i<last;i++) {
    const f=frames[i];
    energy+=f.level*f.level;
    bass+=f.bass*f.bass;
    body+=f.body*f.body;
    attack+=f.attack;
  }
  const count=last-first;
  if (count<=0) return null;
  return {level:Math.sqrt(energy/count), bass:bass/(energy||1), body:body/(energy||1), attack:attack/count};
}

function pickEntry(track, span) {
  if (track.hasCue) return track.cue;
  if (!span) return 0;
  const beat=track.bpm ? 60/track.bpm : 0.5;
  const first=(track.beatOrigin||0)%beat;
  if (!track.analysis?.frames?.length) return first<track.duration ? first : 0;
  const full=sectionStats(track,0,track.duration);
  if (!full?.level) return 0;
  const width=Math.min(span,track.duration);
  let best=0, score=-Infinity;
  // Keep the opening if it's usable. Otherwise prefer a sustained, rhythmic
  // passage with audio at both ends, without chasing the loudest instant.
  const last=Math.max(0,track.duration-Math.min(width, Math.max(width*0.85,8)));
  const step=beat*4;
  const base=first<track.duration ? first : 0;
  for (let n=0;n===0 || base+n*step<=last;n++) {
    const offset=base+n*step;
    const end=Math.min(track.duration,offset+width);
    const edge=Math.min(beat*4,(end-offset)/3);
    const head=sectionStats(track,offset,edge);
    const tail=sectionStats(track,end-edge,edge);
    const body=sectionStats(track,offset,end-offset);
    if (!head || !tail || !body) continue;
    const level=x=>Math.min(1,x.level/full.level);
    const value=level(head)*2+level(tail)+level(body)+
      Math.min(1,head.attack/Math.max(full.attack,0.0001))*0.35 -
      Math.min(1,offset/track.duration)*0.35;
    if (value>score) { best=offset; score=value; }
  }
  return best;
}

function automateHandoff(gain,low,base,step,next,start,end,now) {
  const {trim,length,mix}=step;
  gain.cancelScheduledValues(start);
  gain.setValueAtTime(0,start);
  if (mix) crossfadeVoice(gain,start,mix.overlap,trim,true,mix.curve);
  else gain.linearRampToValueAtTime(trim,start+Math.min(0.04,length/4));
  if (next) crossfadeVoice(gain,end-next.overlap,next.overlap,trim,false,next.curve);
  else {
    gain.setValueAtTime(trim,end-Math.min(1.2,length/4));
    gain.linearRampToValueAtTime(0,end);
  }
  low.cancelScheduledValues(now);
  low.setValueAtTime(base,now);
  if (mix?.bassSwap) {
    low.setValueAtTime(base-9,start);
    low.setValueAtTime(base-9,start+mix.overlap*0.25);
    low.linearRampToValueAtTime(base,start+mix.overlap*0.5);
  }
  if (next?.bassSwap) {
    low.setValueAtTime(base,end-next.overlap*0.5);
    low.linearRampToValueAtTime(base-9,end-next.overlap*0.25);
  }
}

// Both voices use complementary phases of the same curve.
function fadeLevel(phase,curve) {
  if (curve==="linear") return phase;
  if (curve==="smooth") phase=phase*phase*(3-2*phase);
  return Math.sin(phase*Math.PI/2);
}

function crossfadeVoice(param,start,duration,trim,incoming,curve) {
  // Linear segments support cancelling at any instant, including mid-fade.
  param.setValueAtTime(incoming ? 0 : trim,start);
  for (let n=1;n<=32;n++) {
    const phase = incoming ? n/32 : (32-n)/32;
    param.linearRampToValueAtTime(trim*fadeLevel(phase,curve),start+duration*n/32);
  }
}

function planSequence(tracks, limit, smartOrder=false, blendBeats=16) {
  if (![4,8,16,32].includes(blendBeats)) blendBeats=16;
  const {tempoRatio,keysClash}=typeof module!=="undefined" ? require("./mashup.js") : window;
  const choices=tracks.map((t,index)=>({ ...t,index }));
  function cost(a,b) {
    const tempo=a.bpm && b.bpm ? Math.abs(tempoRatio(a.bpm,b.bpm)-1) : 0.1;
    const key=a.key && b.key ? Number(keysClash(a.key,b.key)) : 0.5;
    return Math.min(0.4,tempo)*5 + key*0.45 + (tempo>0.08 ? 0.6 : 0);
  }
  if (smartOrder && choices.length===3) {
    const [a,b,c]=choices;
    if (cost(a,c)+cost(c,b)+0.01 < cost(a,b)+cost(b,c)) choices.splice(1,2,c,b);
  }
  const items=[];
  for (const track of choices) {
    const prev=items.at(-1);
    const ratio=prev?.bpm && track.bpm ? tempoRatio(prev.bpm,track.bpm) : null;
    const certain=!track.uncertain && !prev?.uncertain;
    const sync=track.queueBlend!==0 && certain && ratio!=null && ratio>=0.92 && ratio<=1.08;
    const rate=sync ? ratio : track.rate;
    const bpm=sync ? prev.bpm : track.bpm ? track.bpm*rate : null;
    const cap=track.queueLength ?? limit;
    const offset=pickEntry(track,cap*rate);
    const available=(track.duration-offset)/rate;
    if (!(available>=0.1)) throw Error("Deck "+track.letter+" needs at least 0.1 s after its cue.");
    const length=Math.min(available,cap||available);
    const item={index:track.index,rate,bpm,offset,length,start:0,uncertain:track.uncertain,
      key:track.key,level:sectionStats(track,offset,length*rate)?.level,trim:1};
    if (prev) {
      const clash=keysClash(prev.key,track.key);
      const beat=sync ? 60/bpm : null;
      const max=Math.min(prev.length/3,length/3);
      const desired=Math.min(max,sync ? beat*(clash ? 4 : (track.queueBlend ?? blendBeats)) : 1.5);
      let overlap=desired;
      let aligned=false;
      if (sync) {
        // Round the entry, not the exit, onto the outgoing grid.
        const old=choices[items.length-1];
        const incoming=((track.hasCue ? track.cue : track.beatOrigin||0)-offset)/rate;
        const origin=((old.hasCue ? old.cue : old.beatOrigin||0)-prev.offset)/prev.rate - incoming;
        for (const unit of [4*beat,beat]) {
          const entry=origin+Math.round((prev.length-desired-origin)/unit)*unit;
          const candidate=prev.length-entry;
          if (candidate>=desired*0.6 && candidate<=max+1e-7) { overlap=candidate; aligned=true; break; }
        }
      }
      if (!aligned) overlap=Math.min(overlap,1.5);
      item.start=prev.end-overlap;
      const outgoing=choices[items.length-1];
      const tail=sectionStats(outgoing,prev.offset+(prev.length-overlap)*prev.rate,overlap*prev.rate);
      const head=sectionStats(track,offset,overlap*rate);
      const swap=track.queueBass ?? (head?.bass>0.12 && tail?.bass>0.12);
      item.mix={overlap,curve:track.queueCurve ?? 'power',sync:aligned,clash,bassSwap:aligned && overlap>=2*beat && swap};
    }
    item.end=item.start+length;
    items.push(item);
  }
  const levels=items.map(t=>t.level).filter(x=>x>0.003);
  if (levels.length>1) {
    const reference=Math.min(...levels);
    for (const t of items) if (t.level>reference*1.12) t.trim=Math.max(0.63,reference*1.12/t.level);
  }
  return items;
}

function planQueue(sources, limit=0, blendBeats=16) {
  if (sources.length<2) throw Error("Add at least two tracks to the queue.");
  if (![0,10,20,30,60].includes(limit)) throw Error("Choose a valid track length.");
  const tracks=sources.map((t,i)=>{
    if (t.bpm!=null && !(t.bpm>=40 && t.bpm<=300)) throw Error("Check BPM for "+t.title);
    const cue=t.queueCue ?? (t.cued ? t.offset : 0);
    if ((t.queueBlend!=null && ![0,4,8,16,32].includes(t.queueBlend)) ||
        (t.queueCurve!=null && !["power","smooth","linear"].includes(t.queueCurve)) ||
        (t.queueBass!=null && typeof t.queueBass!=="boolean")) throw Error("Check transition for "+t.title);
    if (t.queueEnd!=null && (!Number.isFinite(t.queueEnd) || t.queueCue==null ||
        t.queueLength!=null || t.queueEnd>t.duration || t.queueEnd-cue<1))
      throw Error("Set an end at least one second after the start and within "+t.title);
    if (t.queueLength!=null && (!Number.isFinite(t.queueLength) || (t.queueLength!==0 && t.queueLength<1)))
      throw Error("Choose at least one second or full length for "+t.title);
    if (!Number.isFinite(cue) || cue<0 || !Number.isFinite(t.duration) || t.duration-cue<1)
      throw Error("Leave at least one second after the cue for "+t.title);
    return {letter:t.letter || i+1, bpm:t.bpm, rate:1, duration:t.queueEnd ?? t.duration,
      beatOrigin:t.offset, hasCue:t.queueCue!=null || t.cued, cue, queueLength:t.queueEnd!=null ? 0 : t.queueLength,
      queueCurve:t.queueCurve, queueBlend:t.queueBlend, queueBass:t.queueBass, uncertain:t.uncertain,
      analysis:t.audio.analysis, key:t.key || t.audio.analysis?.key};
  });
  const items=planSequence(tracks,limit,false,blendBeats);
  const events=items.map((step,i)=>({...step,track:sources[i],lane:i%3,
    part:"full",nextMix:items[i+1]?.mix}));
  return {queue:true,bpm:items[0].bpm,duration:items.at(-1).end,events};
}

// Compare the proposed order against the actual timed plan, including grid alignment.
function suggestQueue(plan,limit,blend) {
  const {tempoRatio,keysClash}=typeof module!=="undefined" ? require("./mashup.js") : window;
  const remaining=plan.events.map(e=>e.track);
  const ordered=[remaining.shift()];
  let tempo=ordered[0].bpm;
  const key=t=>t.key || t.audio.analysis?.key;
  while (remaining.length) {
    const last=ordered.at(-1);
    let best=Infinity, index=0, nextTempo;
    remaining.forEach((t,i)=>{
      const known=tempo && t.bpm && !last.uncertain && !t.uncertain;
      const ratio=known ? tempoRatio(tempo,t.bpm) : 1;
      const sync=t.queueBlend!==0 && known && ratio>=0.92 && ratio<=1.08;
      const harmony=key(last) && key(t) ? Number(keysClash(key(last),key(t))) : 0.5;
      const cost=(sync ? 0 : 2)+harmony+Math.abs(1-ratio);
      if (cost<best) {
        best=cost;
        index=i;
        nextTempo=sync ? tempo : t.bpm;
      }
    });
    ordered.push(remaining.splice(index,1)[0]);
    tempo=nextTempo;
  }
  const candidate=planQueue(ordered,limit,blend);
  function score(p) {
    const fades=p.events.filter(e=>e.mix && !e.mix.sync).length;
    const clashes=p.events.filter(e=>e.mix?.clash).length;
    const shift=p.events.reduce((n,e)=>n+Math.abs(1-e.rate),0);
    return [fades,clashes,shift];
  }
  const old=score(plan), next=score(candidate);
  for (let i=0;i<old.length;i++) if (old[i]!==next[i]) return next[i]<old[i] ? candidate : plan;
  return plan;
}

// Retain the original lanes, automation and source-time offsets for just one blend.
function auditionQueue(plan,index) {
  const a=plan.events[index-1], b=plan.events[index];
  if (!plan.queue || !a || !b?.mix) throw Error("Select a queue transition.");
  const from=Math.max(a.start+(a.mix?.overlap || 0),b.start-3);
  const to=Math.min(b.end-(b.nextMix?.overlap || 0),a.end+3);
  return {queue:true,audition:true,bpm:a.bpm,duration:to-from,events:[
    {...a,start:0,end:a.end-from,length:a.end-from,mix:null,
      offset:a.offset+(from-a.start)*a.rate},
    {...b,start:b.start-from,end:to-from,length:to-b.start,nextMix:null}
  ]};
}

// Plan all passes together, so the last song blends into the next opener.
function queueForPlays(plan,plays,limit,blend) {
  if (!plan?.queue || plan.audition || !Number.isInteger(plays) || plays<1 || plays>8)
    throw Error("Choose one to eight queue plays.");
  if (plays===1) return plan;
  const tracks=plan.events.map(e=>e.track);
  const result=planQueue(Array.from({length:plays},()=>tracks).flat(),limit,blend);
  return {...result,plays,tracksPerPlay:tracks.length};
}

// A cue is measured in source seconds. Preserve the last second for playback.
function timingCue(track,seconds,snap=false,first=0,last=Math.max(0,track.duration-1)) {
  const clamp=value=>Math.max(first,Math.min(last,value));
  if (!Number.isFinite(seconds)) throw Error("Invalid cue");
  if (!snap || !(track.bpm>=40 && track.bpm<=300)) return clamp(seconds);
  const beat=60/track.bpm, origin=track.offset || 0;
  const firstBeat=Math.ceil((first-origin)/beat), lastBeat=Math.floor((last-origin)/beat);
  if (firstBeat>lastBeat) return clamp(seconds);
  const n=Math.min(lastBeat,Math.max(firstBeat,Math.round((seconds-origin)/beat)));
  return clamp(origin+n*beat);
}

function auditionCue(plan,index,tail=false) {
  const event=plan.events[index];
  if (!plan.queue || !event) throw Error("Select a queue track.");
  const length=Math.min(6,event.length);
  return {queue:true,audition:true,bpm:event.bpm,duration:length,events:[
    {...event,start:0,end:length,length,mix:null,nextMix:null,
      offset:event.offset+(tail ? (event.length-length)*event.rate : 0)}
  ]};
}

// Choose a source-time window around the active point without losing either file edge.
function cueWindow(track,point,zoom) {
  const span=Math.min(track.duration,Math.max(1,track.duration/zoom));
  const start=Math.max(0,Math.min(track.duration-span,point-span/2));
  const ticks=[];
  if (track.bpm>=40 && track.bpm<=300) {
    const beat=60/track.bpm, origin=track.offset || 0;
    const stride=beat*40>=span ? 1 : beat*160>=span ? 4 : 16;
    const first=Math.ceil((start-origin)/(stride*beat))*stride;
    if (span<=beat*stride*60) {
      for (let n=first;origin+n*beat<=start+span;n+=stride)
        ticks.push({time:origin+n*beat,accent:n%4===0});
    }
  }
  return {start,span,ticks};
}

function beatSelectionEnd(track,start,beats) {
  if (!(track.bpm>=40 && track.bpm<=300) || ![4,8,16,32].includes(beats)) return null;
  const seconds=beats*60/track.bpm;
  if (seconds<1 || start+seconds>track.duration+1e-8) return null;
  return Math.min(track.duration,start+seconds);
}

// Preview a single boundary, using a second pass only at the queue edges.
function auditionBoundary(plan,index,outgoing,limit,beats) {
  if (!plan.queue || plan.audition || !Number.isInteger(index) || !plan.events[index])
    throw Error("Select a queue track.");
  const edge=index+(outgoing ? 1 : 0);
  const count=plan.events.length;
  const wrap=edge===0 || edge===count;
  const source=wrap ? queueForPlays(plan,2,limit,beats) : plan;
  const clip=auditionQueue(source,edge || count);
  return {...clip,focus:outgoing ? 0 : 1,wrap};
}

if (typeof module!=="undefined") module.exports={fadeLevel,automateHandoff,auditionBoundary,cueWindow,beatSelectionEnd,auditionCue,timingCue,queueForPlays,suggestQueue,auditionQueue,planQueue,planSequence,pickEntry,sectionStats};
