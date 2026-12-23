// SPDX-License-Identifier: AGPL-3.0-or-later
import test from "node:test";
import assert from "node:assert/strict";
import {create,exists,forget,unlock} from "../src/vault.js";

const NAME="redact-saved-work", phrase="four fictional garden words";
function memory(){
  const map=new Map();
  return {map,getItem:k=>map.get(k)??null,setItem:(k,v)=>{map.set(k,v);},removeItem:k=>{map.delete(k);}};
}
const work={rules:{terms:["Casey Reed"]},range:"1, 3-5"};

test("work comes back with the passphrase and storage shows none of it",async()=>{
  const storage=memory(), vault=await create(storage,phrase);
  await vault.put("file-one",work);
  const raw=storage.getItem(NAME);
  assert.deepEqual([...storage.map.keys()],[NAME]);
  assert.deepEqual(Object.keys(JSON.parse(raw)),["version","salt","iv","data"]);
  for(const text of [raw,Buffer.from(JSON.parse(raw).data,"base64").toString("latin1")])
    assert.doesNotMatch(text,/Casey|Reed|terms|file-one|garden/);
  const again=await unlock(storage,phrase);
  assert.deepEqual(await again.get("file-one"),work);
  assert.equal(await again.get("file-two"),null);
});

test("a wrong passphrase, changed data and short passphrases are refused",async()=>{
  const storage=memory();
  await assert.rejects(create(storage,"short"),/at least 12/);
  assert.equal(exists(storage),false);
  await assert.rejects(unlock(storage,phrase),/no saved work/);
  const vault=await create(storage,phrase);
  await vault.put("a",work);
  await assert.rejects(create(storage,phrase),/already exists/);
  await assert.rejects(unlock(storage,phrase+" "),/does not open/);
  const good=storage.getItem(NAME), record=JSON.parse(good);
  const data=Buffer.from(record.data,"base64");data[5]^=1;
  storage.setItem(NAME,JSON.stringify({...record,data:data.toString("base64")}));
  await assert.rejects(unlock(storage,phrase),/does not open/);
  for(const bad of ["nonsense",JSON.stringify({...record,version:2}),"{}"]){
    storage.setItem(NAME,bad);
    await assert.rejects(unlock(storage,phrase),/damaged or from another version/);
  }
});

test("every save uses a new iv and every passphrase a new salt",async()=>{
  const storage=memory(), vault=await create(storage,phrase), seen=new Set();
  const salt=JSON.parse(storage.getItem(NAME)).salt;
  for(let i=0;i<5;i++){await vault.put("a",work);seen.add(JSON.parse(storage.getItem(NAME)).iv);}
  assert.equal(seen.size,5);
  forget(storage);
  await create(storage,phrase);
  assert.notEqual(JSON.parse(storage.getItem(NAME)).salt,salt);
});

test("forgotten work stays gone, also when another tab still has the key",async()=>{
  const storage=memory(), vault=await create(storage,phrase);
  await vault.put("a",work);
  forget(storage);
  assert.equal(storage.map.size,0);
  await assert.rejects(vault.put("a",work),/removed in another tab/);
  assert.equal(storage.map.size,0);
  await create(storage,"another fictional phrase");
  await assert.rejects(vault.put("a",work),/replaced in another tab/);
});

test("two tabs keep each other's files, and only the latest 20 stay",async()=>{
  const storage=memory(), one=await create(storage,phrase), two=await unlock(storage,phrase);
  await Promise.all([one.put("a",{n:1}),two.put("b",{n:2}),one.put("c",{n:3})]);
  assert.deepEqual([await two.get("a"),await one.get("b"),await two.get("c")],[{n:1},{n:2},{n:3}]);
  await two.put("b",null);
  assert.equal(await one.get("b"),null);
  for(let i=0;i<20;i++)await one.put("f"+i,{i});
  assert.equal(await one.get("a"),null);
  assert.deepEqual(await one.get("f0"),{i:0});
});

test("a full browser store is reported and keeps the last saved work",async()=>{
  const storage=memory(), vault=await create(storage,phrase);
  await vault.put("a",work);
  const set=storage.setItem;
  storage.setItem=()=>{throw new Error("QuotaExceededError");};
  await assert.rejects(vault.put("a",{n:1}),/no room/);
  storage.setItem=set;
  assert.deepEqual(await vault.get("a"),work);
});
