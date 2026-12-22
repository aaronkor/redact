// SPDX-License-Identifier: AGPL-3.0-or-later
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkRules, emptyRules, findMatches, pageIndices } from "../src/rules.js";

test("page selection handles single pages, ranges, overlap and original order",()=>{
  assert.deepEqual(pageIndices(null,3),[0,1,2]);
  assert.deepEqual(pageIndices("100",100),[99]);
  assert.deepEqual(pageIndices("1-1",1),[0]);
  assert.deepEqual(pageIndices("6, 03 - 5, 1, 4–6, 8—9, 1",10),[0,2,3,4,5,7,8]);
  assert.equal(pageIndices("1-500",500).length,500);
});

test("an invalid selection never falls back to a complete or partial document",()=>{
  for(const bad of [""," ",true,[],0,"0","-1","1,","1,,3","1, 4-2","1-","1-9","3-4-5",
    "1-0","2.5","3e0","1 2","all","1, 9007199254740993","1".repeat(5001)]){
    assert.throws(()=>pageIndices(bad,5));
  }
});

function matches(input, changes) {
  const results = [];
  const rules = checkRules({ ...emptyRules(), ...changes });
  findMatches(input, rules, (a, b, id) => results.push([id, input.slice(a,b)]));
  return results;
}

test("the bundled profile is valid and starts without area rules", () => {
  const r = checkRules(JSON.parse(readFileSync("sample-rules.json","utf8")), 2);
  assert.equal(r.areas.length, 0);
  assert.deepEqual(r.terms, ["Casey Reed"]);
});

test("terms retain their original offsets across multiline and mixed case text", () => {
  assert.deepEqual(matches("㊙  Casey\nREED  and casey reed", {terms:["Casey Reed"]}),
    [[0,"Casey\nREED"], [0,"casey reed"]]);
});

test("overlapping terms and metacharacters are literal", () => {
  assert.deepEqual(matches("banana (a*)", {terms:["ana","(a*)"]}),
    [[0,"ana"],[0,"ana"],[1,"(a*)"]]);
});

test("each built-in detector recognises its example", () => {
  for (const [id, example] of Object.entries({
    email:"pat+work@example.org", phone:"+1 (202) 555-0146", long_number:"8401-2501"
  })) assert.deepEqual(matches(example, {patterns:[id]}), [[id,example]]);
});

const found=(input,rule)=>matches(input,typeof rule==="string"&&["email","phone","long_number"].includes(rule)?
  {patterns:[rule]}:{terms:[rule]}).map(m=>m[1]);

test("patterns continue across one line break",()=>{
  for(const [rule,before,value,after] of [
    ["phone","Call ","(202) 555-\n0146"," today"],["phone","","(202)\n555-0146",""],["phone","","202 555\n0146",""],
    ["phone","Call ","202555\n0146"," now"],["phone","","+44 20 7946\n0958",""],["phone","","(202) 555- \n 0146",""],
    ["email","Mail ","casey.reed@exam\nple.org"," now"],["email","","casey\n@example.org",""],
    ["email","","casey@example.\norg",""],["email","","casey@example\n.org",""],["email","","casey@exam-\nple.org",""],
    ["email","","casey_\nreed@example.org",""],["email","","casey@mail.example.\norg.uk",""],
    ["long_number","","8439 4136\n2001",""],["long_number","Account ","8439413\n62001"," closed"],
    ["long_number","","8439-\n4136-2001",""],["long_number","","8439\n4136 2001",""]
  ])assert.deepEqual(found(before+value+after,rule),[value]);
});

test("separate values on neighbouring lines are not joined",()=>{
  for(const [rule,input,...expected] of [
    ["phone","2019\n2020\n2021"],["long_number","2019\n2020\n2021"],["long_number","120000\n135000\n99"],
    ["phone","in 2019.\n2020 was good"],["long_number","Total 1200\n1350"],["phone","Fees 12,500.00\n13,400.00"],
    ["phone","Rent 1250.00\n1300.00"],["phone","202 555\n\n0146"],
    ["phone","(202) 555-0146\n(202) 555-0199","(202) 555-0146","(202) 555-0199"],
    ["phone","Tel (202) 555-0146\n1200 Main Street","(202) 555-0146"],
    ["phone","Room 12345\n(202) 555-0146","(202) 555-0146"],
    ["email","Mail casey@example.org.\nThank you","casey@example.org"],
    ["email","Contact\ncasey@example.org","casey@example.org"]
  ])assert.deepEqual(found(input,rule),expected,input);
});

test("typographic hyphens, apostrophes and accents match plain ones",()=>{
  for(const c of "\u2010\u2011\u2012\u2013\u2014\u2212")
    for(const [rule,value] of [["phone","202"+c+"555"+c+"0146"],["long_number","8439"+c+"4136"],["A-17","A"+c+"17"]])
      assert.deepEqual(found("x "+value,rule),[value]);
  assert.deepEqual(found("pat.o\u2019brien@example.org","email"),["pat.o\u2019brien@example.org"]);
  for(const [text,term] of [["O\u2019Brien","O'Brien"],["O'Brien","O\u2019Brien"],["Jose\u0301 Ruiz","Jos\u00e9 Ruiz"],
    ["Jos\u00e9 Ruiz","Jose\u0301 Ruiz"],["Jose Ruiz","Jos\u00e9 Ruiz"],["Jos\u00e9 Ruiz","Jose Ruiz"]])
    assert.deepEqual(found("\u{1f600} "+text+" left",term),[text]);
  assert.deepEqual(found("\uac01","\uac00"),[],"a Korean syllable is not matched by part of it");
});

test("a term matches when a line break hyphenates it",()=>{
  for(const [text,term] of [["Casey Ree-\nd","Casey Reed"],["Casey Ree\u2010 \nd","Casey Reed"],["Casey Ree\u00ad\nd","Casey Reed"],
    ["Mary-\nJane","Mary-Jane"],["Mary-\nJane","MaryJane"]])assert.deepEqual(found(text+" is",term),[text]);
  assert.deepEqual(found("re-sign","resign"),[]);
});

test("matching stays fast on long and repetitive text",()=>{
  const start=performance.now();
  for(const text of ["a".repeat(99000)+"\n","1 ".repeat(49000)+"\n","a.".repeat(49000)+"@","1\n".repeat(49000),"a@a.".repeat(24000)])
    matches(text,{patterns:["email","phone","long_number"],terms:["Casey Reed"]});
  assert.ok(performance.now()-start<10000);
});

test("malformed and unsupported profiles fail before matching", () => {
  for (const patch of [
    {version:2},{script:"ignored"},{patterns:["email","email"]},{patterns:["custom"]},
    {terms:[""]},{terms:["abc\nxyz"]},{areas:[{page:3,box:[0,0,1,1]}]},
    {areas:[{page:"all",box:[0,0,1,2]}]},{areas:[{page:2,box:[0,0,0,1]}]}
  ]) assert.throws(() => checkRules({...emptyRules(), ...patch},2));
});

test("zero-width characters, typographic dashes and compatibility glyphs match", () => {
  const original = "oﬃce–A\u200b17";
  assert.deepEqual(matches("😀 " + original, {terms:["OFFICE-A17"]}), [[0,original]]);
});

test("boundary values for normalized rectangles and term lengths", () => {
  const rules = {...emptyRules(), areas:[{page:"all",box:[0,0,1,1]}, {page:1,box:[0.2,0.3,0.4,0.5]}]};
  assert.equal(checkRules(rules,1), rules);
  for (const box of [[0,0,NaN,1], [-1,0,1,1], [0,0,1], [0,0,1,"1"], [0,1,1,0]]) {
    assert.throws(()=>checkRules({...rules,areas:[{page:1,box}]}));
  }
  checkRules({...rules,terms:["a".repeat(300)]});
  for (const terms of [["a".repeat(301)], Array(501).fill("a"), ["\u200B"], [null]]) {
    assert.throws(()=>checkRules({...rules,terms}));
  }
});

test("disabled detectors leave text untouched and short numbers are ignored", () => {
  assert.deepEqual(matches("x@example.net 123456789", {}), []);
  assert.deepEqual(matches("123456", {patterns:["phone","long_number"]}), []);
});

test("OCR keeps page coordinates and word boundaries for partial matches",async()=>{
  const {parseWords}=await import("../src/ocr.js");
  const row=(n,word,x)=>[5,1,1,1,n,1,x,40,120,32,70,word].join("\t");
  const {str,chars,uncertain}=parseWords([row(1,"VIP",24),row(1,"CLIENT",160),
    row(2,"SECOND",24),row(2,"invalid",-1)].join("\n"),4,400,400);
  assert.equal(str,"VIP CLIENT\nSECOND");
  assert.equal(uncertain,3);
  assert.deepEqual(chars[5].box,[40,10,70,18]);
  assert.equal(chars[4].box,chars[9].box);
});
