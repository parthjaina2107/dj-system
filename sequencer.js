"use strict";

function installSequencer(bank,slots,getAudio,info) {
  const el = key=>document.getElementById("seq-"+key);
  const dialog = document.getElementById("sequencer");
  const slot = el("slot"), clock = el("clock"), grid = el("grid"), bars = el("bars");
  const quick = el("quick"), play = el("play"), note = el("note"), position = el("position");
  const cells = [], headers = [], labels = [];
  const swing = el("swing"), accent = el("accent");
  const controls = [slot,clock,grid,bars,el("clear"),swing,accent,el("straight")];
  const empty = ()=>Array.from({length:4},()=>Array(16).fill(false));
  const message = "Select steps, then play a deck with BPM. Changes save on this PC.";
  let rows, accents, previous, serial = 0, timer, running = false, column = -1;

  function announce(text) {
    note.textContent = text;
    if (!dialog.open) info.textContent = text;
  }
  const names = ["A","B","C","D"];
  const order = el("order"), chainPlay = el("chain-play");
  let chain = [];
  try {
    const saved = JSON.parse(localStorage.getItem("dj.sequence.chain"));
    if (Array.isArray(saved) && saved.length<=8 && saved.every(n=>names.includes(n))) chain = saved;
  } catch {}
  function key(name=slot.value) { return "dj.sequence.v1."+name; }
  function readBar(name) {
    if (name===slot.value) return {rows,accents,swing:swing.valueAsNumber};
    let data;
    try { data = JSON.parse(localStorage.getItem(key(name))); } catch {}
    return {
      rows:patternRows(data?.rows,1) ? data.rows : empty(),
      accents:patternRows(data?.accents,1) ? data.accents : empty(),
      swing:Number.isInteger(data?.swing) && data.swing>=50 && data.swing<=75 ? data.swing : 50
    };
  }
  function drawChain() {
    chainPlay.disabled = running || !chain.length;
    for (const b of el("add").children) b.disabled = running || chain.length>=8;
    el("count").textContent = chain.length+" / 8";
    order.replaceChildren(...chain.map((name,i)=>{
      const b = document.createElement("button");
      b.textContent = name;
      b.disabled = running;
      b.title = "Remove bar "+(i+1)+" · "+name;
      b.setAttribute("aria-label",b.title);
      b.onclick = ()=>{chain.splice(i,1); saveChain();};
      return b;
    }));
  }
  function saveChain() {
    drawChain();
    try { localStorage.setItem("dj.sequence.chain",JSON.stringify(chain)); }
    catch { announce("Chain changes are temporary because storage is unavailable."); }
  }
  for (const name of names) {
    const add = document.createElement("button");
    add.textContent = "+ "+name;
    add.title = "Append pattern "+name;
    add.onclick = ()=>{ if (chain.length<8) { chain.push(name); saveChain(); } };
    el("add").append(add);
  }
  function save() {
    try {
      localStorage.setItem(key(),JSON.stringify({rows,accents,swing:swing.valueAsNumber,clock:clock.value,grid:grid.value,bars:bars.value}));
      localStorage.setItem("dj.sequence.slot",slot.value);
      guidance();
    } catch { announce("Storage unavailable. Changes are temporary."); }
  }
  function guidance() {
    note.textContent = accent.getAttribute("aria-pressed")==="true" ?
      "Accent mode · Click to emphasize a hit or add an accented step. Click again for normal volume." :
      "Click to toggle a step. Shift-click to accent it. Changes save on this PC.";
  }
  function showSwing() {
    el("amount").textContent = swing.value+"%";
    swing.setAttribute("aria-valuetext",swing.value==="50" ? "50%, straight" : swing.value+"% swing");
  }
  function paint(visibleRows=rows,visibleAccents=accents) {
    cells.forEach((row,i)=>row.forEach((cell,j)=>{
      cell.setAttribute("aria-pressed",String(visibleRows[i][j]));
      cell.toggleAttribute("data-accent",visibleAccents[i][j]);
      cell.setAttribute("aria-label","Pad "+(i+1)+", step "+(j+1)+(visibleAccents[i][j]?", accented":""));
    }));
    el("undo").disabled = running || !previous;
  }
  function restore() {
    let data;
    try { data = JSON.parse(localStorage.getItem(key())); } catch {}
    rows = patternRows(data?.rows,1) ? data.rows : empty();
    accents = patternRows(data?.accents,1) ?
      data.accents.map((row,i)=>row.map((on,j)=>on && rows[i][j])) : empty();
    swing.value = Number.isInteger(data?.swing) && data.swing>=50 && data.swing<=75 ? data.swing : 50;
    showSwing();
    accent.setAttribute("aria-pressed","false");
    previous = null;
    clock.value = ["A","B","C"].includes(data?.clock) ? data.clock : "";
    grid.value = ["beat","now"].includes(data?.grid) ? data.grid : "bar";
    bars.value = ["2","4"].includes(data?.bars) ? data.bars : "1";
    note.textContent = message;
    paint();
  }
  function change(next,nextAccents=empty()) {
    previous = {rows,accents};
    rows = next;
    accents = nextAccents;
    paint();
    save();
  }
  function mark(next) {
    if (column===next) return;
    for (const row of [headers,...cells]) {
      row[column]?.removeAttribute("data-current");
      row[next]?.setAttribute("data-current","");
    }
    column = next;
  }
  let editing;
  function state(on,linked=false) {
    if (linked && on) {
      editing = {slot:slot.value,swing:swing.value,bars:bars.value};
      bars.value = "1";
    } else if (!on && editing) {
      slot.value = editing.slot;
      swing.value = editing.swing;
      bars.value = editing.bars;
      editing = null;
    }
    running = on;
    drawChain();
    for (const control of controls) control.disabled = on;
    el("undo").disabled = on || !previous;
    play.textContent = on ? (linked ? "■ Stop chain" : "■ Stop pattern") : "▶ Play pattern";
    quick.textContent = on ? "■" : "▶";
    quick.title = on ? (linked ? "Stop chain" : "Stop pattern") : "Play pattern "+slot.value;
    quick.setAttribute("aria-label",quick.title);
    for (const button of [play,quick]) button.toggleAttribute("data-running",on);
    if (!on) {
      clearInterval(timer);
      paint();
      showSwing();
      position.textContent = "";
      mark(-1);
    }
  }
  async function toggle(linked=false) {
    const id = ++serial;
    if (running) {
      bank.stopPattern();
      state(false);
      return announce("Pattern stopped.");
    }
    const namesToPlay = linked ? chain : [slot.value];
    const patterns = namesToPlay.map(readBar);
    for (const [index,pattern] of patterns.entries()) {
      if (!pattern.rows.some(row=>row.includes(true))) return announce("Add steps to pattern "+namesToPlay[index]+" in Sequencer.");
      const missing = pattern.rows.findIndex((row,i)=>row.includes(true) && slots[i].play.disabled);
      if (missing>=0) return announce("Assign a sample to pad "+(missing+1)+" in Recordings first.");
    }
    state(true,linked);
    try {
      const plan = linked ? await bank.chain(patterns,{grid:grid.value,reference:clock.value}) :
        await bank.sequence(rows,{accents,swing:swing.valueAsNumber,grid:grid.value,reference:clock.value,bars:Number(bars.value)});
      if (id!==serial) return;
      if (!plan) {
        state(false);
        return announce("Play a deck with BPM and check the selected clock.");
      }
      const context = getAudio().context;
      let current = -1;
      announce((linked ? "Chain "+chain.join(" → ") : "Pattern "+slot.value)+" · Deck "+plan.deck.letter+" · "+plan.bpm.toFixed(1)+" BPM");
      function tick() {
        if (!bank.playing(plan.pattern)) {
          state(false);
          return announce("Pattern ended.");
        }
        const step = sampleStepAt(plan,context.currentTime);
        mark(step<0 ? -1 : step%16);
        const bar = Math.floor(step/16);
        if (linked && bar>=0 && bar!==current) {
          order.children[current]?.removeAttribute("data-bar");
          current = bar;
          order.children[bar].setAttribute("data-bar","");
          paint(patterns[bar].rows,patterns[bar].accents);
          slot.value = chain[bar];
          swing.value = patterns[bar].swing;
          showSwing();
        }
        const text = step<0 ? "Queued" : (linked ? chain[bar]+" · " : "")+"Bar "+(1+bar)+" / "+(plan.hits/16)+" · Step "+(1+step%16);
        if (position.textContent!==text) position.textContent=text;
      }
      timer = setInterval(tick,25);
      tick();
    } catch {
      if (id!==serial) return;
      bank.stopPattern();
      state(false);
      announce("Could not play the pattern.");
    }
  }

  const board = el("steps");
  board.append(document.createElement("span"));
  for (let j=0;j<16;j++) {
    const head = document.createElement("small");
    head.textContent = j+1;
    headers.push(head);
    board.append(head);
  }
  for (let i=0;i<4;i++) {
    const label = document.createElement("span");
    board.append(label);
    labels.push(label);
    const row = [];
    cells.push(row);
    for (let j=0;j<16;j++) {
      const cell = document.createElement("button");
      cell.dataset.lane = i;
      if (j%4===0) cell.dataset.beat = "";
      cell.setAttribute("aria-label","Pad "+(i+1)+", step "+(j+1));
      cell.onclick = event=>{
        const next = rows.map(r=>r.slice()), emphasis = accents.map(r=>r.slice());
        if (event.shiftKey || accent.getAttribute("aria-pressed")==="true") {
          next[i][j] = true;
          emphasis[i][j] = !emphasis[i][j];
        } else {
          next[i][j] = !next[i][j];
          emphasis[i][j] = false;
        }
        change(next,emphasis);
      };
      row.push(cell);
      controls.push(cell);
      board.append(cell);
    }
  }
  swing.oninput = showSwing;
  swing.onchange = ()=>{ showSwing(); save(); };
  el("straight").onclick = ()=>{ swing.value=50; swing.onchange(); };
  accent.onclick = ()=>{
    accent.setAttribute("aria-pressed",String(accent.getAttribute("aria-pressed")!=="true"));
    guidance();
  };
  for (const input of [clock,grid,bars]) input.onchange = save;
  slot.onchange = ()=>{restore();save();state(false);};
  el("clear").onclick = ()=>change(empty());
  el("undo").onclick = ()=>{ ({rows,accents}=previous); previous=null; paint(); save(); };
  el("open").onclick = ()=>{
    labels.forEach((label,i)=>label.title=label.textContent=!slots[i].play.disabled && slots[i].saved ?
      (i+1)+" · "+slots[i].saved.label : (i+1)+" · Empty");
    dialog.showModal();
  };
  el("close").onclick = ()=>dialog.close();
  quick.onclick = play.onclick = ()=>toggle();
  chainPlay.onclick = ()=>toggle(true);
  try {
    const last = localStorage.getItem("dj.sequence.slot");
    if (["A","B","C","D"].includes(last)) slot.value=last;
  } catch {}
  restore();
  state(false);
}
