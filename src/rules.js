// SPDX-License-Identifier: AGPL-3.0-or-later
export const kinds = ["email","phone","long_number"];
// Null means all pages. An empty custom range must never default to all.
// Return zero-based source indices in document order, once per page.
export function pageIndices(range,count){
  const all=Array.from({length:count},(_,i)=>i);
  if(range===null)return all;
  if(typeof range!=="string"||!range.trim())throw new Error("Enter at least one page number.");
  if(range.length>5000)throw new Error("Shorten the page list to 5,000 characters.");
  const selected=new Set();
  for(const part of range.split(",")){
    const match=/^(\d+)(?:\s*[-–—]\s*(\d+))?$/.exec(part.trim());
    if(!match)throw new Error("Use numbers or ranges separated by commas, such as 1, 3-5, 9.");
    const start=Number(match[1]),end=Number(match[2]??match[1]);
    if(start<1||start>count||end<1||end>count)throw new Error("Choose pages from 1 to "+count+".");
    if(start>end)throw new Error("Start each range with the lower page number.");
    for(let i=start-1;i<end;i++)selected.add(i);
  }
  return all.filter(i=>selected.has(i));
}
export function emptyRules(){ return {version:1,patterns:[],terms:[],areas:[]}; }
export function checkRules(r, pages=Infinity) {
  function check(ok, msg){ if(!ok) throw new Error(msg); }
  const exact=(obj,keys)=>obj && typeof obj==="object" && !Array.isArray(obj) &&
    Object.keys(obj).sort().join("|")===keys.slice().sort().join("|") &&
    keys.every(k=>Object.hasOwn(obj,k));
  check(exact(r, Object.keys(emptyRules())) && r.version===1,
    "Use four fields only – version (1), patterns, terms and areas.");
  check(Array.isArray(r.patterns) && r.patterns.every(p=>kinds.includes(p)) && new Set(r.patterns).size===r.patterns.length,
    "Use each pattern at most once. Supported names are email, phone and long_number.");
  check(Array.isArray(r.terms) && r.terms.length<=500 && r.terms.every(t=>typeof t==="string" && t.trim() &&
    t.length<=300 && !/[\u0000-\u001f\u007f]/u.test(t) && compact(t).length),
    "Use up to 500 nonempty single-line terms of at most 300 characters each.");
  check(Array.isArray(r.areas) && r.areas.length<=3000, "Use a list of up to 3,000 areas.");
  for(const [i,a] of r.areas.entries()) {
    check(exact(a,["page","box"]) && (a.page==="all" || (Number.isInteger(a.page) && a.page>=1 && a.page<=pages)),
      'Check area '+(i+1)+'. Set page to a valid page number or "all".');
    const b=a.box;
    check(Array.isArray(b) && b.length===4 && b.every(x=>Number.isFinite(x)&&x>=0&&x<=1)
      && b[2]>b[0] && b[3]>b[1], "Check area "+(i+1)+". Use a box of [left, top, right, bottom] from 0 to 1.");
  }
  return r;
}
const compact=s=>s.normalize("NFKC").toLowerCase().replace(/[\s\u00ad\u200b-\u200f\u2060\ufeff]/gu,"").replace(/[\u2010-\u2015]/gu,"-");
const regex={
  email:/[a-z0-9.!#$%&'*+\/=?^_`{|}~-]{1,128}@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63}){1,15}/giu,
  phone:/(?<![\d])(?:\+\s?)?\(?(?:\d[(). \u00a0\-]{0,3}){6,14}\d(?!\d)/gu,
  long_number:/\d(?:[ \u00a0-]?\d){7,}/gu
};
// Positions are UTF-16 offsets into the original string, also used by the glyph map.
export function findMatches(str,rules,hit) {
  for(const p of rules.patterns)
    for(const m of str.matchAll(regex[p])) hit(m.index,m.index+m[0].length,p);
  if(!rules.terms.length) return;
  let flat="", offsets=[], pos=0;
  for(const c of str) {
    const v=compact(c);
    for(let j=0;j<v.length;j++) offsets.push(pos);
    flat+=v; pos+=c.length;
  }
  for(const [id,t] of rules.terms.entries()){
    const term=Array.from(t,compact).join("");
    if(!term) continue;
    for(let start=0;;){
      const i=flat.indexOf(term,start);
      if(i<0) break;
      hit(offsets[i],offsets[i+term.length-1]+1,id);
      start=i+1;
    }
  }
}
