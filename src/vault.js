// SPDX-License-Identifier: AGPL-3.0-or-later
// Optional saved work. One encrypted record holds everything, so storage shows
// only that a record exists and roughly how large it is.
const NAME="redact-saved-work", ITERATIONS=600000, FILES=20;
export const MIN_LENGTH=12;
const label=new TextEncoder().encode(NAME+"/1");
const encode=bytes=>{let s="";for(const b of bytes)s+=String.fromCharCode(b);return btoa(s);};
const decode=text=>Uint8Array.from(atob(text),c=>c.charCodeAt(0));
export const exists=storage=>storage.getItem(NAME)!==null;
export const forget=storage=>storage.removeItem(NAME);
// The key stays in memory and cannot be exported.
async function derive(passphrase,salt){
  const secret=await crypto.subtle.importKey("raw",new TextEncoder().encode(passphrase.normalize("NFKC")),"PBKDF2",false,["deriveKey"]);
  return crypto.subtle.deriveKey({name:"PBKDF2",hash:"SHA-256",salt,iterations:ITERATIONS},secret,
    {name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
}
function parse(raw){
  const {version,salt,iv,data}=JSON.parse(raw);
  if(version!==1)throw new Error("Unknown version");
  return {salt,iv:decode(iv),data:decode(data)};
}
async function unseal(key,raw){
  const {iv,data}=parse(raw);
  const bytes=await crypto.subtle.decrypt({name:"AES-GCM",iv,additionalData:label},key,data);
  return JSON.parse(new TextDecoder().decode(bytes));
}
async function seal(key,salt,files){
  // A key must never encrypt two records with the same iv.
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const data=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:label},key,new TextEncoder().encode(JSON.stringify(files)));
  return JSON.stringify({version:1,salt,iv:encode(iv),data:encode(new Uint8Array(data))});
}
function connect(storage,key,salt){
  async function read(){
    const raw=storage.getItem(NAME);
    if(raw===null)throw new Error("Saved work was removed in another tab.");
    try{return {raw,files:await unseal(key,raw)};}
    catch{throw new Error("Saved work was replaced in another tab.");}
  }
  return {
    async get(id){return (await read()).files.find(f=>f.id===id)?.work??null;},
    // Pass null to remove the work on one file. Keep changes from other tabs.
    async put(id,work){
      for(let n=0;n<20;n++){
        const {raw,files}=await read();
        const others=files.filter(f=>f.id!==id);
        if(!work&&others.length===files.length)return;
        const next=await seal(key,salt,work?[{id,work},...others].slice(0,FILES):others);
        if(storage.getItem(NAME)!==raw)continue;
        try{storage.setItem(NAME,next);}
        catch{throw new Error("This browser has no room to save your work.");}
        return;
      }
      throw new Error("Another tab keeps changing the saved work.");
    }
  };
}
export async function create(storage,passphrase){
  if(passphrase.length<MIN_LENGTH)throw new Error("Use at least "+MIN_LENGTH+" characters.");
  const salt=encode(crypto.getRandomValues(new Uint8Array(16)));
  const key=await derive(passphrase,decode(salt)), empty=await seal(key,salt,[]);
  if(exists(storage))throw new Error("Saved work already exists on this device. Unlock it instead.");
  storage.setItem(NAME,empty);
  return connect(storage,key,salt);
}
export async function unlock(storage,passphrase){
  const raw=storage.getItem(NAME);
  if(raw===null)throw new Error("There is no saved work on this device.");
  let salt;
  try{salt=parse(raw).salt;decode(salt);}
  catch{throw new Error("The saved work is damaged or from another version.");}
  const key=await derive(passphrase,decode(salt));
  try{await unseal(key,raw);}
  catch{throw new Error("That passphrase does not open the saved work.");}
  return connect(storage,key,salt);
}
