// SPDX-License-Identifier: AGPL-3.0-or-later
// The core, WASM and compressed English model are build inputs. The worker
// never uses Tesseract.js's network loader, language cache or a CDN.
import TesseractCore from "tesseract.js-core/tesseract-core-simd-lstm.js";

export async function createRecognizer(wasm, model) {
  const core = await TesseractCore({wasmBinary: wasm, print(){}, printErr(){}});
  core.FS.writeFile("/eng.traineddata", model);
  const api = new core.TessBaseAPI();
  if (api.Init("/", "eng", 1) !== 0) throw new Error("English model unavailable");
  core.FS.unlink("/eng.traineddata");
  api.SetPageSegMode(3); // Automatic segmentation of upright text, no OSD.
  function read({gray,width,height},turn,scale) {
    const ptr = core._malloc(gray.length);
    if (!ptr) throw new Error("OCR allocation failed");
    try {
      core.HEAPU8.set(gray, ptr);
      api.SetImage(ptr,width,height,1,width);
      api.SetSourceResolution(Math.round(72*scale));
      if (api.Recognize(null) !== 0) throw new Error("Recognition failed");
      return parseWords(api.GetTSVText(0),scale,width,height,turn);
    } finally {
      api.Clear();
      core._free(ptr);
    }
  }
  // Pass the turn from the first recognition to read a masked page the same way.
  return (pixels, width, height, scale, turn) => {
    const upright = {gray:toGray(pixels,width*height),width,height};
    const even = evenLighting(upright,scale);
    const images = even ? [even,upright] : [upright];
    const attempt = n => images.map(image=>read(turned(image,n),n,scale)).reduce((a,b)=>b.good>a.good?b:a);
    let best = attempt(turn??0);
    if (turn===undefined && best.good<=best.words/2 && hasContrast(upright.gray)) {
      for (const n of [1,3,2]) {
        const next = attempt(n);
        if (next.good>best.good*1.5+2) best=next;
        if (best.good>best.words/2) break;
      }
    }
    return best;
  };
}

function toGray(pixels,count) {
  if (pixels.length === count) return pixels.slice();
  if (pixels.length !== 3 * count) throw new Error("Unexpected pixel format");
  const gray = new Uint8Array(count);
  for (let i=0,j=0;i<count;i++,j+=3)
    gray[i]=(77*pixels[j]+150*pixels[j+1]+29*pixels[j+2])>>8;
  return gray;
}
function hasContrast(gray) {
  let low=255, high=0;
  for (let i=0;i<gray.length;i+=7) {if(gray[i]<low)low=gray[i];if(gray[i]>high)high=gray[i];}
  return high-low>40;
}
// Turn an image clockwise by a number of quarter turns.
export function turned({gray,width,height},turn) {
  if (!turn) return {gray,width,height};
  const out=new Uint8Array(gray.length), w=turn===2?width:height;
  for (let y=0,i=0;y<height;y++) for (let x=0;x<width;x++,i++) {
    const [u,v]=turn===1?[height-1-y,x]:turn===2?[width-1-x,height-1-y]:[y,width-1-x];
    out[v*w+u]=gray[i];
  }
  return {gray:out,width:w,height:turn===2?height:width};
}
// Divide out shadows and uneven light. Return null when the light is already even.
export function evenLighting({gray,width,height},scale) {
  const size=Math.max(4,Math.round(5*scale)), cols=Math.ceil(width/size), rows=Math.ceil(height/size);
  const cells=new Float32Array(cols*rows), light=new Float32Array(cols*rows);
  for (let r=0;r<rows;r++) for (let c=0;c<cols;c++) {
    const right=Math.min(width,(c+1)*size), bottom=Math.min(height,(r+1)*size);
    let sum=0;
    for (let y=r*size;y<bottom;y++) for (let x=c*size;x<right;x++) sum+=gray[y*width+x];
    cells[r*cols+c]=sum/((right-c*size)*(bottom-r*size));
  }
  // Average about a sixth of an inch around each cell.
  for (let r=0;r<rows;r++) for (let c=0;c<cols;c++) {
    let sum=0, n=0;
    for (let y=Math.max(0,r-2);y<=Math.min(rows-1,r+2);y++)
      for (let x=Math.max(0,c-2);x<=Math.min(cols-1,c+2);x++) {sum+=cells[y*cols+x];n++;}
    light[r*cols+c]=Math.max(1,sum/n);
  }
  const sorted=light.slice().sort(), at=q=>sorted[Math.floor(q*(sorted.length-1))];
  if (at(0.1)>0.75*at(0.9)) return null;
  const ratio=new Float32Array(gray.length), counts=new Uint32Array(512);
  for (let y=0,i=0;y<height;y++) {
    const v=Math.min(rows-1,Math.max(0,(y+0.5)/size-0.5)), r=Math.floor(v), below=Math.min(rows-1,r+1), fy=v-r;
    for (let x=0;x<width;x++,i++) {
      const u=Math.min(cols-1,Math.max(0,(x+0.5)/size-0.5)), c=Math.floor(u), next=Math.min(cols-1,c+1), fx=u-c;
      const top=light[r*cols+c]*(1-fx)+light[r*cols+next]*fx, bottom=light[below*cols+c]*(1-fx)+light[below*cols+next]*fx;
      ratio[i]=gray[i]/(top*(1-fy)+bottom*fy);
      counts[Math.min(511,Math.floor(ratio[i]*256))]++;
    }
  }
  const level=q=>{let n=0,k=0;while(k<511&&(n+=counts[k])<q*gray.length)k++;return k/256;};
  const dark=level(0.01), paper=Math.max(dark+0.05,level(0.6)), out=new Uint8Array(gray.length);
  for (let i=0;i<out.length;i++) out[i]=Math.max(0,Math.min(255,255*(ratio[i]-dark)/(paper-dark)));
  return {gray:out,width,height};
}

// Tesseract word coordinates use the top-left origin of the rendered image.
// Assign every character the full word bounds so substring rules cover the
// whole token even when its glyphs have uneven spacing. The width and height
// are those of the turned image. Results use the coordinates of the page.
export function parseWords(tsv,scale,width,height,turn=0) {
  const point=(x,y)=>(turn===1?[y,width-x]:turn===2?[width-x,height-y]:turn===3?[height-y,x]:[x,y]).map(v=>v/scale);
  const dir=[[1,0],[0,-1],[-1,0],[0,1]][turn], doubts=[];
  let good=0;
  const chars=[];
  let str="", line=0, last="", words=0, uncertain=0;
  for (const row of tsv.split("\n")) {
    const f=row.split("\t");
    if (f[0]!=="5") continue;
    const word=(f[11]||"").trim();
    if (!word) continue;
    const [x,y,w,h,conf]=f.slice(6,11).map(Number);
    if (![x,y,w,h,conf].every(Number.isFinite) || w<=0 || h<=0 ||
        x<0 || y<0 || x+w>width || y+h>height) continue;
    const next=f.slice(1,5).join("/");
    if (words) { str+=next===last?" ":"\n"; chars.push(null); }
    if (next!==last) line++;
    last=next;
    const [a,b]=[point(x,y),point(x+w,y+h)];
    const box=[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[0],b[0]),Math.max(a[1],b[1])];
    const origin=point(x,y+0.92*h);
    for (const c of word) {
      const item={c,box,origin,dir,size:h/scale,line};
      for (let i=0;i<c.length;i++) chars.push(item);
    }
    words++;
    if (conf<75) {uncertain++;doubts.push(box);}
    else if (word.length<4 || w>h) good++; // A tall long word was read sideways.
    str+=word;
    if (str.length>100000) throw new Error("Too many OCR characters");
  }
  return {str,chars,words,uncertain,doubts,good,turn};
}
