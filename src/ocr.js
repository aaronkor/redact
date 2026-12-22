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
  return (pixels, width, height, scale) => {
    const count = width * height;
    const ptr = core._malloc(count);
    if (!ptr) throw new Error("OCR allocation failed");
    try {
      const gray = core.HEAPU8.subarray(ptr, ptr + count);
      if (pixels.length === count) gray.set(pixels);
      else {
        if (pixels.length !== 3 * count) throw new Error("Unexpected pixel format");
        for (let i=0,j=0;i<count;i++,j+=3)
          gray[i]=(77*pixels[j]+150*pixels[j+1]+29*pixels[j+2])>>8;
      }
      api.SetImage(ptr,width,height,1,width);
      api.SetSourceResolution(Math.round(72*scale));
      if (api.Recognize(null) !== 0) throw new Error("Recognition failed");
      return parseWords(api.GetTSVText(0),scale,width,height);
    } finally {
      api.Clear();
      core._free(ptr);
    }
  };
}

// Tesseract word coordinates use the top-left origin of the rendered image.
// Assign every character the full word bounds so substring rules cover the
// whole token even when its glyphs have uneven spacing.
export function parseWords(tsv,scale,width,height) {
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
    const box=[x/scale,y/scale,(x+w)/scale,(y+h)/scale];
    const origin=[box[0],box[3]-0.08*h/scale];
    const dir=[1,0];
    for (const c of word) {
      const item={c,box,origin,dir,size:h/scale,line};
      for (let i=0;i<c.length;i++) chars.push(item);
    }
    words++;
    if (conf<75) uncertain++;
    str+=word;
    if (str.length>100000) throw new Error("Too many OCR characters");
  }
  return {str,chars,words,uncertain};
}
