// SPDX-License-Identifier: AGPL-3.0-or-later
import test, {before} from "node:test";
import assert from "node:assert/strict";
import {PDFDocument} from "mupdf";

// Fictional pages. "gone" must not reach the new search text and "kept" must.
const type=(text,x=60,y=148,size=14,color="0 g")=>`${color} BT /F ${size} Tf ${x} ${y} Td (${text}) Tj ET\n`;
const box=color=>`${color} rg 55 140 200 26 re f\n`;
const secret=type("Casey Reed"), white=box("1 1 1"), black=box("0 0 0");
const notice="Quarterly budget total";
const pages=[
  ["a labelled black box",secret+black+type("WITHHELD",60,148,14,"1 g"),"Casey|Reed","WITHHELD"],
  ["a retyped white box",secret+white+type("Morgan Lane"),"Casey|Reed","Morgan Lane"],
  ["a label offset from the covered name",secret+white+type("Morgan Lane-Smith",63,144),"Casey|Reed","Morgan Lane-Smith"],
  ["an amount replaced by one with a similar shape",type("3,200")+white+type("8,200"),"3,200","8,200"],
  ["small text inside the strokes of a large label",type("Casey Reed",66,150,2.5)+white+type("HHHHH",55,135,60),"Casey|Reed",""],
  ["two rounds of covering",secret+white+type("Alex Smith")+white+type("Morgan Lane"),"Casey|Alex","Morgan Lane"],
  ["white text under visible text",type("Casey Reed",60,148,14,"1 g")+type("Morgan Lane"),"Casey|Reed","Morgan Lane"],
  ["very pale text",type("Casey Reed",60,148,14,".92 g"),"Casey|Reed",""],
  ["more overlapping text than can be checked",(secret+white).repeat(40)+type("Morgan Lane"),"Casey|Reed",""],
  ["ordinary text",type(notice),"",notice],
  ["bold made from two copies",type(notice)+type(notice,60.35),"",notice],
  ["filled and outlined text",`0 g 0 G .4 w BT /F 14 Tf 2 Tr 60 148 Td (${notice}) Tj ET\n`,"",notice],
  ["a multiply highlight",type(notice)+"/M gs "+box("1 1 0"),"",notice],
  ["a transparent highlight",type(notice)+"/T gs "+box("1 1 0"),"",notice],
  ["white text on a dark cell",box(".1 .2 .3")+type(notice,60,148,14,"1 g"),"",notice],
  ["semi-transparent text","/T gs "+type(notice),"",notice],
  ["struck-out text",type(notice)+"1 w 60 152 m 205 152 l S\n","",notice],
  ["small text on tight lines",[0,8,16].map(y=>type(notice,60,148-y,6)).join(""),"",notice],
];
const flagged=pages.flatMap(([,,gone],i)=>gone?[i+1]:[]);

const messages=[];
async function call(op,arg){
  messages.length=0;
  await self.onmessage({data:{id:1,op,arg}});
  const {error,value}=messages.at(-1);
  if(error)throw new Error(error);
  return value;
}
before(async()=>{
  globalThis.self={};
  globalThis.postMessage=message=>messages.push(message);
  await import("../src/worker.js");
  const doc=new PDFDocument();
  const resources=doc.addObject({Font:{F:{Type:"Font",Subtype:"Type1",BaseFont:"Helvetica",Encoding:"WinAnsiEncoding"}},
    ExtGState:{M:{BM:"Multiply"},T:{ca:0.5}}});
  for(const [,content] of pages)
    doc.insertPage(-1,doc.addPage([0,0,420,300],0,resources,type("Public paragraph",60,250)+content));
  await call("open",doc.saveToBuffer("").asUint8Array().slice());
  doc.destroy();
  await call("plan",{version:1,patterns:[],terms:[],areas:[]});
});

for(const dpi of [144,216])test("search text contains only what a reader can see at "+dpi+" dpi",async t=>{
  const {hidden}=await call("build",{dpi,omit:[],range:"1-"+pages.length,allowUnmarked:true});
  for(const [index,[name,,gone,kept]] of pages.entries())await t.test(name,async()=>{
    const {text}=await call("view",{index,scale:0.2,final:true});
    const flat=text.replace(/\s+/g," ");
    assert.match(flat,/Public paragraph/);
    if(gone)assert.doesNotMatch(flat,new RegExp(gone));
    assert.ok(flat.includes(kept),flat);
  });
  assert.deepEqual(hidden,flagged);
});
