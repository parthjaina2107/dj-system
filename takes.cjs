"use strict";
const fs = require("node:fs/promises");
const path = require("node:path");
const {randomUUID} = require("node:crypto");

const pattern = /^Mix \d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z\.wav$/;
const clipPattern = /^Clip [a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.wav$/i;
const deckLimit = 128 * 1024 * 1024;

async function inspect(file) {
  const h = Buffer.alloc(44);
  const {bytesRead} = await file.read(h,0,44,0);
  const bits = h.readUInt16LE(34), stride = bits/4;
  const rate = h.readUInt32LE(24), size = h.readUInt32LE(40);
  if (bytesRead !== 44 || h.toString("ascii",0,4)!=="RIFF" ||
      h.toString("ascii",8,16)!=="WAVEfmt " || h.toString("ascii",36,40)!=="data" ||
      h.readUInt32LE(16)!==16 || h.readUInt16LE(20)!==1 || h.readUInt16LE(22)!==2 ||
      ![16,24].includes(bits) || rate<8000 || rate>384000 || h.readUInt16LE(32)!==stride ||
      h.readUInt32LE(28)!==stride*rate || !size || size%stride ||
      h.readUInt32LE(4)!==size+36 || (await file.stat()).size<44+size) throw Error("Invalid take");
  return {bits,rate,stride,frames:size/stride,header:h};
}

async function labels(filename, rate, frames) {
  try {
    const name = filename.slice(0,-4)+".txt";
    const stat = await fs.lstat(name);
    if (!stat.isFile() || stat.size>1024*1024) return [];
    const lines = (await fs.readFile(name,"utf8")).split(/\r?\n/);
    const marks = new Set();
    for (const line of lines) {
      const match = /^(\d+(?:\.\d+)?)\t\d+(?:\.\d+)?\tMark \d+$/.exec(line);
      if (!match) continue;
      const frame = Math.round(Number(match[1])*rate);
      if (frame>0 && frame<frames) marks.add(frame);
    }
    return [...marks].sort((a,b)=>a-b);
  } catch { return []; }
}

const sidecar = filename => filename.slice(0,-4)+".djclip.json";
function cleanTitle(value) {
  if (typeof value!=="string" || value.length>80 || /[\x00-\x1f]/.test(value)) return "";
  return value.trim();
}

async function metadata(filename,frames) {
  const name = sidecar(filename);
  try {
    const stat = await fs.lstat(name);
    if (!stat.isFile() || stat.size>1024*1024) return null;
    const data = JSON.parse(await fs.readFile(name,"utf8"));
    if (data.version!==1 || !Array.isArray(data.marks)) return null;
    const marks = data.marks.filter(m=>Number.isSafeInteger(m) && m>=0 && m<frames);
    return {title:cleanTitle(data.title),starred:data.starred===true,marks:[...new Set(marks)].sort((a,b)=>a-b)};
  } catch(e) { return e.code==="ENOENT" ? {title:"",starred:false,marks:[]} : null; }
}

async function writeMetadata(filename,data) {
  const target = sidecar(filename);
  const temp = target+"."+randomUUID()+".tmp";
  await fs.writeFile(temp,JSON.stringify({...data,version:1}),{flag:"wx",flush:true});
  try { await fs.rename(temp,target); }
  catch(error) { await fs.unlink(temp).catch(()=>{}); throw error; }
}

async function clip(file, folder, info, start, end, marks) {
  const size = (end-start)*info.stride;
  const h = info.header;
  h.writeUInt32LE(size+36,4);
  h.writeUInt32LE(size,40);
  const dir = path.join(folder,"Clips");
  await fs.mkdir(dir,{recursive:true});
  const name = path.join(dir,"Clip "+randomUUID()+".wav");
  const out = await fs.open(name,"wx");
  try {
    try {
      await out.writeFile(h);
      const block = Buffer.alloc(Math.min(size,1024*1024));
      for (let i=0;i<size;) {
        const {bytesRead} = await file.read(block,0,Math.min(size-i,block.length),44+start*info.stride+i);
        if (!bytesRead) throw Error("Source changed");
        await out.writeFile(block.subarray(0,bytesRead));
        i += bytesRead;
      }
      await out.sync();
    } finally { await out.close(); }
    await writeMetadata(name,{title:"",starred:false,marks:marks.filter(m=>m>=start && m<end).map(m=>m-start)});
    return name;
  } catch (error) {
    await fs.unlink(name).catch(()=>{});
    throw error;
  }
}

async function readFrames(file, info, start, count, target) {
  const bytes = count * info.stride;
  for (let offset=0; offset<bytes;) {
    const {bytesRead} = await file.read(target,offset,bytes-offset,44+start*info.stride+offset);
    if (!bytesRead) throw Error("Source changed");
    offset += bytesRead;
  }
}

// Sample at most 512 short windows, even for a multi-hour take.
async function waveform(file, info, start, end) {
  const bins = Math.min(end-start,512);
  const peaks = new Float32Array(bins);
  const block = Buffer.alloc(1024 * info.stride);
  const width = info.bits/8;
  const scale = 2 ** (info.bits-1);
  for (let i=0; i<bins; i++) {
    const from = start + Math.floor(i*(end-start)/bins);
    const to = start + Math.floor((i+1)*(end-start)/bins);
    const count = Math.min(to-from,1024);
    await readFrames(file,info,from+Math.floor((to-from-count)/2),count,block);
    let peak = 0;
    for (let j=0; j<count*info.stride; j+=width)
      peak = Math.max(peak,Math.abs(block.readIntLE(j,width)));
    peaks[i] = peak/scale;
  }
  return peaks;
}

async function preview(file, info, start, end) {
  if (end-start > 10*info.rate) throw Error("Preview exceeds ten seconds");
  const wav = Buffer.alloc(44+(end-start)*info.stride);
  info.header.copy(wav);
  wav.writeUInt32LE(wav.length-8,4);
  wav.writeUInt32LE(wav.length-44,40);
  await readFrames(file,info,start,end-start,wav.subarray(44));
  return wav;
}

function takeLibrary(folder, active, sets, reveal) {
  const clips = path.join(folder,"Clips");
  async function open(name, fn) {
    if (typeof name!=="string" || !(pattern.test(name) || clipPattern.test(name))) throw Error("Invalid name");
    const filename = path.join(clipPattern.test(name) ? clips : folder,name);
    if (active()===filename || !(await fs.lstat(filename)).isFile()) throw Error("Unavailable");
    const file = await fs.open(filename,"r");
    try { return await fn(file,filename,await inspect(file)); }
    finally { await file.close(); }
  }
  return async (action, arg) => {
    if (action==="clips") {
      const names = await fs.readdir(clips).catch(e=>{if (e.code==="ENOENT") return []; throw e;});
      const result = [];
      for (const name of names.filter(n=>clipPattern.test(n))) {
        const item = await open(name,async (file,filename,{rate,bits,frames})=>{
          const meta = await metadata(filename,frames);
          return {name,rate,bits,frames,deckLimit,created:(await file.stat()).mtimeMs,
            marks:[],editable:!!meta,...meta};
        }).catch(()=>null);
        if (item) result.push(item);
      }
      return result.sort((a,b)=>b.created-a.created);
    }
    if (action==="list") {
      const names = await fs.readdir(folder).catch(e=>{if (e.code==="ENOENT") return []; throw e;});
      const result = [];
      for (const name of names.filter(n=>pattern.test(n)).sort().reverse()) {
        const take = await open(name,async (_,file,{rate,bits,frames})=>({
          name,rate,bits,frames,marks:await labels(file,rate,frames),deckLimit
        })).catch(()=>null);
        if (take) result.push(take);
      }
      return result;
    }
    return open(arg.name,async (file,filename,info)=>{
      if (action==="reveal") { reveal(filename); return true; }
      if (action==="edit") {
        if (!clipPattern.test(arg.name) || typeof arg.starred!=="boolean" ||
            typeof arg.title!=="string" || arg.title.trim()!==cleanTitle(arg.title)) throw Error("Invalid clip details");
        const meta = await metadata(filename,info.frames);
        if (!meta) throw Error("Unreadable clip details");
        await writeMetadata(filename,{...meta,title:cleanTitle(arg.title),starred:arg.starred});
        return true;
      }
      const {start,end} = arg;
      if (![start,end].every(Number.isSafeInteger) || start<0 || start>=end || end>info.frames)
        throw Error("Invalid range");
      if (action==="peaks") return waveform(file,info,start,end);
      if (action==="preview") return preview(file,info,start,end);
      if (action!=="clip" && action!=="load") throw Error("Invalid action");
      if (action==="load" && (end-start)*info.stride>deckLimit) throw Error("Choose a shorter clip");
      const output = action==="load" && start===0 && end===info.frames ? filename :
        await clip(file,folder,info,start,end,clipPattern.test(arg.name) ?
          (await metadata(filename,info.frames))?.marks || [] : await labels(filename,info.rate,info.frames));
      if (action==="clip") { reveal(output); return true; }
      return sets.register({kind:"file",filename:output});
    });
  };
}
module.exports = {takeLibrary};
