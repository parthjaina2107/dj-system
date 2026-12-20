"use strict";
const fs = require("node:fs/promises");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");

function header(rate, bytes, bits) {
  const stride = bits / 4;
  const h = Buffer.alloc(44);
  h.write("RIFF");
  h.writeUInt32LE(36 + bytes, 4);
  h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(2, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * stride, 28);
  h.writeUInt16LE(stride, 32);
  h.writeUInt16LE(bits, 34);
  h.write("data", 36);
  h.writeUInt32LE(bytes, 40);
  return h;
}

async function writeAll(file, data, at) {
  for (let i = 0; i < data.length;) {
    const { bytesWritten } = await file.write(data, i, data.length - i, at + i);
    if (!bytesWritten) throw Error("Write failed");
    i += bytesWritten;
  }
}

async function createWriter(folder, rate, bits = 16) {
  if (![16, 24].includes(bits)) throw Error("Invalid depth");
  if (!Number.isInteger(rate) || rate < 8000 || rate > 384000) throw Error("Invalid rate");
  await fs.mkdir(folder, { recursive: true });
  const filename = path.join(folder, "Mix " + new Date().toISOString().replace(/[:.]/g, "-") + ".wav");
  const file = await fs.open(filename, "wx");
  let bytes = 0, markers = 0, labels;
  try { await writeAll(file, header(rate, 0, bits), 0); }
  catch (e) { await file.close(); throw e; }
  return {
    filename, file,
    async mark() {
      const time = (bytes / (bits / 4) / rate).toFixed(6);
      labels ??= await fs.open(filename.slice(0,-4) + ".txt", "wx");
      await labels.writeFile(time + "\t" + time + "\tMark " + (markers + 1) + "\n");
      return ++markers;
    },
    async append(samples) {
      const Type = bits === 24 ? Uint8Array : Int16Array;
      if (!(samples instanceof Type) || samples.byteLength % (bits / 4) || samples.byteLength > 196608 ||
          bytes + samples.byteLength > 0xffffffff - 36) throw Error("Recording limit");
      const data = Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength);
      await writeAll(file, data, 44 + bytes);
      bytes += data.length;
      // The previous complete blocks remain playable if the app quits.
      await writeAll(file, header(rate, bytes, bits), 0);
    },
    async finish() {
      try {
        await file.truncate(44 + bytes);
        await writeAll(file, header(rate, bytes, bits), 0);
        await file.sync();
        return filename;
      } finally { await Promise.all([file.close(), labels?.close()]); }
    }
  };
}

async function exportTake(filename, format) {
  const flac = format === "flac";
  const output = filename.slice(0, -4) + (flac ? ".flac" : ".mp3");
  const options = flac ? ["-codec:a","flac"] : ["-codec:a","libmp3lame","-b:a","320k"];
  await promisify(execFile)("ffmpeg.exe", ["-v","error","-nostdin","-n","-i",filename,
    ...options,output], { windowsHide: true });
  return output;
}

// Keep incomplete renders outside the Recordings list and independent of live capture.
function queueWriter(folder) {
  let job, last;
  async function discard() {
    const temp = job;
    job = null;
    if (!temp) return;
    await temp.writer?.file.close().catch(()=>{});
    await fs.rm(temp.dir,{recursive:true,force:true});
  }
  return async (action,data)=>{
    if (action==="cancel") { await discard(); return true; }
    if (action==="last") return last;
    if (action==="start") {
      if (job || !Number.isInteger(data?.frames) || data.frames<1 || data.frames>44100*3600 ||
          ![16,24].includes(data.bits) || !Array.isArray(data.marks) || data.marks.length>20000 ||
          data.marks.some((m,i)=>!Number.isInteger(m) || m<1 || m>=data.frames || (i && m<=data.marks[i-1])))
        throw Error("Invalid export");
      await fs.mkdir(folder,{recursive:true});
      job={dir:await fs.mkdtemp(path.join(folder,".render-")),frames:data.frames,bits:data.bits,marks:data.marks,written:0};
      job.writer=await createWriter(job.dir,44100,data.bits);
      return true;
    }
    if (!job) throw Error("No export");
    if (action==="pcm") {
      const count=data.byteLength/(job.bits/4);
      if (job.written+count>job.frames) throw Error("Too many frames");
      await job.writer.append(data);
      job.written+=count;
      return true;
    }
    if (action!=="finish" || job.written!==job.frames) throw Error("Incomplete export");
    const temp=await job.writer.finish();
    const output=path.join(folder,path.basename(temp));
    const labels=output.slice(0,-4)+".txt";
    const lines=job.marks.map((frame,i)=>{
      const time=(frame/44100).toFixed(6);
      return time+"\t"+time+"\tMark "+(i+1)+"\n";
    });
    if (lines.length) await fs.writeFile(labels,lines.join(""),{flag:"wx"});
    try { await fs.copyFile(temp,output,fs.constants.COPYFILE_EXCL); }
    catch (err) {
      if (lines.length) await fs.unlink(labels);
      throw err;
    }
    last=output;
    await discard();
    return path.basename(output);
  };
}

function connectRecorder(window, isMixer, sets) {
  const { app, ipcMain, shell } = require("electron");
  const render=queueWriter(path.join(app.getPath("music"),"DJ System"));
  let exportsPending=Promise.resolve();
  ipcMain.handle("mix:render",(event,action,data)=>{
    if (!isMixer(event)) return false;
    exportsPending=exportsPending.then(async()=>{
      if (action==="show") {
        const file=await render("last");
        if (file) shell.showItemInFolder(file);
        return Boolean(file);
      }
      if (action==="last") return false;
      return render(action,data);
    }).catch(async()=>{ await render("cancel").catch(()=>{}); return false; });
    return exportsPending;
  });
  window.once("closed",()=>exportsPending.then(()=>render("cancel")).catch(()=>{}));
  let writer, last, failed, busy = false;
  let pending = Promise.resolve();
  const takes = require("./takes.cjs").takeLibrary(path.join(app.getPath("music"),"DJ System"),
    () => writer?.filename, sets, filename => shell.showItemInFolder(filename));
  ipcMain.handle("mix:takes", (event, action, arg) =>
    isMixer(event) ? takes(action, arg).catch(() => null) : null);
  const finish = async () => {
    const current = writer;
    writer = null;
    if (!current) return false;
    last = await current.finish();
    return !failed && last;
  };
  ipcMain.handle("mix:record", (event, action, value) => {
    if (!isMixer(event)) return false;
    if (action === "mp3" || action === "flac") {
      if (!last || busy) return false;
      busy = true;
      return exportTake(last, action).then(file => {
        shell.showItemInFolder(file);
        return true;
      }).catch(() => false).finally(() => { busy = false; });
    }
    pending = pending.then(async () => {
      if (action === "start" && !writer) {
        writer = await createWriter(path.join(app.getPath("music"), "DJ System"), value?.rate ?? value, value?.bits);
        failed = false;
        return true;
      }
      if (action === "stop") return finish();
      if (action === "show" && last) return shell.showItemInFolder(last);
      if (action === "mark" && writer && !failed) return writer.mark().catch(() => false);
      if (action !== "pcm" || !writer || failed) return false;
      await writer.append(value);
      return true;
    }).catch(() => { failed = true; return false; });
    return pending;
  });
  window.once("closed", () => pending.then(finish).catch(() => {}));
}
module.exports = { queueWriter, createWriter, exportTake, exportMp3: file => exportTake(file, "mp3"), connectRecorder };
