// SPDX-License-Identifier: AGPL-3.0-or-later
import test, {before} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {gunzipSync} from "node:zlib";
import * as m from "mupdf";
import {emptyRules} from "../src/rules.js";
import {evenLighting, turned} from "../src/ocr.js";

// Scans of a fictional page, turned clockwise by quarter turns or half in shadow.
const lines=["Casey Reed called on Monday morning","Morgan Lane checked the garden","Phone (202) 555-0146 is on file",
  "The irrigation system works well","Casey Reed will visit again","Two worn seals were replaced","Water pressure stayed normal",
  "Next delivery is on Friday","Records are kept for a year","Thank you for reading this"];
const scans=[["upright",0],["sideways",1],["upside down",2],["sideways the other way",3],["half in shadow",0,true]];
const messages=[];
async function call(op,arg){
  messages.length=0;
  await self.onmessage({data:{id:1,op,arg}});
  const {error,value}=messages.at(-1);
  if(error)throw new Error(error);
  return value;
}
let result;
before(async()=>{
  globalThis.self={ocrAssets:async()=>[
    readFileSync("node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm"),
    gunzipSync(readFileSync("node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz"))
  ]};
  globalThis.postMessage=message=>messages.push(message);
  await import("../src/worker.js");
  const text=new m.PDFDocument();
  const font=text.addObject({Font:{F:{Type:"Font",Subtype:"Type1",BaseFont:"Helvetica"}}});
  text.insertPage(-1,text.addPage([0,0,400,300],0,font,
    lines.map((t,i)=>`BT /F 14 Tf 40 ${255-24*i} Td (${t.replace(/[\\()]/g,"\\$&")}) Tj ET\n`).join("")));
  const page=text.loadPage(0), pix=page.toPixmap(m.Matrix.scale(3,3),m.ColorSpace.DeviceGray,false,false);
  const original={gray:new Uint8Array(pix.getPixels()),width:pix.getWidth(),height:pix.getHeight()};
  const doc=new m.PDFDocument();
  for(const [,turn,shadow] of scans){
    const {gray,width,height}=turned({...original,gray:original.gray.slice()},turn);
    if(shadow)for(let i=0;i<gray.length;i++)gray[i]*=1-0.8*Math.min(1,Math.max(0,(i%width)/width*3-1));
    const image=doc.addRawStream(gray,{Type:"XObject",Subtype:"Image",Width:width,Height:height,ColorSpace:"DeviceGray",BitsPerComponent:8});
    const [w,h]=[width/3,height/3];
    doc.insertPage(-1,doc.addPage([0,0,w,h],0,doc.addObject({XObject:{I:image}}),`q ${w} 0 0 ${h} 0 0 cm /I Do Q`));
  }
  await call("open",doc.saveToBuffer("compress").asUint8Array().slice());
  result=await call("scan",scans.map((_,i)=>i));
});

for(const [i,[name,turn]] of scans.entries())test("OCR reads a page that is "+name,async()=>{
  const text=await call("ocrText",i);
  for(const line of lines)assert.ok(text.includes(line),line+" is missing from\n"+text);
  assert.equal(result[i].warnings.some(w=>/sideways|upside down/.test(w)),turn!==0);
  assert.equal(result[i].doubts.length,result[i].uncertain);
});

test("marks cover the right place on turned scans and nothing private survives",async()=>{
  const plan=await call("plan",{...emptyRules(),patterns:["phone"],terms:["Casey Reed"]});
  assert.deepEqual(plan.terms,[2*scans.length]);
  assert.equal(plan.counts.phone,scans.length);
  // Turn each mark back to upright. All pages must then agree with the first page.
  const upright=(b,turn)=>turn===1?[b[1],300-b[2],b[3],300-b[0]]:turn===2?[400-b[2],300-b[3],400-b[0],300-b[1]]:
    turn===3?[400-b[3],b[0],400-b[1],b[2]]:b;
  const order=(a,b)=>Math.round(a[1]-b[1])||a[0]-b[0];
  const marks=scans.map(([,turn],i)=>plan.sets[i].map(s=>upright(s.box,turn)).sort(order));
  for(const [i,list] of marks.entries()){
    assert.equal(list.length,marks[0].length);
    list.forEach((box,k)=>box.forEach((v,j)=>assert.ok(Math.abs(v-marks[0][k][j])<3,scans[i][0]+" "+box+" / "+marks[0][k])));
  }
  assert.deepEqual((await call("build",{dpi:216,omit:[]})).noText,[]);
  assert.deepEqual(await call("search","Casey"),[]);
  assert.deepEqual(await call("search","555"),[]);
  assert.deepEqual(await call("search","Morgan Lane"),scans.map((_,i)=>i+1));
  assert.deepEqual(await call("search","irrigation system"),scans.map((_,i)=>i+1));
});

test("evenly lit pages skip the lighting step",()=>{
  const page=(width,height,light)=>({width,height,gray:Uint8Array.from({length:width*height},(_,i)=>light(i%width))});
  assert.equal(evenLighting(page(300,200,()=>240),3),null);
  assert.equal(evenLighting(page(300,200,()=>90),3),null);
  const {gray}=evenLighting(page(300,200,x=>250-x*0.7),3);
  assert.ok(Math.min(...gray)>=0&&gray.length===60000);
});

test("one recognised spot can stay readable while the rest is removed",async()=>{
  const rules={...emptyRules(),patterns:["phone"],terms:["Casey Reed"]};
  const plan=await call("plan",rules);
  const keep=[0,1].map(i=>{const {start,end,text}=plan.spots[i][0];return {page:i+1,start,end,text};});
  await call("plan",{...rules,keep});
  await call("build",{dpi:216,omit:[],allowKept:2});
  assert.deepEqual(await call("search","Casey Reed called"),[1,2]);
  assert.deepEqual(await call("search","Casey Reed will"),[]);
  assert.deepEqual(await call("search","555"),[]);
});
