"use strict";

function midiMessage(bytes) {
  if (bytes.length!==3) return null;
  const [status,number,value] = bytes;
  const mode = status >> 4;
  const channel = 1+(status & 15);
  if (![8,9,11].includes(mode) || number>127 || value>127) return null;
  const type = mode===11 ? "CC" : "Note";
  return {key:channel+" "+type+" "+number, type, value:mode===8 ? 0 : value};
}
if (typeof module!=="undefined") module.exports={midiMessage};

function installMidi(decks) {
  const $=id=>document.getElementById(id);
  const panel=$("gear-panel"), input=$("midi-input"), action=$("midi-action");
  const note=text=>{ $("midi-note").textContent=text; };
  const targets=new Map();
  const buttons=new Set();
  let access, device, learning, bindings=new Map();
  const add=(name,element,kind="button")=>{
    targets.set(name,{element,kind});
    action.add(new Option(name,name));
  };
  add("Master volume",$("master-volume"),"range");
  add("Crossfader",$("crossfade"),"range");
  for (const deck of decks) {
    const prefix=deck.letter+" · ";
    for(const [key,label] of Object.entries({play:"Play / pause",cue:"Cue",loop:"Loop",beat:"Set beat",
      beatLoop:"Repeat",monitor:"Headphones",bassCut:"Bass cut",fxReset:"Reset FX"})) add(prefix+label,deck.ui[key]);
    for(const [key,label] of Object.entries({level:"Level",tempo:"Tempo",low:"Low",mid:"Mid",high:"High",fxAmount:"FX amount"}))
      add(prefix+label,deck.ui[key],"range");
    [...deck.ui.hotCues.children].forEach((pad,i)=>add(prefix+"Hot cue "+(i+1),pad));
    for(const fx of deck.ui.fxPanel.querySelectorAll("[data-effect]")) add(prefix+fx.dataset.effect,fx);
    add(prefix+"Jog ±1",deck.ui.seek,"jog");
  }
  function render() {
    $("midi-learn").disabled = !device;
    $("midi-learn").textContent=learning ? "Cancel learn" : "Learn";
    action.disabled=!!learning;
    const rows=$("midi-bindings");
    rows.replaceChildren();
    for(const [key,name] of bindings) {
      const row=document.createElement("div");
      row.className="gear-row";
      const title=document.createElement("span");
      title.textContent="Ch "+key+" → "+name;
      const remove=document.createElement("button");
      remove.textContent="Remove";
      remove.onclick=()=>{bindings.delete(key); save(); render();};
      row.append(title,remove);
      rows.append(row);
    }
  }
  const storage=()=> "midi.v1."+device.id;
  function save(){
    try { localStorage.setItem(storage(),JSON.stringify([...bindings])); }
    catch { note("Mapping available until disconnect. Storage unavailable."); }
  }
  function message(event) {
    if (!device || event.target!==device) return;
    const msg=midiMessage(event.data);
    if(!msg) return;
    const {key,value,type}=msg;
    if(learning && panel.open) {
      const target=targets.get(learning);
      if(target.kind!=="button" && type!=="CC") return note("Move a CC knob or fader.");
      if(target.kind==="button" && value===0) return;
      for(const [id,name] of bindings) if(name===learning) bindings.delete(id);
      bindings.set(key,learning);
      note("Ch "+key+" → "+learning+". Close the panel to use it.");
      learning=null;
      save();
      render();
      return;
    }
    const target=targets.get(bindings.get(key));
    if (!target) return;
    const {element,kind}=target;
    if (kind==="button" && !value) { buttons.delete(key); return; }
    if (document.querySelector("dialog[open]") || element.closest("[inert]") || element.matches(":disabled")) return;
    if(kind==="button"){
      if(buttons.has(key)) return;
      buttons.add(key);
      element.click();
    } else if(kind==="range"){
      const min=Number(element.min);
      element.value=min+(Number(element.max)-min)*value/127;
      element.dispatchEvent(new Event("input",{bubbles:true}));
    } else if(value===1 || value===127){
      element.value=element.valueAsNumber + (value===1 ? 0.05 : -0.05);
      element.dispatchEvent(new Event("change",{bubbles:true}));
    }
  }
  function disconnect(){
    if(device) {
      device.removeEventListener("midimessage",message);
      device.close().catch(()=>{});
    }
    device=null;
    learning=null;
    buttons.clear();
    bindings.clear();
    input.value="";
    render();
  }
  function refresh(){
    const list=[...access.inputs.values()].filter(port=>port.state==="connected");
    if(device && !list.includes(device)){
      disconnect();
      note("Controller disconnected. Playback continues. Select an input to reconnect.");
    }
    input.replaceChildren(new Option("MIDI off",""),...list.map(port=>new Option(port.name||"Controller",port.id)));
    input.value=device?.id || "";
    input.disabled=!list.length;
  }
  input.onchange=()=>{
    const next=access.inputs.get(input.value);
    disconnect();
    if(!next) return note("MIDI off.");
    device=next;
    input.value=next.id;
    try {
      const saved=new Map(JSON.parse(localStorage.getItem(storage())||"[]"));
      for(const [id,name] of saved) if(targets.has(name)) bindings.set(id,name);
    } catch {}
    device.addEventListener("midimessage",message);
    device.open().catch(()=>{
      if (device===next) {disconnect();note("Could not open controller.");}
    });
    note("Select an action, press Learn, then move a control.");
    render();
  };
  $("midi-connect").onclick=async()=>{
    try {
      if(!access) {
        access=await navigator.requestMIDIAccess({sysex:false});
        access.onstatechange=refresh;
      }
      refresh();
      note(input.disabled ? "No input found. Connect a controller and scan again." : "Choose an input.");
    } catch {note("MIDI unavailable. Check device access and try again.");}
  };
  $("midi-learn").onclick=()=>{
    learning=learning ? null : action.value;
    note(learning ? "Waiting for "+learning+"…" : "Learning cancelled.");
    render();
  };
  panel.addEventListener("close",()=>{learning=null;buttons.clear();render();});
  render();
}
