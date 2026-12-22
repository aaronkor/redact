// SPDX-License-Identifier: AGPL-3.0-or-later
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkRules, emptyRules, findMatches } from "../src/rules.js";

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

test("malformed and unsupported profiles fail before matching", () => {
  for (const patch of [
    {version:2},{script:"ignored"},{patterns:["email","email"]},{patterns:["custom"]},
    {terms:[""]},{terms:["abc\nxyz"]},{areas:[{page:3,box:[0,0,1,1]}]},
    {areas:[{page:"all",box:[0,0,1,2]}]},{areas:[{page:2,box:[0,0,0,1]}]}
  ]) assert.throws(() => checkRules({...emptyRules(), ...patch},2));
});
