const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.resolve(__dirname,'../utils/momentImageOptimizer.js'),'utf8').replace('export async function','async function');
const optimize=new Function('createImageBitmap','document',source+';return optimizeMomentImage;')(()=>assert.fail('Animations must never reach the static decoder'),{});
(async()=>{
 const gif={type:'image/gif',size:1000000};assert.equal(await optimize(gif),gif);
 const small={type:'image/png',size:1000};assert.equal(await optimize(small),small);
 const webp=Buffer.alloc(32);webp.write('VP8X',12);webp[20]=2;
 const animatedWebP={type:'image/webp',size:1000000,slice:()=>({arrayBuffer:async()=>webp.buffer.slice(webp.byteOffset,webp.byteOffset+webp.length)})};assert.equal(await optimize(animatedWebP),animatedWebP);
 const png=Buffer.alloc(300000);png.writeUInt32BE(270000,8);png.write('iTXt',12);png.writeUInt32BE(8,270020);png.write('acTL',270024);
 const apng={type:'image/png',size:png.length,arrayBuffer:async()=>png.buffer.slice(png.byteOffset,png.byteOffset+png.length)};assert.equal(await optimize(apng),apng);
 console.log('PASS: small images, GIF, animated WebP and APNG with large metadata preserve original bytes and animation');
})().catch(error=>{console.error(error);process.exitCode=1;});
