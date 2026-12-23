// SPDX-License-Identifier: AGPL-3.0-or-later
import {emptyRules,checkRules,kinds,pageIndices} from "./rules.js";
import * as saved from "./vault.js";
const $=id=>document.getElementById(id);
const icons={
 lock:'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3',
 info:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M12 11v6 M12 7v.5',
 arrow:'M4 12h16 M14 6l6 6-6 6',next:'M9 6l6 6-6 6',prev:'M15 6l-6 6 6 6',
 file:'M3 6V4h7l2 3h9v3 M2 10h20l-3 10H4z',
 close:'M6 6l12 12M18 6 6 18',undo:'M9 5 4 10l5 5 M5 10h10a5 5 0 0 1 0 10h-3',
 code:'M7 7l-5 5 5 5M17 7l5 5-5 5M14 4l-4 16',minus:'M5 12h14',plus:'M5 12h14M12 5v14',
 save:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5'
};
for(const e of document.querySelectorAll("i[data-i]")){
  e.outerHTML='<svg width="18" height="18" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+icons[e.dataset.i]+'"/></svg>';
}
let checked=new Set();
let selection=[],output=[],hidden=[];
const range=()=>$("pageMode").value==="custom"?$("pageRange").value:null;
// Navigation uses copy positions in review. Marks and OCR always use original indices.
const originalIndex=()=>final?output[index]:index;
const pageCount=()=>final?output.length:pages.length;
let engine, seq=0, callbacks=new Map(), pages=[], index=0, zoom=0, current=null, areas=[], keep=[], omitted=new Set(), fileBytes, matches=[];
let final=false, preview=false, viewID=0, planID=0, debounce, drag, ready=false, pageURL, width=0;
const show=(id,yes=true)=>$(id).hidden=!yes;
const write=(id,s)=>$(id).textContent=s;
const note=(id,s)=>{write(id,s);show(id,!!s);};
const listen=(id,fn)=>$(id).onclick=fn;
const pop=id=>$(id).showModal();
const toBytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const fmt=n=>n===1?"1 page":n+" pages";
const flags=()=>pages.flatMap((p,i)=>p.warnings.length?[i]:[]);
const keptOn=i=>current?.spots[i].filter(s=>s.kept)||[];
const keptPages=()=>current?.spots.flatMap((_,i)=>keptOn(i).length?[i]:[])||[];
const spotCount=n=>n+(n===1?" detected spot":" detected spots");
const marked=()=>current?.sets.flatMap((a,i)=>a.length?[i]:[])||[];
// Saving is off until the user sets a passphrase. Without storage or encryption
// in this browser, the option does not appear.
let vault=null, docID=null, saving=Promise.resolve(), opening=false;
const store=(()=>{try{return crypto.subtle&&window.localStorage;}catch{return null;}})();
function showVault(){
  const locked=!!store&&!vault&&saved.exists(store);
  show("savedHome",locked||!!vault);show("savedGroup",!!store);
  write("savedHomeInfo",locked?"Unlock it before you open the same PDF again.":"Unlocked in this tab. Open the same PDF to continue.");
  for(const id of ["unlock","unlockHome"])show(id,locked);
  show("remember",!locked&&!vault);show("lock",!!vault);
  show("forget",locked||!!vault);
  if(!vault)write("savedInfo",locked?"There is encrypted work on this device.":"Off. Nothing stays on this device after you close the file.");
  write("closeInfo",vault?"Your rules and boxes stay saved on this device, encrypted. Any review copy will be lost.":
    "Unsaved rules, drawn boxes and any review copy will be lost.");
}
function lockVault(message=""){vault=null;showVault();note("savedError",message);}
function currentWork(){
  const rules=getRules();
  const work={rules,keep,range:range(),omitted:[...omitted],ocr:pages.some(p=>p.words!==undefined)};
  const used=rules.terms.length||rules.patterns.length||areas.length||keep.length||omitted.size||work.range!==null;
  return used?JSON.parse(JSON.stringify(work)):null;
}
function saveWork(){
  if(!vault||!docID||opening||!pages.length)return;
  let work;
  try{work=currentWork();}catch{return;} // Keep the last valid rules.
  const token=vault,id=docID;
  saving=saving.then(async()=>{
    if(vault!==token)return;
    try{
      await token.put(id,work);
      if(vault===token&&docID===id)write("savedInfo","Saved on this device, encrypted, at "+new Date().toLocaleTimeString([],{hour:"numeric",minute:"2-digit"})+".");
    }catch(err){if(vault===token)lockVault("Saving stopped. "+err.message);}
  });
}
function applyWork(work){
  const rules=checkRules(work.rules,pages.length);
  omitted=new Set(work.omitted);
  $("pageMode").value=work.range===null?"all":"custom";$("pageRange").value=work.range??"";
  updateSelection();setRules(rules);
  keep=work.keep;
  note("restored","Your saved work on this file is back."+(work.ocr?" Run OCR again on scanned pages.":""));
}
async function savedWork(){
  if(!vault||!docID)return null;
  try{return await vault.get(docID);}
  catch(err){lockVault("Saving stopped. "+err.message);return null;}
}
function askPassphrase(create){
  $("vaultDialog").dataset.mode=create?"create":"unlock";
  write("vaultTitle",create?"Remember my work on this device":"Unlock saved work");
  write("vaultStart",create?"Turn on saving":"Unlock");
  show("vaultNew",create);show("vaultRepeat",create);note("vaultError","");
  $("passphrase").value="";$("passphrase2").value="";
  pop("vaultDialog");$("passphrase").focus();
}
async function openVault(){
  const create=$("vaultDialog").dataset.mode==="create", phrase=$("passphrase").value;
  if(create&&phrase.length<saved.MIN_LENGTH)return note("vaultError","Use at least "+saved.MIN_LENGTH+" characters.");
  if(create&&phrase!==$("passphrase2").value)return note("vaultError","The two passphrases are different.");
  $("vaultStart").disabled=true;
  try{
    const next=await (create?saved.create:saved.unlock)(store,phrase);
    if(!$("vaultDialog").open){if(create)saved.forget(store);return showVault();} // Cancelled meanwhile.
    vault=next;
    $("vaultDialog").close();note("savedError","");showVault();
    write("savedInfo","On. Your work on this file is saved as you go.");
    if(!pages.length||final)return;
    const id=docID, work=await savedWork();
    if(id!==docID||!pages.length)return;
    let mine=true;try{mine=!!currentWork();}catch{}
    if(work&&(!mine||confirm("Replace the rules and boxes on screen with your saved work on this file? Cancel keeps what is on screen and saves that instead.")))applyWork(work);
    else saveWork();
  }catch(err){note("vaultError",err.message);}
  finally{$("vaultStart").disabled=false;}
}
function fatal(msg){
  $("busy").close();write("message",msg);if(!$("errorDialog").open)pop("errorDialog");
}
function closeFile(){
  if(engine)engine.terminate();
  engine=null;callbacks.clear(); clearTimeout(debounce);viewID++;planID++;
  pages=[];areas=[];keep=[];omitted.clear();index=0;zoom=0;final=false;preview=false;fileBytes=null;current=null;ready=false;drag=null;matches=[];
  docID=null;opening=false;
  selection=[];output=[];hidden=[];checked.clear();$("pageMode").value="all";$("pageRange").value="";
  for(const id of ["rangeStatus","included","totals","confirmNote","found","resultInfo","checkSummary","keptTotal","keptReview","keptInfo"])write(id,"");
  $("keptList").replaceChildren();
  $("paper").removeAttribute("src");$("boxes").replaceChildren();
  if(pageURL)URL.revokeObjectURL(pageURL);
  for(const id of ["file","terms","test","source","jsonFile"])$(id).value="";
  for(const id of ["ocrInfo","ocrText","summary","filename","layer","status","message","noText","noMatch","jsonError","planError","warning"])write(id,"");
  note("restored","");note("savedError","");showVault();
  document.querySelectorAll('input[type="checkbox"]').forEach(c=>c.checked=false);
  document.querySelectorAll('dialog[open]').forEach(d=>d.close());
  show("home");show("editor",false);show("close",false);show("sheet",false);
}
function progress(stage,n,total){
  write("progressLabel",stage);write("progressCount",n?"Page "+n+" of "+total:"Starting the local PDF engine…");
  if(n){$("progress").max=total;$("progress").value=n;}else $("progress").removeAttribute("value");
  if(!$("busy").open)pop("busy");
}
function startWorker(){
  const url=URL.createObjectURL(new Blob([atob($("engine").textContent)],{type:"text/javascript"}));
  engine=new Worker(url);
  engine.onmessage=({data})=>{
    URL.revokeObjectURL(url);
    if(data.bootFailed){closeFile();fatal("This browser could not start the local engine. Use a current version of Edge or Chrome.");return;}
    if(data.stage){progress(data.stage,data.n,data.total);return;}
    const pending=callbacks.get(data.id);if(!pending)return;
    callbacks.delete(data.id);
    if(data.error)pending.reject(new Error(data.error));else pending.resolve(data.value);
  };
  engine.onerror=()=>{URL.revokeObjectURL(url);closeFile();fatal("The local PDF engine stopped. Reopen the HTML in a current version of Edge or Chrome and try again.");};
}
function call(op,arg,transfer=[]){
  const id=++seq;
  return new Promise((resolve,reject)=>{
    callbacks.set(id,{resolve,reject});engine.postMessage({op,id,arg},transfer);
  });
}
async function openFile(file){
  if(engine)return;
  if(file&&file.size>200*1024*1024)return fatal("Choose a PDF smaller than 200 MB.");
  try{
    progress("Opening PDF");
    startWorker();
    const token=engine;
    const data=file?await file.arrayBuffer():toBytes($("demoData").textContent).buffer;
    if(engine!==token)return;
    const id=store?Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",data)),b=>b.toString(16).padStart(2,"0")).join(""):null;
    if(engine!==token)return;
    opening=true;docID=id;
    pages=await call("open",data,[data]);
    const work=await savedWork();
    if(engine!==token)return;
    $("busy").close();
    write("filename",file?file.name:"Practice document.pdf");
    show("home",false);show("editor");show("close");setStage(false);
    updateSelection();
    const rules=emptyRules();
    if(!file){rules.patterns=["email"];rules.terms=["Casey Reed"];}
    if(work)applyWork(work);else setRules(rules);
    opening=false;showVault();
    if(vault)write("savedInfo","On. Your work on this file is saved as you go.");
    await drawPage(true);
  }catch(err){closeFile();fatal(err.message);}
}
function updatePrepare(){
  $("prepare").disabled=!selection.length||!current||current.placeholder||(!current.total&&range()===null);
}
function updateSelection(){
  show("customPages",range()!==null);
  try{
    selection=pageIndices(range(),pages.length);
    write("rangeStatus",selection.length+" of "+fmt(pages.length)+" included");
  }catch(err){
    selection=[];write("rangeStatus",err.message);
  }
  $("rangeStatus").classList.toggle("alert",!selection.length);
  $("pageRange").setAttribute("aria-invalid",String(!selection.length));
  updatePrepare();updateOCR();drawBoxes();
}
$("pageMode").onchange=()=>{
  updateSelection();saveWork();
  if(range()!==null)$("pageRange").focus();
};
$("pageRange").oninput=()=>{updateSelection();saveWork();};
function scopes(){
  const all=pages.flatMap((p,i)=>p.words===undefined?[i]:[]);
  const scans=all.filter(i=>pages[i].chars<20||pages[i].warnings.includes("Invisible text or OCR"));
  const selected=range()===null?[]:selection.filter(i=>pages[i].words===undefined);
  return {selected,scans,all,one:all.includes(index)?[index]:[]};
}
function updateOCR(){
  const {all,scans}=scopes(),done=pages.length-all.length;
  const n=flags().length;
  write("scanInfo",n?fmt(n)+" to inspect visually, including any OCR pages.":"Check every page visually for missed details.");
  $("flagged").disabled=!n;$("flagged").querySelector("span").textContent=n;
  $("ocr").disabled=!all.length;
  write("ocr",scans.length?"Run English OCR":done&&!all.length?"OCR complete":"English OCR");
  write("ocrInfo",scans.length?"Possible scans on "+fmt(scans.length)+". Run OCR before applying text rules.":
    done?"English OCR applied to "+fmt(done)+". Dotted boxes show words it was unsure of. Verify every page.":"Use OCR for text in scanned images.");
  show("readOcr",pages[index].words!==undefined);
}
listen("ocr",()=>{
  const options=$("ocrScope");
  options.replaceChildren();
  const labels={selected:"Selected pages still to recognise",scans:"Possible scans",one:"Current page",all:"All remaining pages"};
  for(const [key,list] of Object.entries(scopes())){
    if(list.length) options.add(new Option(labels[key]+" ("+list.length+")",key));
  }
  pop("ocrDialog");
});
listen("startOcr",async()=>{
  const targets=scopes()[$("ocrScope").value];
  $("ocrDialog").close();
  clearTimeout(debounce);planID++;viewID++;
  progress("Starting English OCR");
  try{
    pages=await call("scan",targets);
    keep=keep.filter(k=>!targets.includes(k.page-1));
    $("busy").close();
    setPreview(false);updateOCR();refresh();await drawPage(true);
  }catch(err){
    closeFile();
    fatal("OCR stopped. No copy was saved. Try fewer pages or a smaller file. "+err.message);
  }
});
listen("readOcr",async()=>{
  const page=index;
  const text=await call("ocrText",page);
  if(page!==index||final)return;
  write("ocrTitle","OCR before redaction · page "+(page+1));
  write("ocrText",text||"No text found. Inspect the image and mark it manually.");
  pop("textDialog");$("ocrText").scrollTop=0;
});
$("textDialog").onclose=()=>write("ocrText","");
function setStage(isFinal){
  final=isFinal;checked.clear();
  write("pageCount","/ "+pageCount());
  for(const id of ["editPanel","prepare","mode"])show(id,!isFinal);
  for(const id of ["finalPanel","saveControls","outTag"])show(id,isFinal);
  $("approved").checked=false;$("save").disabled=true;
  $("test").value="";show("match",false);write("found","Checks the new text layer across all pages.");
  $(isFinal?"finalPanel":"editPanel").scrollTop=0;
  setPreview(false);
}
function getRules(){
  return checkRules({version:1,terms:$("terms").value.split("\n").map(t=>t.trim()).filter(Boolean),
    patterns:kinds.filter(k=>$(k).checked),areas},pages.length);
}
function setRules(rules){
  areas=rules.areas;keep=[];
  $("terms").value=rules.terms.join("\n");
  for(const k of kinds)$(k).checked=rules.patterns.includes(k);
  $("repeat").checked=false;
  refresh();
}
function refresh(wait=0){
  const token=++planID;
  clearTimeout(debounce);
  current=null;show("planError",false);show("noMatch",false);
  $("prepare").disabled=true;$("marked").disabled=true;
  write("summary","Finding matches…");
  $("boxes").replaceChildren();
  debounce=setTimeout(async()=>{
    try{
      const rules=getRules(), data=await call("plan",{...rules,keep});
      if(token!==planID)return;
      current=data;
      write("summary",data.total?(data.total+(data.total===1?" mark on ":" marks on ")+marked().length+" of "+fmt(pages.length)+" in the original."):"Add rules, draw on the page or choose Custom to extract pages.");
      for(const k of kinds)write("n"+k,$(k).checked?data.counts[k]:"");
      const miss=data.terms.flatMap((n,i)=>n?[]:[i+1]);
      const placeholder=rules.terms.some(t=>/REPLACE_/i.test(t));
      note("noMatch",placeholder?"Replace placeholder terms with local values before continuing.":
        miss.length?"No matches for term numbers "+miss.join(", ")+". Check spelling, images and text variants.":"");
      write("narea","("+areas.length+")"); $("undo").disabled=!areas.length;
      $("marked").querySelector("span").textContent=marked().length;
      $("marked").disabled=!data.total;
      const count=pages.reduce((n,_,i)=>n+keptOn(i).length,0);
      show("keptGroup",!!count);
      write("keptInfo",count?spotCount(count)+" will stay readable in the copy.":"");
      $("kept").querySelector("span").textContent=keptPages().length;
      current.placeholder=placeholder;
      updatePrepare();
      drawBoxes();
      saveWork();
    }catch(err){if(token===planID){note("planError",err.message);write("summary","Check the rules below.");}}
  },wait);
}
function setPreview(b){
  preview=b;
  $("marks").setAttribute("aria-pressed",String(!b));$("black").setAttribute("aria-pressed",String(b));
  $("boxes").classList.toggle("preview",b);
  if(pages.length)drawBoxes();
}
function place(el,b,w=1,h=1){
  Object.assign(el.style,{left:100*b[0]/w+"%",top:100*b[1]/h+"%",width:100*(b[2]-b[0])/w+"%",height:100*(b[3]-b[1])/h+"%"});
}
function drawBoxes(){
  const boxes=$("boxes");boxes.replaceChildren();drag=null;
  if(!pages.length)return;
  const source=originalIndex();
  const {w,h,warnings}=pages[source];
  const list=current?.sets[source]||[];
  if(!final)for(const box of pages[source].doubts||[]){
    const el=document.createElement("div");el.className="doubt";place(el,box,w,h);boxes.append(el);
  }
  // Kept spots go below the marks, so a mark in the same place stays on top.
  if(!final&&current)current.spots[source].forEach((s,n)=>{
    if(s.kept)for(const box of s.boxes){
      const el=document.createElement("div");place(el,box,w,h);
      el.className="kept";el.title="Kept visible. Click to redact it again";el.dataset.spot=String(n);
      boxes.append(el);
    }
  });
  if(!final)for(const {box,id,spot} of list){
    const el=document.createElement("div");place(el,box,w,h);
    if(id>=0){
      el.className="manual";el.title=areas[id].page==="all"?"Remove from every page":"Remove this box";
      el.dataset.id=String(id);
    }else{el.title="Detected. Click to keep this spot visible";el.dataset.spot=String(spot);}
    boxes.append(el);
  }
  const shown=final?0:keptOn(source).length;
  const tip=final?"Review the image and the search text for this page.":preview?"Preview only. Switch to Marks to draw.":"Drag to mark an area.";
  const label=range()===null?"":final?"  ·  Original page "+(source+1):
    !selection.length?"  ·  Check page selection":selection.includes(source)?"  ·  Included":"  ·  Excluded";
  write("status","Page "+(index+1)+label+"  ·  "+list.length+(list.length===1?" mark":" marks")+(shown?"  ·  "+shown+" kept visible":"")+"  ·  "+tip);
  $("skip").checked=omitted.has(source);
  show("readOcr",!final && pages[source].words!==undefined);
  if(final)reviewState();
  note("warning",final?[!($("layer").dataset.has==="yes")?"No searchable text on this page.":"",
    hidden.includes(index+1)?"Hidden or overlapping text left out. Compare this page with the original.":""].filter(Boolean).join(" "):
    (warnings.length?warnings.join(" · ")+". Inspect this page manually.":""));
  show("boxes",!final);
}
async function drawPage(reset=false){
  if(!pages.length)return;
  const token=++viewID;
  const {w,h}=pages[originalIndex()];
  const vp=$("viewport");
  const fit=Math.min(vp.clientWidth-38,880);
  width=Math.max(120,zoom?Math.round(w*zoom):fit);
  $("page").value=index+1;$("prev").disabled=index===0;$("next").disabled=index===pageCount()-1;
  write("fit",zoom?Math.round(100*zoom)+"%":"Fit width");
  $("plus").disabled=zoom>=3.5;$("minus").disabled=!!zoom&&zoom<=0.4;
  const sheet=$("sheet");
  ready=false;sheet.style.visibility="hidden";show("sheet");
  sheet.style.width=width+"px";sheet.style.height=(width*h/w)+"px";
  if(reset){vp.scrollTop=0;vp.scrollLeft=0;}
  write("status","Loading page "+(index+1)+"…");
  if(final){$("reviewed").disabled=true;write("layer","Loading…");$("save").disabled=true;}
  const scale=Math.max(1,Math.min(4,width/w*Math.max(1.5,devicePixelRatio)));
  try{
    const {png,text}=await call("view",{index,scale,final});
    if(token!==viewID)return;
    if(pageURL)URL.revokeObjectURL(pageURL);
    pageURL=URL.createObjectURL(new Blob([png],{type:"image/png"}));
    $("paper").src=pageURL;
    await $("paper").decode();
    if(token!==viewID)return;
    if(final){
      write("layer",text||"No search text on this page.");$("layer").scrollTop=0;
      $("layer").dataset.has=text?"yes":"no";
      $("save").disabled=!$("approved").checked;
    }
    drawBoxes();
    sheet.style.visibility="visible";ready=true;if(final)reviewState();
  }catch(err){if(token===viewID){write("status","Page could not be displayed.");fatal(err.message);}}
}
function gotoPage(n){
  if(!pages.length)return;
  index=Math.max(0,Math.min(pageCount()-1,Number.isInteger(n)?n:index));
  drawPage(true);
}
function jump(list){
  if(!list.length)return;
  gotoPage(list.find(i=>i>index)??list[0]);
}
function changeZoom(factor){
  zoom=factor?Math.max(.4,Math.min(3.5,factor*width/pages[originalIndex()].w)):0;
  drawPage();
}
function point(e){
  const box=$("boxes").getBoundingClientRect();
  const bound=v=>Math.min(1,Math.max(0,v));
  return [bound((e.clientX-box.left)/box.width),bound((e.clientY-box.top)/box.height)];
}
function rect(e){
  const [x,y]=point(e),[a,b]=drag.start;
  return [Math.min(x,a),Math.min(y,b),Math.max(x,a),Math.max(y,b)];
}
function toggleSpot({start,end,text,kept}){
  keep=keep.filter(k=>k.page!==index+1||k.start!==start||k.end!==end);
  if(!kept)keep.push({page:index+1,start,end,text});
}
$("boxes").onpointerdown=e=>{
  if(e.button!==0||preview||final||!ready||!current||drag)return;
  const {id:target,spot}=e.target.dataset;
  const el=document.createElement("div");el.className="manual";el.style.pointerEvents="none";
  drag={start:point(e),el,target,spot};
  $("boxes").setPointerCapture(e.pointerId);
  $("boxes").append(el);
};
$("boxes").onpointermove=e=>{if(drag)place(drag.el,rect(e));};
$("boxes").onpointercancel=()=>{drag?.el.remove();drag=null;};
$("boxes").onpointerup=e=>{
  if(!drag)return;
  const box=rect(e),{el,target,spot}=drag;el.remove();drag=null;
  if((box[2]-box[0])*width>3&&(box[3]-box[1])*$("sheet").clientHeight>3){
    areas.push({page:$("repeat").checked?"all":index+1,box});
  }else if(target!==undefined){
    if(areas[target].page==="all"&&!confirm("Remove this box from every page?"))return;
    areas.splice(Number(target),1);
  }else if(spot!==undefined)toggleSpot(current.spots[index][spot]);
  else return;
  refresh();
};
function download(data,type,name){
  const url=URL.createObjectURL(new Blob([data],{type}));
  const a=document.createElement("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function reviewState(){
  $("reviewed").checked=checked.has(index);
  $("reviewed").disabled=!ready;
  $("unreviewed").disabled=checked.size===output.length;
  write("reviewStatus",checked.size+" of "+output.length+" checked");
}
listen("reviewed",()=>{
  if($("reviewed").checked)checked.add(index);else checked.delete(index);
  reviewState();
});
listen("unreviewed",()=>jump(output.flatMap((_,i)=>checked.has(i)?[]:[i])));
function readRules(){
  let obj;
  try{obj=JSON.parse($("source").value);}
  catch{throw new Error("Invalid JSON. Use a single object without code fences or comments.");}
  const parsed=checkRules(obj,pages.length);
  const tokens=$("source").value.match(/"(?:[^"\\]|\\.)*"\s*:?/g)||[];
  if(tokens.filter(s=>s.endsWith(":")).length!==4+2*parsed.areas.length)
    throw new Error("Duplicate keys detected. Provide exactly one value per field.");
  return parsed;
}
function fromJSON(save){
  try {
    const r=readRules();
    if(save)download(JSON.stringify(r,null,2),"application/json","private-rules.json");
    else{setRules(r);setPreview(false);$("rulesDialog").close();}
    note("jsonError","");
  }catch(err){note("jsonError",err.message);}
}
function promptAgent(){write("copy","Copy prompt");pop("promptDialog");}
listen("json",()=>{
  try{
    $("source").value=JSON.stringify(getRules(),null,2);
    show("jsonError",false);pop("rulesDialog");
  }catch(e){fatal(e.message);}
});
listen("load",()=>$("jsonFile").click());
$("jsonFile").onchange=async()=>{
  const f=$("jsonFile").files[0];if(!f)return;
  $("jsonFile").value="";
  if(f.size>1e6)return note("jsonError","Rules file exceeds 1 MB.");
  try{$("source").value=await f.text();note("jsonError","");}
  catch{note("jsonError","This rules file could not be read.");}
};
listen("apply",()=>fromJSON(false));listen("export",()=>fromJSON(true));
for(const id of ["howTo","guidePrompt","agent"])listen(id,promptAgent);
listen("copy",async()=>{
  try{await navigator.clipboard.writeText($("prompt").value);write("copy","Copied");}
  catch{$("prompt").select();write("copy","Press Ctrl+C");}
});
listen("help",()=>pop("guide"));
listen("close",()=>pop("closeDialog"));
listen("discard",closeFile);listen("cancel",closeFile);
$("busy").oncancel=e=>e.preventDefault();
for(const b of document.querySelectorAll("[data-x]"))b.onclick=()=>b.closest("dialog").close();
listen("choose",()=>$("file").click());
$("file").onchange=()=>{if($("file").files[0])openFile($("file").files[0]);};
listen("sample",()=>openFile());
document.ondragover=e=>{e.preventDefault();if(!engine)document.body.classList.add("drag");};
document.ondragleave=()=>document.body.classList.remove("drag");
document.ondrop=e=>{
  if(e.dataTransfer.files.length||!["TEXTAREA","INPUT"].includes(e.target.tagName))e.preventDefault();
  document.body.classList.remove("drag");
  if(!engine && !document.querySelector("dialog[open]") && e.dataTransfer.files[0])openFile(e.dataTransfer.files[0]);
};
$("terms").oninput=()=>refresh(260);
for(const k of kinds)$(k).onchange=()=>refresh();
listen("undo",()=>{areas.pop();refresh();});
listen("marked",()=>jump(marked()));listen("kept",()=>jump(keptPages()));
listen("coverAll",()=>{keep=[];refresh();});
listen("flagged",()=>jump(flags()));
listen("marks",()=>setPreview(false));listen("black",()=>setPreview(true));
$("skip").onchange=()=>{if($("skip").checked)omitted.add(index);else omitted.delete(index);saveWork();};
listen("prev",()=>gotoPage(index-1));listen("next",()=>gotoPage(index+1));
listen("plus",()=>changeZoom(1.22));listen("minus",()=>changeZoom(1/1.22));listen("fit",()=>changeZoom(0));
$("page").onchange=()=>gotoPage(Number($("page").value)-1);
$("page").onkeydown=e=>{if(e.key==="Enter")$("page").blur();};
document.onkeydown=e=>{
  if(!engine||document.querySelector("dialog[open]")||["INPUT","TEXTAREA","SELECT"].includes(e.target.tagName))return;
  if(e.key==="ArrowLeft"||e.key==="ArrowRight"){
    e.preventDefault();gotoPage(index+(e.key==="ArrowLeft"?-1:1));
  }
};
let resizeTimer;
window.onresize=()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>{if(!zoom&&pages.length&&!$("busy").open)drawPage();},160);};
const keptCount=()=>selection.reduce((sum,i)=>sum+keptOn(i).length,0);
const markCount=()=>selection.reduce((sum,i)=>sum+current.sets[i].length,0);
listen("prepare",()=>{
  if($("prepare").disabled)return;
  const marks=markCount();
  write("totals",fmt(selection.length)+" in the copy · "+marks+(marks===1?" redaction":" redactions"));
  note("included",range()===null?"":"Original pages included in order — "+selection.map(i=>i+1).join(", "));
  const notes=[];
  const warnings=selection.filter(i=>pages[i].warnings.length).length;
  const skips=selection.filter(i=>omitted.has(i)).length;
  const terms=new Set(selection.flatMap(i=>current.termPages[i]));
  if(scopes().scans.some(i=>selection.includes(i)))notes.push("Some possible scans have not been recognised. Consider running English OCR.");
  if(warnings)notes.push("Visually inspect "+fmt(warnings)+" with warnings.");
  if(skips)notes.push("Search text omitted by request on "+fmt(skips)+".");
  if(terms.size<current.terms.length)notes.push("Some terms had no matches on the included pages.");
  note("confirmNote",notes.join(" "));
  show("unmarkedNotice",!marks);
  const count=keptCount();
  show("keptNotice",!!count);
  write("keptTotal",count?spotCount(count)+" will stay readable:":"");
  $("keptList").replaceChildren(...selection.flatMap(i=>keptOn(i).map(({text})=>{
    const li=document.createElement("li");li.textContent="Page "+(i+1)+": "+text.replace(/\s+/gu," ");return li;
  })));
  $("allowUnmarked").checked=false;$("allowKept").checked=false;updateBuild();
  pop("confirm");
});
function updateBuild(){
  $("build").disabled=!markCount()&&!$("allowUnmarked").checked||!!keptCount()&&!$("allowKept").checked;
}
$("allowUnmarked").onchange=updateBuild;$("allowKept").onchange=updateBuild;
listen("build",async()=>{
  $("confirm").close();
  progress("Starting review copy");
  try{
    const {bytes,noText,hidden:covered,selected}=await call("build",{dpi:Number($("dpi").value),omit:[...omitted],
      range:range(),allowUnmarked:$("allowUnmarked").checked,allowKept:$("allowKept").checked?keptCount():0});
    fileBytes=bytes;output=selected;hidden=covered;index=0;
    write("resultInfo",fmt(output.length)+" · "+(bytes.length/1048576).toFixed(2)+" MB · "+(output.length-noText.length)+" with search text");
    const visible=output.flatMap((i,n)=>keptOn(i).length?[n+1]:[]),count=keptCount();
    note("keptReview",count?"You kept "+spotCount(count)+" readable on "+(visible.length===1?"page ":"pages ")+visible.join(", ")+".":"");
    write("checkSummary",markCount()?"Black pixels checked. "+(count?"Apart from the spots you kept, no":"No")+" selected text rules matched the rebuilt text. Review images and text for missed details.":
      "No redactions applied. Check that everything on these pages can be shared.");
    note("noText",[noText.length?"No search text on pages "+noText.join(", ")+". Review those images closely.":"",
      hidden.length?"Hidden or overlapping text was left out of the search text on pages "+hidden.join(", ")+".":""].filter(Boolean).join(" "));
    setStage(true);
    $("busy").close();
    gotoPage(0);
  }catch(err){fatal(err.message);}
});
let queryToken=0;
$("test").oninput=async()=>{
  const term=$("test").value.trim(),n=++queryToken;
  matches=[];show("match",false);
  if(!term)return write("found","Checks the new text layer across all pages.");
  const list=await call("search",term);
  if(n!==queryToken||!final)return;
  matches=list.map(v=>v-1);show("match",!!matches.length);
  write("found",matches.length?"Found on pages "+list.join(", "):"No literal match in searchable text. Check images and spelling variants.");
};
listen("match",()=>jump(matches));
listen("back",()=>{
  index=originalIndex();output=[];fileBytes=null;call("discard");setStage(false);write("layer","");drawPage();
});
$("approved").onchange=()=>{$("save").disabled=!ready||!$("approved").checked;};
listen("save",()=>{
  if(final&&fileBytes&&ready&&$("approved").checked)download(fileBytes,"application/pdf",markCount()?"redacted-copy.pdf":"selected-pages.pdf");
});
listen("remember",()=>askPassphrase(true));
listen("unlock",()=>askPassphrase(false));listen("unlockHome",()=>askPassphrase(false));
listen("vaultStart",openVault);
for(const id of ["passphrase","passphrase2"])$(id).onkeydown=e=>{if(e.key==="Enter"&&!$("vaultStart").disabled)openVault();};
$("vaultDialog").onclose=()=>{$("passphrase").value="";$("passphrase2").value="";};
listen("lock",()=>lockVault());
listen("forget",()=>pop("forgetDialog"));listen("forgetHome",()=>pop("forgetDialog"));
listen("forgetAll",()=>{saved.forget(store);$("forgetDialog").close();lockVault();});
window.addEventListener("storage",()=>{if(vault&&!saved.exists(store))lockVault("Saved work was removed in another tab.");else showVault();});
window.addEventListener("pagehide",()=>{vault=null;closeFile();});
showVault();
// The same file serves as the website and the download. Only a website visitor
// needs a way to test the offline claim and a copy to keep.
if(location.protocol!=="file:"){
  write("proof","Check it yourself: disconnect from the internet now, then open your file.");
  show("offlineCopy");
}
const connection=()=>show("connection",!navigator.onLine);
window.addEventListener("online",connection);window.addEventListener("offline",connection);connection();
