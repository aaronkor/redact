// SPDX-License-Identifier: AGPL-3.0-or-later
import test from "node:test";
import assert from "node:assert/strict";
import {PDFDocument} from "mupdf";
import {emptyRules} from "../src/rules.js";

const messages=[];
globalThis.self={};
globalThis.postMessage=message=>messages.push(message);
await import("../src/worker.js");
async function call(op,arg){
  messages.length=0;
  await self.onmessage({data:{id:1,op,arg}});
  const {error,value}=messages.at(-1);
  if(error)throw new Error(error);
  return value;
}

test("wrapped values are removed and lines that meet afterwards do not block saving",async()=>{
  const doc=new PDFDocument();
  const resources=doc.addObject({Font:{F:{Type:"Font",Subtype:"Type1",BaseFont:"Helvetica",Encoding:"WinAnsiEncoding"}}});
  const page=(...lines)=>doc.insertPage(-1,doc.addPage([0,0,420,300],0,resources,
    lines.map(([t,y])=>`BT /F 14 Tf 60 ${y} Td (${t}) Tj ET\n`).join("")));
  page(["Call Pat on \\(202\\) 555-",260],["0146 or mail casey.reed@exam",228],["ple.org about account 8439 4136",196],
    ["2001 9377 this week.",164],["Written by Pat O\\222Bri-",132],["en for the archive.",100]);
  // Removing the name brings 84394 and 20011 together. They are not one number.
  page(["Order 84394",200],["Casey Reed",100],["20011 boxes",180]);
  await call("open",doc.saveToBuffer("").asUint8Array().slice());
  doc.destroy();
  const {counts,terms}=await call("plan",{...emptyRules(),patterns:["email","phone","long_number"],terms:["O'Brien","Casey Reed"]});
  assert.deepEqual([counts.email,counts.long_number,terms],[1,1,[1,1]]);
  assert.ok(counts.phone>=1);
  await call("build",{dpi:144,omit:[]});
  const text=async index=>(await call("view",{index,scale:0.2,final:true})).text;
  const first=await text(0);
  assert.doesNotMatch(first,/202|555|0146|casey|exam|ple\.org|8439|4136|2001|9377|Bri|\ben\b/);
  assert.match(first,/Call Pat on[^]*about account[^]*this week[^]*for the archive/);
  assert.match(await text(1),/84394[^]*20011 boxes/);
});
