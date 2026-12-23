import {build} from 'esbuild';
import {readFileSync as read,writeFileSync as write,mkdirSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
const text=p=>read(p,'utf8');
async function bundle(file,format){
  const out=await build({entryPoints:[file],bundle:true,format,platform:'browser',target:'es2022',
    plugins:[{name:"mupdf-integration",setup(builder){
      builder.onLoad({filter:/mupdf\.js$/},({path})=>{
        // Preserve non-BMP codepoints. Retain callback shade objects while in use.
        const contents=text(path).replace("String.fromCharCode(libmupdf._wasm_stext_char_get_c(ch))","String.fromCodePoint(libmupdf._wasm_stext_char_get_c(ch))")
          .replace("new Shade(shade), fromMatrix(ctm)","new Shade(libmupdf._wasm_keep_shade(shade)), fromMatrix(ctm)");
        return {contents,loader:"js"};
      });
    }}],external:['node:fs','module','fs','path','crypto'],write:false,charset:'ascii',legalComments:'inline',define:{'process':'undefined'}});
  return out.outputFiles[0].text;
}
const gz=gzipSync(read("node_modules/mupdf/dist/mupdf-wasm.wasm"),{level:9}).toString("base64");
const init='globalThis.$libmupdf_wasm_Module={locateFile:()=>"embedded.wasm",print(){},printErr(){},wasmBinary:new Uint8Array(await new Response(new Blob([Uint8Array.from(atob("'+gz+'"),c=>c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer())};\n';
const ocrWasm=gzipSync(read("node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm"),{level:9}).toString("base64");
const english=read("node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz").toString("base64");
const ocrInit=`self.ocrAssets=async()=>Promise.all(["${ocrWasm}","${english}"].map(async data=>
  new Uint8Array(await new Response(new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer())));`;
const worker='self.pending=[];self.onmessage=e=>self.pending.push(e);(async()=>{'+init+ocrInit+(await bundle('src/worker.js','esm')).replaceAll('import.meta.url','self.location.href')+'})().catch(err=>{postMessage({bootFailed:true});});';
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const version=JSON.parse(text("package.json")).version;
// Vercel provides the commit. Link a hosted page to the exact source it came from.
const commit=process.env.VERCEL_GIT_COMMIT_SHA??"";
if(commit&&!/^([0-9a-f]{40}|[0-9a-f]{64})$/.test(commit))throw new Error("Unexpected commit id");
const vars={VERSION:version,BUILD:version+(commit&&" ("+commit.slice(0,7)+")"),SOURCE:"https://github.com/aaronkor/redact/tree/"+(commit||"v"+version),ENGINE:Buffer.from(worker,'utf8').toString('base64'),DEMO:read('src/sample.pdf').toString('base64'),CSS:text('src/style.css'),LICENSE:escape(text('node_modules/mupdf/LICENSE')),PROMPT:escape(text('src/prompt.txt')),APP:(await bundle('src/ui.js','iife')).replace(/<\/script/gi,'<\\/script')};
// The page may run this exact script and no other inline script.
vars.HASH='sha256-'+createHash('sha256').update(vars.APP,'utf8').digest('base64');
mkdirSync('dist',{recursive:true});
const html=text('src/index.html').replace(/%%([A-Z]+)%%/g,(_,k)=>vars[k]);
write('dist/redact.html',html);
// Publish a folder with only the app, so no other build output reaches the site.
mkdirSync('dist/web',{recursive:true});
write('dist/web/index.html',html);
