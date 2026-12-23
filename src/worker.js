// SPDX-License-Identifier: AGPL-3.0-or-later
import * as m from "mupdf";
import {createRecognizer} from "./ocr.js";
import fontData from "./font.js";
import {checkRules,compact,findMatches,merge,pageIndices} from "./rules.js";

let source, pages=[], result, planned, kept, current, outputText=[];
const RGB=m.ColorSpace.DeviceRGB, ID=m.Matrix.identity;
m.setLog({error(){},warning(){}});
class Stop extends Error {}
const guard=(v,s)=>{ if(!v) throw new Stop(s); };
const status=(stage,n,total)=>postMessage({stage,n,total});
const clean=objects=>objects.forEach(o=>o?.destroy());
const clamp=(a,b,c)=>Math.max(b,Math.min(c,a));
const pad=(r,d,w,h)=>[clamp(r[0]-d,0,w),clamp(r[1]-d,0,h),clamp(r[2]+d,0,w),clamp(r[3]+d,0,h)];
const union=(a,b)=>!a ? b.slice() : [Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[2],b[2]),Math.max(a[3],b[3])];
const overlaps=(a,b)=>a[0]<b[2]&&a[1]<b[3]&&b[0]<a[2]&&b[1]<a[3];
const valid=r=>r[0]<r[2]&&r[1]<r[3]&&r.every(Number.isFinite);

// Ignore replacement text /ActualText. Positions and search strings come from the same glyphs.
function extract(list,images=false,runs=null) {
  const text=list.toStructuredText("clip,ignore-actualtext"+(images?",preserve-images":""));
  let chars=[],str="",line=0,dir,imageCount=0;
  try {
    text.walk({
      beginLine(_,w,v){line++;dir=v;},
      onImageBlock(b,t,img){imageCount++; img.destroy();},
      onChar(c,origin,font,size,q,color){
        font.destroy();
        const xs=[q[0],q[2],q[4],q[6]], ys=[q[1],q[3],q[5],q[7]];
        const box=[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];
        const ch={c,line,dir,origin,size,box};
        if(runs)ch.run=runs[runNumber(color)]??{}; // Unknown runs stay unverified.
        for(let j=0;j<c.length;j++)chars.push(ch);
        str+=c;
      },
      endLine(){str+="\n";chars.push(null);}
    });
    return {chars,str,imageCount};
  } finally {text.destroy();}
}
function clearOutput(){result?.destroy();result=null;outputText=[];}
function open(buffer) {
  guard(!source,"Open each document in a new worker.");
  source=new m.PDFDocument(buffer);
  source.disableJS();
  guard(!source.needsPassword() && source.getTrailer().get("Encrypt").isNull(),"Encrypted PDFs are unsupported. Use an authorized, unencrypted copy.");
  const root=source.getTrailer().get("Root");
  guard(root.get("AcroForm","XFA").isNull() && root.get("Perms").isNull() && !root.get("AcroForm","SigFlags").asNumber(),"Signed or dynamic forms need a dedicated PDF editor.");
  guard(!root.get("AcroForm","Fields").length,"Interactive forms are unsupported. Use an approved, flattened working copy.");
  const count=source.countPages();
  guard(count>0 && count<=500,"Choose a document with 1 to 500 pages.");
  let total=0;
  for(let i=0;i<count;i++){
    status("Reading the PDF",i+1,count);
    const p=source.loadPage(i), [x,y,w,h]=p.getBounds();
    guard(x===0 && y===0 && w>0 && h>0 && w<=3600 && h<=3600 && w*h<=3200000,"Page "+(i+1)+" has an unsupported size.");
    const a=p.getObject().get("Annots");
    let hasNotes=false;
    for(let j=0;j<a.length;j++){
      const t=a.get(j,"Subtype").asName();
      guard(!["Redact","Widget"].includes(t),"Page "+(i+1)+" has an unapplied redaction or form. Resolve it in a trusted PDF editor first.");
      if(t!=="Link")hasNotes=true;
    }
    const list=p.toDisplayList(false);
    const data=extract(list,true);
    total+=data.str.length;
    guard(total<4000000 && data.str.length<100000,"This file has too much text. Use a smaller working copy.");
    const hidden={ignoreText(t){hidden.found=true;t.destroy();}};
    const probe=new m.Device(hidden);
    list.run(probe,ID);probe.close();
    const warnings=[];
    if(data.str.trim().length<20) warnings.push("Little or no text");
    if(data.imageCount)warnings.push("Images");
    if(hidden.found)warnings.push("Invisible text or OCR");
    if(hasNotes)warnings.push("Comments or annotations omitted");
    pages.push({w,h,warnings,...data});
    clean([probe,list,p]);
  }
  m.emptyStore();
  return metadata();
}
function metadata(){
  return pages.map(({w,h,warnings,str,words,uncertain,doubts})=>({w,h,warnings,chars:str.trim().length,words,uncertain,doubts}));
}

let recognize;
async function scan(indices){
  guard(indices.length && indices.every(i=>Number.isInteger(i)&&pages[i]&&!pages[i].ocr),"Select pages that have not been scanned yet.");
  clearOutput();planned=null;kept=null;current=null;
  status("Loading English OCR",1,indices.length);
  recognize ??= await createRecognizer(...await self.ocrAssets());
  let total=pages.reduce((n,p)=>n+p.str.length,0);
  for(const [number,i] of indices.entries()){
    status("Recognising English · PDF page "+(i+1),number+1,indices.length);
    const p=pages[i], page=source.loadPage(i);
    const scale=Math.min(3.5,Math.sqrt(8000000/(p.w*p.h)));
    const pix=page.toPixmap(m.Matrix.scale(scale,scale),m.ColorSpace.DeviceGray,false,false);
    try {
      const data=recognize(pix.getPixels(),pix.getWidth(),pix.getHeight(),scale);
      total+=data.str.length-p.str.length;
      guard(total<4000000,"Too much OCR text. Try a smaller document.");
      const warnings=p.warnings.filter(w=>w.includes("annotations"));
      warnings.push(!data.words?"OCR found no words":data.uncertain?
        "OCR · "+data.uncertain+" uncertain words":"OCR · "+data.words+" words");
      if(data.words&&data.good<=data.words/2)warnings.push("OCR could not read this page well. Mark it by hand");
      if(data.turn)warnings.push("OCR read this page "+(data.turn===2?"upside down":"sideways"));
      Object.assign(p,data,{ocr:true,warnings});
    }finally{clean([pix,page]);m.emptyStore();}
  }
  return metadata();
}
// Overlapping matches form one spot, which a user can keep visible. A choice
// only applies while the same text is still one spot at the same position.
function plan({keep=[],...rules}){
  clearOutput(); planned=null; kept=null; current=null;
  checkRules(rules,pages.length);
  const counts={email:0,phone:0,long_number:0};
  const terms=rules.terms.map(()=>0);
  let total=0;
  const termPages=[], spots=[];
  const sets=pages.map(({w,h,str,chars},idx)=>{
    const hits=new Set(), wrapped=pages[idx].wrapped=new Set();
    const boxes=[], ranges=[], limit="Too many marks on one page. Narrow your rules.";
    const checkBox=box=>guard(valid(box),"A mark has invalid bounds on page "+(idx+1)+". Adjust the rule or mark it manually.");
    function add(mark){
      checkBox(mark.box);
      boxes.push(mark);
      guard(boxes.length<5000,limit);
    }
    findMatches(str,rules,(start,end,kind)=>{
      if(typeof kind==="number"){terms[kind]++;hits.add(kind);}
      else{counts[kind]++;wrapped.add(compact(str.slice(start,end)));}
      // Recognised words have one box for all their letters.
      const box=chars[start]?.box, final=chars[end-1]?.box;
      while(box&&chars[start-1]?.box===box)start--;
      while(final&&chars[end]?.box===final)end++;
      ranges.push([start,end]);
      guard(ranges.length<20000,limit);
    });
    spots.push(merge(ranges).map(([start,end],spot)=>{
      const text=str.slice(start,end), found=[];
      let part=null, last, gap=1.5;
      const emit=()=>{if(part)found.push(pad(part,gap,w,h));};
      for(let i=start;i<end;i++){
        const ch=chars[i]; if(!ch||/\s/u.test(ch.c)) continue;
        if(ch.line!==last){emit();part=null;last=ch.line;gap=1.5;}
        part=union(part,ch.box);gap=Math.max(gap,0.09*ch.size,pages[idx].ocr?2:0);
      }
      emit();
      const visible=keep.some(k=>k.page===idx+1&&k.start===start&&k.end===end&&k.text===text);
      found.forEach(box=>visible?checkBox(box):add({box,id:-1,spot}));
      return {start,end,text,boxes:found,kept:visible};
    }));
    rules.areas.forEach(({page,box},id)=>{
      if(page==="all"||page===idx+1)add({box:box.map((v,j)=>v*(j%2?h:w)),id});
    });
    total+=boxes.length;guard(total<=50000,"Narrow your rules to fewer than 50,000 marks.");
    termPages.push([...hits]);
    return boxes;
  });
  current=rules;planned=sets;kept=spots.map(list=>list.filter(s=>s.kept));
  return {sets,spots,terms,counts,total,termPages};
}
function render({index,scale,final}){
  const page=(final?result:source).loadPage(index);
  const [,,w,h]=page.getBounds();
  scale=Math.min(scale,Math.sqrt(10000000/w/h));
  const pix=page.toPixmap(m.Matrix.scale(scale,scale),RGB,false,false);
  const png=pix.asPNG().slice();
  clean([pix,page]);
  return {png,text:final?outputText[index]:pages[index].str};
}

// Text run numbers travel through structured text extraction as RGB colors.
const runColor=n=>[n>>16&255,n>>8&255,n&255].map(v=>v/255);
const runNumber=color=>color.reduce((n,v)=>n*256+Math.round(v*255),0);
const TEXT=["fillText","strokeText"];
const DRAWING=["fillPath","strokePath","clipPath","clipStrokePath","clipText","clipStrokeText",
  "fillImage","fillImageMask","clipImageMask","fillShade","popClip","beginMask","endMask",
  "beginGroup","endGroup","beginTile","endTile","beginLayer","endLayer"];
// Replay a page. Text goes to the callback in painting order, numbered from
// zero. The fill and outline of the same text share a number. Other operations
// go to the target device, or nowhere without one.
function replay(list,target,onText){
  const callbacks={};
  let run=-1,filled=0;
  // MuPDF can supply path objects backed by the display list. Release callback
  // references synchronously before that list can be destroyed.
  const release=args=>{for(const a of args) a?.destroy?.();};
  if(target)for(const method of DRAWING){
    callbacks[method]=(...args)=>{
      // Never reuse a cached tile. Its text may have been painted in other colors.
      if(method==="beginTile")args[5]=0;
      try { return target[method](...args); }
      finally { release(args); }
    };
  }
  for(const method of TEXT){
    callbacks[method]=(...args)=>{
      const {pointer}=args[0];
      if(method==="fillText"||pointer!==filled)run++;
      filled=method==="fillText"?pointer:0;
      try { onText(run,method,args); }
      finally { release(args); }
    };
  }
  const device=new m.Device(callbacks);
  try{list.run(device,ID);device.close();}
  finally{device.destroy();}
}
// Replay onto a new pixmap. The callback picks a color for each run, or null
// to skip it.
function paint(list,matrix,bounds,space,background,color,drawing=true){
  const pix=new m.Pixmap(space,bounds,false);
  let device;
  try{
    pix.clear(background);
    device=new m.DrawDevice(matrix,pix);
    replay(list,drawing?device:null,(n,method,args)=>{
      const c=color(n);
      if(c)device[method](...args.slice(0,-3),space,c,drawing?args.at(-1):1);
    });
    device.close();
    // Copy before another allocation can move the WebAssembly heap.
    return pix.getPixels().slice();
  }finally{clean([device,pix]);}
}
// Overlapping runs need different slots. A coarse grid records the slots used
// in each part of the page. A run without a free slot stays unverified.
const CELL=2, SLOTS=32;
function assignSlots(runs,w,h){
  const cols=Math.ceil(w/CELL),rows=Math.ceil(h/CELL),grid=new Uint32Array(cols*rows);
  let count=0;
  for(const run of runs){
    const b=run.bounds;
    if(!valid(b))continue;
    const [l,t,r,e]=[clamp(Math.floor(b[0]/CELL),0,cols),clamp(Math.floor(b[1]/CELL),0,rows),
      clamp(Math.ceil(b[2]/CELL),0,cols),clamp(Math.ceil(b[3]/CELL),0,rows)];
    let used=0;
    for(let y=t;y<e;y++)for(let x=l;x<r;x++)used|=grid[y*cols+x];
    const free=~used;
    if(!free)continue;
    run.slot=31-Math.clz32(free&-free);
    for(let y=t;y<e;y++)for(let x=l;x<r;x++)grid[y*cols+x]|=1<<run.slot;
    count=Math.max(count,run.slot+1);
  }
  return count;
}
// Any two of these colors differ in two channels. They stay distinguishable
// when a highlight removes one channel.
const SIGNS=[[1,1,1],[1,-1,-1],[-1,1,-1],[-1,-1,1]];
// Decide which glyphs a reader can see. A pixel belongs to a run if changing
// only the color of that run changes the finished page there. Text under a
// later box, image or label has no such pixels, even if the label is visible.
function findVisible(list,matrix,bounds,rgb,base,data,runs,rect,s,W,H){
  const slots=assignSlots(runs,rect[2],rect[3]);
  const glyphs=Array.from({length:slots},()=>[]);
  for(const ch of new Set(data.chars))if(ch&&ch.run?.slot!==undefined&&valid(ch.box))glyphs[ch.run.slot].push(ch);
  for(let first=0;first<slots;first+=SIGNS.length){
    const pair=[1,-1].map(side=>paint(list,matrix,bounds,RGB,255,n=>{
      const sign=SIGNS[runs[n].slot-first];
      return sign?sign.map(v=>v*side>0?1:0):[0.5,0.5,0.5];
    }));
    for(let slot=first;slot<Math.min(slots,first+SIGNS.length);slot++){
      // The coverage each run would have with nothing else on the page.
      const alone=paint(list,matrix,bounds,m.ColorSpace.DeviceGray,0,n=>runs[n].slot===slot?[1]:null,false);
      for(const ch of glyphs[slot])ch.visible=isVisible(ch,alone,pair,SIGNS[slot-first],rgb,base,s,W,H);
    }
  }
}
function isVisible({box,run},alone,[a,b],sign,rgb,base,s,W,H){
  const [l,t,r,e]=coords(box,s,W,H);
  let ink=0,seen=0;
  for(let y=t;y<e;y++)for(let x=l;x<r;x++){
    const cover=alone[y*W+x], expected=cover*run.alpha;
    if(cover<32)continue;
    ink+=cover;
    let own=0,contrast=0;
    for(let c=0,k=3*(y*W+x);c<3;c++,k++){
      const change=(a[k]-b[k])*sign[c];
      if(change>0.4*expected)own++;
      else if(change<-0.2*expected)own=-3;
      contrast=Math.max(contrast,Math.abs(rgb[k]-base[k]));
    }
    if(own>1&&contrast*255>32*cover)seen+=cover;
  }
  return ink>0&&seen>=0.6*ink;
}
// Extract painted text and mark the glyphs that are visible on the final page.
function separate(list,rect,matrix,bounds,rgb,s,W,H) {
  const runs=[],ink=new m.DisplayList(rect),writer=new m.DisplayListDevice(ink);
  try{
    const base=paint(list,matrix,bounds,RGB,255,()=>null);
    replay(list,null,(n,method,args)=>{
      const stroke=method==="strokeText"?args[1]:null, ctm=args.at(-4);
      const bounds=args[0].getBounds(stroke,ctm), alpha=args.at(-1);
      runs[n]={bounds:union(runs[n]?.bounds,bounds),alpha:Math.max(runs[n]?.alpha??0,alpha)};
      if(alpha>0.02)writer[method](...args.slice(0,-3),RGB,runColor(n),1);
    });
    writer.close();
    const data=extract(ink,false,runs);
    findVisible(list,matrix,bounds,rgb,base,data,runs,rect,s,W,H);
    return data;
  }finally{clean([writer,ink]);}
}
function coords(b,s,W,H){
  return [clamp(Math.floor(b[0]*s),0,W),clamp(Math.floor(b[1]*s),0,H),
    clamp(Math.ceil(b[2]*s),0,W),clamp(Math.ceil(b[3]*s),0,H)];
}
function maskPixels(rgb,W,H,rects,verify=false){
  for(const [left,top,right,bottom] of rects){
    guard(left>=0&&right<=W&&top>=0&&bottom<=H&&valid([left,top,right,bottom]),"Invalid mask bounds.");
    for(let y=top;y<bottom;y++){
      const a=(y*W+left)*3,b=(y*W+right)*3;
      if(verify){
        for(let j=a;j<b;j++)guard(rgb[j]===0,"Pixel check failed. No PDF was released.");
      }else rgb.fill(0,a,b);
    }
  }
}
const num=x=>String(Math.round(x*10000)/10000);
const hex4=n=>n.toString(16).padStart(4,"0");
function code(c,alphabet){
  if(!alphabet.has(c))alphabet.set(c,alphabet.size+1);
  guard(alphabet.size<65535,"Too many distinct text characters.");
  return hex4(alphabet.get(c));
}
// Recognise the glyphs of the spots that the user keeps visible. A masked OCR
// page is read again, so its words are compared by position only.
function keptGlyphs(i){
  const {chars,ocr}=pages[i];
  const glyphs=kept[i].flatMap(({start,end})=>chars.slice(start,end).filter(g=>g&&/\S/u.test(g.c)));
  return ({c,box})=>{
    const x=(box[0]+box[2])/2,y=(box[1]+box[3])/2,d=ocr?2:0.1;
    return glyphs.some(g=>(ocr||g.c===c)&&x>=g.box[0]-d&&x<=g.box[2]+d&&y>=g.box[1]-d&&y<=g.box[3]+d);
  };
}
// Rebuild a word only when every glyph is outside all approved rectangles.
// Each word has an independent text matrix so gaps never require dummy text.
function layer(chars,marks,w,h,alphabet,isKept){
  let words=[],word=[],last=-1;
  const shown=[],hidden=[],allowed=[];
  function flush(){
    if(!word.length)return;
    const group=word;word=[];
    const first=group[0], [dx,dy]=first.dir,[x,y]=first.origin;
    const rect=group.reduce((r,c)=>union(r,c.box),null);
    if(!valid(rect)||rect[0]<-0.01||rect[1]<-0.01||rect[2]>w+0.01||rect[3]>h+0.01)return;
    if(marks.some(r=>overlaps(r,rect)))return;
    const item={text:group.map(g=>g.c).join(""),x,y,size:first.size};
    if(group.some(g=>g.run&&!g.visible)){hidden.push(item);return;}
    const [l,t,r,b]=rect;
    const corners=[l*dx+t*dy,r*dx+b*dy,r*dx+t*dy,l*dx+b*dy];
    const advance=(Math.max(...corners)-Math.min(...corners))/group.length;
    if(!Number.isFinite(advance)||advance<=0||!Number.isFinite(first.size)||first.size<=0)return;
    const a=[dx*advance,-dy*advance,dy*first.size,dx*first.size,x,h-y];
    if(!a.every(Number.isFinite))return;
    const str=group.map(c=>code(c.c,alphabet)).join("");
    words.push(a.map(num).join(" ")+" Tm <"+str+"> Tj");
    shown.push(item);
    // The rebuilt word has evenly spaced letters. Note where the kept ones land.
    group.forEach((g,n)=>{if(isKept(g))allowed.push({c:g.c,x:x+n*dx*advance,y:y+n*dy*advance,near:0.2*advance});});
  }
  for(const ch of chars){
    if(!ch||/[\s\p{Cc}\p{Cf}\uFFFD]/u.test(ch.c)){flush();continue;}
    if(ch.line!==last)flush();
    if(ch===word.at(-1))continue;
    last=ch.line;word.push(ch);
  }
  flush();
  // Bold effects paint the same word twice. The covered copy reveals nothing new.
  const lost=hidden.filter(a=>!shown.some(b=>a.text===b.text&&Math.hypot(a.x-b.x,a.y-b.y)<0.2*a.size));
  return {text:words.length?"BT /F 1 Tf 3 Tr\n"+words.join("\n")+"\nET\n":"",hidden:lost.length,allowed};
}
function installFont(doc,ref,alpha){
  let entries=[],gids=new Uint8Array((alpha.size+1)*2);
  for(const [c,n] of alpha){
    gids[n*2+1]=1;
    const utf16=c.split("").map(u=>hex4(u.charCodeAt(0))).join("");
    entries.push("<"+hex4(n)+"> <"+utf16+">");
  }
  let map="/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Search-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n";
  for(let i=0;i<entries.length;i+=100){
    const batch=entries.slice(i,i+100);
    map+=batch.length+" beginbfchar\n"+batch.join("\n")+"\nendbfchar\n";
  }
  map+="endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n";
  const bytes=Uint8Array.from(atob(fontData),c=>c.charCodeAt(0));
  const desc=doc.addObject({Type:"FontDescriptor",FontName:"SearchLayer",Flags:5,FontBBox:[0,-200,1000,800],
    ItalicAngle:0,Ascent:800,Descent:-200,CapHeight:700,StemV:80,FontFile2:doc.addStream(bytes,{Length1:bytes.length})});
  const cid=doc.addObject({Type:"Font",Subtype:"CIDFontType2",BaseFont:"SearchLayer",FontDescriptor:desc,DW:1000,
    CIDSystemInfo:{Registry:"(Adobe)",Ordering:"(Identity)",Supplement:0},CIDToGIDMap:doc.addStream(gids,{})});
  const f=doc.newDictionary();
  for(const [k,v] of Object.entries({Type:"Font",Subtype:"Type0",BaseFont:"SearchLayer",Encoding:"Identity-H",
    DescendantFonts:[cid],ToUnicode:doc.addStream(map,{})})) f.put(k,v);
  ref.writeObject(f);
}
async function buildPage(doc,ref,alpha,i,scale,skip) {
  const {w,h}=pages[i],page=source.loadPage(i),list=page.toDisplayList(false),matrix=m.Matrix.scale(scale,scale);
  const pix=list.toPixmap(matrix,RGB,false);
  let data;
  try {
    const W=pix.getWidth(),H=pix.getHeight();
    guard(pix.getStride()===W*3 && pix.getX()===0 && pix.getY()===0,"Unsupported page geometry.");
    const marks=planned[i].map(a=>a.box);
    const rects=marks.map(b=>coords(b,scale,W,H));
    if(!skip && !pages[i].ocr && pages[i].str.trim())
      data=separate(list,[0,0,w,h],matrix,pix.getBounds(),pix.getPixels().slice(),scale,W,H);
    const rgb=pix.getPixels();
    maskPixels(rgb,W,H,rects);
    if(!skip && pages[i].ocr){
      // Never copy recognition from under an applied mark. For unmarked
      // pages use the existing recognition of the original visible pixels.
      data=marks.length?recognize(rgb,W,H,scale,pages[i].turn):pages[i];
    }
    const {text,hidden,allowed}=data?layer(data.chars,marks.map(b=>pad(b,0.75,w,h)),w,h,alpha,keptGlyphs(i)):{text:"",hidden:0,allowed:[]};
    // The only pixel stream handed to the new PDF is the already masked RGB buffer.
    const compressed=await new Response(new Blob([rgb]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer();
    const im=doc.addRawStream(new Uint8Array(compressed),{Type:"XObject",Subtype:"Image",Width:W,Height:H,
      ColorSpace:"DeviceRGB",BitsPerComponent:8,Filter:"FlateDecode"});
    const resources={XObject:{P:im}};
    if(text)resources.Font={F:ref};
    const content="q "+num(w)+" 0 0 "+num(h)+" 0 0 cm /P Do Q\n"+text;
    const pageObj=doc.addPage([0,0,w,h],0,resources,content);
    doc.insertPage(-1,pageObj);
    clean([pageObj,im]);
    return {rects,W,H,hasText:!!text,hidden,allowed};
  } finally {clean([pix,list,page]);}
}
async function build({dpi,omit,range=null,allowUnmarked=false,allowKept=0}){
  clearOutput();
  let selected;
  try{selected=pageIndices(range,pages.length);}
  catch(err){throw new Stop(err.message);}
  guard(current && (selected.some(i=>planned[i].length)||(range!==null&&allowUnmarked===true)),
    "Add a mark or confirm that the selected pages need no redactions.");
  guard(selected.reduce((n,i)=>n+kept[i].length,0)===allowKept,"Confirm the detected text that stays visible.");
  guard([144,216].includes(dpi),"Invalid resolution.");
  const doc=new m.PDFDocument(),font=doc.createObject(),alpha=new Map(),checks=[];
  let bytes;
  try{
    for(const [position,i] of selected.entries()){
      status("Rebuilding original page "+(i+1),position+1,selected.length);
      checks.push(await buildPage(doc,font,alpha,i,dpi/72,omit.includes(i)));
      if(position%8===7)m.emptyStore();
    }
    if(alpha.size)installFont(doc,font,alpha);
    const out=doc.saveToBuffer("compress,garbage=3");
    bytes=out.asUint8Array().slice();
    out.destroy();
  }finally{clean([font,doc]);m.emptyStore();}
  const check=new m.PDFDocument(bytes);
  try{
    guard(check.countPages()===selected.length,"The output page count changed.");
    const noText=[];
    for(const [i,original] of selected.entries()){
      status("Checking pixels and text",i+1,selected.length);
      const page=check.loadPage(i);
      const {rects,W,H,hasText,allowed}=checks[i];
      const stream=page.getObject().get("Resources","XObject","P").readStream();
      guard(stream.length===W*H*3,"The page image could not be checked.");
      maskPixels(stream.asUint8Array(),W,H,rects,true);
      const t=page.toStructuredText("ignore-actualtext");
      const str=t.asText();
      // Only the exact letters that the user kept may still match a rule.
      const output=allowed.length?extract(page):null;
      clean([t,stream,page]);
      // The rebuilt text has blank lines between lines. Close them to find wrapped values.
      const joined=str.replace(/\n{2,}/gu,"\n");
      guard(!output||output.str.trim()===joined.trim(),"The text check failed on original page "+(original+1)+".");
      const shift=output?output.str.search(/\S/u)-joined.search(/\S/u):0;
      const isAllowed=ch=>!ch||!ch.c.trim()||allowed.some(a=>a.c===ch.c&&Math.hypot(a.x-ch.origin[0],a.y-ch.origin[1])<a.near);
      findMatches(joined,current,(start,end,kind)=>{
        if(output&&output.chars.slice(start+shift,end+shift).every(isAllowed))return;
        // Removed lines bring other lines together. Two numbers that only meet here
        // are not one number, unless the original page has the same match.
        const text=joined.slice(start,end);
        if(typeof kind==="string"&&text.includes("\n")){
          const found=compact(text);
          if(![...pages[original].wrapped].some(v=>v.includes(found)||found.includes(v)))return;
        }
        throw new Stop("A rule still matches the search layer on original page "+(original+1)+". Inspect that page. Widen the marks or omit its search layer, then try again.");});
      guard(!hasText||str.trim(),"The text check failed on original page "+(original+1)+".");
      if(!str.trim())noText.push(i+1);
      outputText.push(str.trim());
    }
    result=check;
    const hidden=checks.flatMap((c,i)=>c.hidden?[i+1]:[]);
    return {bytes,noText,hidden,selected};
  }catch(err){check.destroy();throw err;}
}

const receive=async({data:{id,op,arg}})=>{
  try {
    let value;
    if(op==="open")value=open(arg);
    if(op==="scan")value=await scan(arg);
    if(op==="ocrText")value=pages[arg].str;
    if(op==="plan")value=plan(arg);
    if(op==="view")value=render(arg);
    if(op==="build")value=await build(arg);
    if(op==="discard")clearOutput();
    if(op==="search")value=outputText.map((t,i)=>t.toLowerCase().includes(arg.toLowerCase())?i+1:0).filter(Boolean);
    const transfer=value?.bytes?[value.bytes.buffer]:value?.png?[value.png.buffer]:[];
    postMessage({id,value},transfer);
  }catch(err){
    postMessage({id,error:err instanceof Stop?err.message:"PDF processing stopped. Check that the file is a standard, undamaged PDF. If building a copy, try 144 dpi or omit the search layer on the affected page."});
  }
};
self.onmessage=receive;
for(const e of self.pending||[]) await receive(e);
delete self.pending;
