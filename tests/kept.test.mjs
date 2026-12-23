// SPDX-License-Identifier: AGPL-3.0-or-later
import test, {before} from "node:test";
import assert from "node:assert/strict";
import {PDFDocument} from "mupdf";
import {emptyRules} from "../src/rules.js";

// Users can keep single detected spots visible. Everything else must stay redacted.
const messages=[];
async function call(op,arg){
  messages.length=0;
  await self.onmessage({data:{id:1,op,arg}});
  const {error,value}=messages.at(-1);
  if(error)throw new Error(error);
  return value;
}
const rules={...emptyRules(),patterns:["email","phone","long_number"],terms:["Casey Reed","Reed","North Lake","SECRET"]};
const keepSpot=(plan,page,text,nth=0)=>{
  const {start,end,text:found}=plan.spots[page-1].filter(s=>s.text===text)[nth];
  return {page,start,end,text:found};
};
const build=arg=>call("build",{dpi:144,omit:[],...arg});
const text=async index=>(await call("view",{index,scale:0.2,final:true})).text;

before(async()=>{
  globalThis.self={};
  globalThis.postMessage=message=>messages.push(message);
  await import("../src/worker.js");
  const doc=new PDFDocument();
  const resources=doc.addObject({Font:{F:{Type:"Font",Subtype:"Type1",BaseFont:"Helvetica",Encoding:"WinAnsiEncoding"}}});
  const page=(...lines)=>doc.insertPage(-1,doc.addPage([0,0,420,300],0,resources,
    lines.map(([t,y])=>`BT /F 14 Tf 60 ${y} Td (${t.replace(/[\\()]/g,"\\$&")}) Tj ET\n`).join("")));
  page(["Casey Reed wrote first.",260],["Casey Reed wrote again.",228],["Mail willReedmill@example.org now",196],["Call (202) 555-0146 today",164],["The end.",132]);
  page(["Visit North Lake soon.",260],["Then North SECRET Lake again.",228]);
  await call("open",doc.saveToBuffer("").asUint8Array().slice());
  doc.destroy();
});

test("overlapping matches form one spot",async()=>{
  const plan=await call("plan",rules);
  assert.deepEqual(plan.spots[0].map(s=>s.text),["Casey Reed","Casey Reed","willReedmill@example.org","(202) 555-0146"]);
  assert.equal(plan.total,plan.sets.flat().length);
  assert.ok(plan.spots.flat().every(s=>!s.kept));
});

test("only the chosen spot stays readable, and only after confirmation",async()=>{
  const before=await call("plan",rules);
  const plan=await call("plan",{...rules,keep:[keepSpot(before,1,"Casey Reed",1)]});
  assert.equal(plan.total,before.total-1);
  await assert.rejects(build(),/Confirm the detected text/);
  await assert.rejects(build({allowKept:2}),/Confirm the detected text/);
  await build({range:"1",allowKept:1});
  const out=await text(0);
  assert.equal(out.match(/Casey Reed/g).length,1);
  assert.match(out,/Casey Reed wrote again/);
  assert.doesNotMatch(out,/example|555|0146/);
  // The page without a kept spot needs no confirmation.
  await assert.rejects(build({range:"2",allowKept:1}),/Confirm the detected text/);
});

test("kept words with uneven letters and several lines pass the final check",async()=>{
  const plan=await call("plan",rules);
  await call("plan",{...rules,keep:[keepSpot(plan,1,"willReedmill@example.org"),keepSpot(plan,1,"(202) 555-0146")]});
  await build({range:"1",allowKept:2});
  const out=await text(0);
  assert.match(out,/willReedmill@example\.org[^]*\(202\) 555-0146/);
  assert.doesNotMatch(out,/Casey/);
});

test("a kept spot does not let the same text pass elsewhere",async()=>{
  const plan=await call("plan",rules);
  assert.equal(plan.spots[1].length,2);
  await call("plan",{...rules,keep:[keepSpot(plan,2,"North Lake")]});
  // Removing SECRET brings a second North Lake together. It must still stop the build.
  await assert.rejects(build({range:"2",allowKept:1}),/still matches the search layer on original page 2/);
});

test("a choice lapses when the text, the position or the match changes",async()=>{
  const plan=await call("plan",rules), spot=keepSpot(plan,1,"Casey Reed");
  for(const change of [{text:"Casey Rood"},{start:spot.start+1},{end:spot.end+1},{page:2}]){
    const next=await call("plan",{...rules,keep:[{...spot,...change}]});
    assert.equal(next.total,plan.total);
  }
  const wider=await call("plan",{...rules,terms:["Casey Reed wrote"],keep:[spot]});
  assert.ok(wider.spots[0].every(s=>!s.kept));
  // A new plan without the choice forgets it.
  await call("plan",{...rules,keep:[spot]});
  await call("plan",{...rules,terms:["Casey Reed"]});
  await build({range:"1"});
  assert.doesNotMatch(await text(0),/Casey/);
});

test("a drawn box still covers a kept spot",async()=>{
  const plan=await call("plan",rules);
  await call("plan",{...rules,areas:[{page:1,box:[0,0,1,0.2]}],keep:[keepSpot(plan,1,"Casey Reed")]});
  await build({range:"1",allowKept:1});
  assert.doesNotMatch(await text(0),/Casey/);
});
