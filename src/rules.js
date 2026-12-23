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
// Fold a character so that typographic variants compare equal. Accents are
// removed, so a name matches with a precomposed, separate or missing accent.
const DASH=/[\u2010-\u2015\u2043\u2212]/gu, APOSTROPHE=/[\u0060\u00b4\u2018-\u201b\u02b9-\u02bd\u2032\u2035]/gu;
const IGNORED=/[\u0300-\u036f\u00ad\u200b-\u200f\u2060\ufeff]/gu;
const fold=s=>s.replace(APOSTROPHE,"'").normalize("NFKD").toLowerCase().normalize("NFKD")
  .replace(IGNORED,"").normalize("NFC").replace(DASH,"-").replace(/[\u201c-\u201f]/gu,'"').replace(/[^\S\n]/gu," ");
export const compact=s=>fold(s).replace(/\s/gu,"");
// Keep the UTF-16 offset of the source character for every folded character.
function mapped(str,change){
  let text="", offsets=[], pos=0;
  for(const c of str){
    const v=change(c);
    for(let j=0;j<v.length;j++)offsets.push(pos);
    text+=v;pos+=c.length;
  }
  offsets.push(pos);
  return {text,offsets};
}
const regex={
  email:/[a-z0-9.!#$%&'*+\/=?^_`{|}~-]{1,128}@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63}){1,15}/gu,
  phone:/(?<!\d)(?:\+ ?)?\(?(?:\d[(). -]{0,3}){6,14}\d(?!\d)/gu,
  long_number:/\d(?:[ -]?\d){7,}/gu
};
// The parts of an email or number on each side of a line break.
const LOCAL="[a-z0-9.!#$%&'*+\\/=?^_`{|}~-]{1,128}";
const EMAIL_BREAKS=[
  // casey@exam|ple.org, casey@|example.org and casey@example|.org
  [new RegExp(LOCAL+"@[a-z0-9-]{0,63}$","u"),/^[a-z0-9-]{0,63}(?:\.[a-z0-9-]{1,63}){1,15}/u],
  // casey|@example.org
  [new RegExp(LOCAL+"$","u"),/^@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63}){1,15}/u],
  // casey@example.|org and casey@example.o|rg
  [new RegExp(LOCAL+"@[a-z0-9-]{1,63}\\.[a-z0-9]?$","u"),/^[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63}){0,14}/u],
  // casey@mail.example.|org.uk. A dot must follow, as the first line may simply end a sentence.
  [new RegExp(LOCAL+"@[a-z0-9-]{1,63}(?:\\.[a-z0-9-]{1,63}){1,14}\\.$","u"),/^[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63}){1,14}/u],
  // casey_|reed@example.org
  [new RegExp("[a-z0-9.!#$%&'*+\\/=?^_`{|}~-]{0,127}[._+-]$","u"),new RegExp("^"+LOCAL+"@[a-z0-9-]{1,63}(?:\\.[a-z0-9-]{1,63}){1,15}","u")]
];
const digits=s=>s.replace(/\D/gu,"").length;
const groups=s=>s.match(/\d+/gu).map(g=>g.length);
// A line break also separates table cells. Join numbers only when something
// besides the digits suggests that one number continues on the next line.
function joinNumber(kind,before,after){
  const left=/(?:\+ ?)?\(?(?:\d[(). -]{0,3})+$/u.exec(before)?.[0];
  const right=/^[-(]?(?:\d[(). -]{0,3})*\d/u.exec(after)?.[0];
  if(!left||!right)return null;
  // Amounts in a column, such as 12,500.00 above 13,400.00, are separate numbers.
  const amount=/^\d+\.\d\d$/u;
  if(/\d,$/u.test(before.slice(0,-left.length))||/^,\d/u.test(after.slice(right.length))||
    amount.test(left)&&amount.test(right))return null;
  const a=groups(left),b=groups(right),nl=digits(left),nr=digits(right);
  const wrapped=before.length>left.length&&(nl>4||nr>7);
  const dashed=/-\s*$/u.test(left)||right[0]==="-";
  if(kind==="phone"){
    // A complete phone number does not continue unless a hyphen says so.
    if(!dashed&&(nl>=10||/(?:^|,)3,4$/u.test(a.join(","))||/^3,3,4(?:,|$)/u.test(b.join(","))))return null;
    // Take whole digit groups while the total stays within a phone number.
    const parts=[...right.matchAll(/[-(]?\d+/gu)].map(m=>m.index+m[0].length);
    const ends=parts.filter(end=>{const n=nl+digits(right.slice(0,end));return n>=7&&n<=15;});
    if(!ends.length)return null;
    const shape=ends.find(end=>/(?:^|,)3,3,4$/u.test([...a,...groups(right.slice(0,end))].join(",")));
    if(shape!==undefined)return [left.length,shape];
    return dashed||wrapped||/[+()]/u.test(left)?[left.length,ends.at(-1)]:null;
  }
  if(/[^\d -]/u.test(left.trim())||nl+nr<8)return null;
  const end=/^-?\d(?:[ -]?\d)*/u.exec(right)?.[0].length;
  // 8439 4136|2001 and 8439|4136 2001 keep the same group size.
  const even=(a.length>1||b.length>1&&nr>7)&&a.at(-1)===b[0];
  return end&&(dashed||wrapped||even)?[left.length,end]:null;
}
function* acrossLines(kind,text){
  for(let at=text.indexOf("\n");at>=0;at=text.indexOf("\n",at+1)){
    const line=text.slice(Math.max(text.lastIndexOf("\n",at-1)+1,at-400),at), before=line.trimEnd();
    const next=text.slice(at+1,at+401), after=next.trimStart();
    const start=at-line.length+before.length, end=at+1+next.length-after.length;
    if(!before||!after||text.slice(at+1,end).includes("\n"))continue;
    // Only a hyphen that the line break itself added may be dropped.
    if(kind==="email"){
      for(const [l,r] of EMAIL_BREAKS){
        const a=l.exec(before),b=r.exec(after.split("\n",1)[0]);
        if(a&&b){yield [start-a[0].length,end+b[0].length];break;}
      }
    }else{
      const join=joinNumber(kind,before,after.split("\n",1)[0]);
      if(join)yield [start-join[0],end+join[1]];
    }
  }
}
// Report each stretch of text once, however many ways it matched.
export function merge(ranges){
  const out=[];
  for(const [a,b] of ranges.sort((x,y)=>x[0]-y[0]||y[1]-x[1])){
    if(out.length&&a<out.at(-1)[1])out.at(-1)[1]=Math.max(out.at(-1)[1],b);
    else out.push([a,b]);
  }
  return out;
}
// Positions are UTF-16 offsets into the original string, also used by the glyph map.
export function findMatches(str,rules,hit) {
  if(rules.patterns.length){
    const {text,offsets}=mapped(str,fold);
    for(const p of rules.patterns){
      const ranges=Array.from(text.matchAll(regex[p]),m=>[m.index,m.index+m[0].length]);
      ranges.push(...acrossLines(p,text));
      for(const [a,b] of merge(ranges))hit(offsets[a],offsets[b-1]+1,p);
    }
  }
  if(!rules.terms.length) return;
  // A hyphen at the end of a line may belong to the term or to the line break.
  const broken=/(?<=[^\s])(?:[\u00ad\u2010-\u2015\u2043\u2212-])(?=[^\S\n]*\n)/gu;
  const views=[mapped(str,compact)];
  const joined=str.replace(broken,"\u200b");
  if(joined!==str)views.push(mapped(joined,compact));
  for(const [id,t] of rules.terms.entries()){
    const term=compact(t), seen=new Set();
    if(!term) continue;
    for(const {text,offsets} of views)for(let start=0;;){
      const i=text.indexOf(term,start);
      if(i<0) break;
      const a=offsets[i], b=offsets[i+term.length-1]+1;
      if(!seen.has(a+"/"+b)){seen.add(a+"/"+b);hit(a,b,id);}
      start=i+1;
    }
  }
}
