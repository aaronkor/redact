// SPDX-License-Identifier: AGPL-3.0-or-later
import test, {before} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {PDFDocument} from "mupdf";
import {emptyRules} from "../src/rules.js";

// Each fresh worker owns one document. Keep MuPDF and the PDF data path real.
async function worker() {
  const messages=[];
  globalThis.self={};
  globalThis.postMessage = message => messages.push(message);
  await import("../src/worker.js");
  const receive=self.onmessage;
  return async (op,arg)=>{
    messages.length=0;
    await receive({data:{id:1,op,arg}});
    const reply=messages.at(-1);
    assert.equal(reply.id,1);
    if(reply.error) throw new Error(reply.error);
    return reply.value;
  };
}
const demo=readFileSync("src/sample.pdf");
const profile=JSON.parse(readFileSync("sample-rules.json","utf8"));

let call, pages;
before(async()=>{
  call=await worker();
  // The demo copy has an extra invisible string and annotation. Neither
  // is allowed to survive reconstruction or enter OCR results.
  const source=new PDFDocument(demo);
  const page=source.loadPage(0);
  const obj=page.getObject();
  const hidden=source.addStream("BT /F1 11 Tf 3 Tr 25 18 Td (HiddenValue) Tj ET",{});
  obj.put("Contents",[obj.get("Contents"),hidden]);
  page.createAnnotation("Text").setContents("Confidential note");
  const bytes=source.saveToBuffer("compress");
  pages=await call("open",bytes.asUint8Array().slice());
  bytes.destroy();page.destroy();source.destroy();
});

test("a second document cannot leak the first document into another session",async()=>{
  await assert.rejects(call("open", demo), /new worker/);
  assert.equal(pages.length,2);
});

test("source warnings flag hidden and annotated page content",async()=>{
  assert.ok(pages[0].warnings.includes("Invisible text or OCR"));
  assert.ok(pages[0].warnings.includes("Comments or annotations omitted"));
  const view=await call("view",{index:0,scale:1,final:false});
  assert.match(view.text,/HiddenValue/);
});

test("a failed plan blocks a subsequent build",async()=>{
  await assert.rejects(call("plan",{...profile,patterns:["invalid"]}));
  await assert.rejects(call("build",{dpi:144,omit:[]}),/Add a mark/);
});

test("build refuses missing marks, invalid rules and unsupported resolution",async()=>{

  const none=await call("plan",{...emptyRules(),terms:["unknown"]});
  assert.deepEqual(none.terms,[0]);
  await assert.rejects(call("build",{dpi:144,omit:[]}),/Add a mark/);
  await call("plan",profile);
  await assert.rejects(call("build",{dpi:72,omit:[]}),/resolution/);
  await assert.rejects(call("plan",{...profile,areas:[{page:3,box:[0,0,1,1]}]}));
  await assert.rejects(call("build",{dpi:144,omit:[]}),/Add a mark/);
});

test("redact, rebuild, search and discard without stale results",async()=>{

  const view={index:0,scale:1,final:false};
  const original=await call("view",view);
  assert.match(original.text,/Casey Reed/);
  const plan=await call("plan",profile);
  assert.equal(plan.total,10);
  assert.deepEqual(plan.terms,[3]);
  assert.equal(plan.counts.email,3);
  const {bytes,noText}=await call("build",{dpi:144,omit:[]});
  assert.equal(Buffer.from(bytes.subarray(0,5)).toString(),"%PDF-");
  assert.deepEqual(noText,[]);
  assert.deepEqual(await call("search","casey"),[]);
  assert.deepEqual(await call("search","INSPECTION NOTES"),[1,2]);
  const output=await call("view",{...view,final:true});
  assert.doesNotMatch(output.text,/HiddenValue|Confidential note|casey|example\.|555-0146/i);
  assert.notDeepEqual(original.png,output.png);
  await call("discard");
  assert.deepEqual(await call("search","inspection notes"),[]);
});

test("repeating and page-specific marks scale correctly and all layers can be omitted",async()=>{
  const [p]=pages;
  const {sets}=await call("plan",{...emptyRules(),areas:[
    {page:"all",box:[0,0.5,1,1]}, {page:2,box:[0,0,1,0.5]}
  ]});
  assert.deepEqual(sets.map(s=>s.length),[1,2]);
  assert.deepEqual(sets[0][0].box,[0,p.h/2,p.w,p.h]);
  const {noText}=await call("build",{dpi:144,omit:[0]});
  assert.deepEqual(noText,[1,2]);
  assert.deepEqual(await call("search","Mossfield"),[]);
});

test("an unmarked extract needs an explicit selection and confirmation",async()=>{
  await call("plan",emptyRules());
  const options={dpi:144,omit:[],allowUnmarked:true};
  await assert.rejects(call("build",options),/Add a mark/);
  for(const range of ["","2-1","0","2,3"])await assert.rejects(call("build",{...options,range}));
  const {bytes,selected}=await call("build",{...options,range:"2"});
  assert.deepEqual(selected,[1]);
  const extract=new PDFDocument(bytes);
  assert.equal(extract.countPages(),1);
  extract.destroy();
  assert.deepEqual(await call("search","project handover"),[1]);
  assert.deepEqual(await call("search","site visit record"),[]);
  await call("plan",{...emptyRules(),areas:[{page:1,box:[0,0,1,1]}]});
  await assert.rejects(call("build",{...options,range:"2",allowUnmarked:false}),/Add a mark/);
});

test("selected page keeps its original boxes and search omission",async()=>{
  const options={dpi:144,omit:[0],range:"2,2-2"};
  await call("plan",{...emptyRules(),areas:[{page:2,box:[0,0,1,0.5]}]});
  const {noText}=await call("build",options);
  assert.deepEqual(noText,[]);
  assert.deepEqual(await call("search","Morgan"),[]);
  assert.deepEqual(await call("search","Next steps"),[1]);
  assert.deepEqual((await call("build",{...options,omit:[1]})).noText,[1]);
  assert.deepEqual(await call("search","Next steps"),[]);
});

test("offline English OCR uses visible pixels and rebuilds marked search text",async()=>{
  const {gunzipSync}=await import("node:zlib");
  self.ocrAssets=async()=>[
    readFileSync("node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm"),
    gunzipSync(readFileSync("node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz"))
  ];
  await assert.rejects(call("scan",[]),/Select pages/);
  const result=await call("scan",[0]);
  assert.ok(result[0].words>30);
  assert.equal(result[1].words,undefined);
  assert.match(await call("ocrText",0),/Casey Reed/i);
  assert.doesNotMatch(await call("ocrText",0),/HiddenValue/);
  await assert.rejects(call("scan",[0]),/Select pages/);
  await call("plan",{...emptyRules(),terms:["casey","Reed"]});
  const output=await call("build",{dpi:216,omit:[]});
  assert.deepEqual(output.noText,[]);
  assert.deepEqual(await call("search","inspection notes"),[1,2]);
  assert.deepEqual(await call("search","Casey"),[]);
  await call("plan",{...emptyRules(),areas:[{page:2,box:[0,0,1,1]}]});
  assert.deepEqual((await call("build",{dpi:144,omit:[]})).noText,[2]);
  assert.deepEqual(await call("search","Casey"),[1]);
});
