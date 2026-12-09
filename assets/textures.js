import {BLOCK_TEXTURES} from './texture-manifest.js';
const cache=new Map();
export function textureUrl(id,face='top'){
 const entry=BLOCK_TEXTURES[id];if(!entry)return null;
 const name=face==='side'?entry.side:entry.top;
 return new URL(`textures/${name}.png`,import.meta.url).href;
}
export function getTexture(id,face='top'){
 const url=textureUrl(id,face),entry=url&&cache.get(url);
 return entry?.image||null;
}
function load(url){
 if(!url)return Promise.resolve(null);
 if(cache.has(url))return cache.get(url).promise;
 const entry={image:null,promise:null};
 entry.promise=new Promise(resolve=>{const image=new Image();image.onload=()=>{entry.image=image;resolve(image);};image.onerror=()=>resolve(null);image.src=url;});
 cache.set(url,entry);return entry.promise;
}
export async function preloadTextures(ids,{sides=false}={}){
 const urls=new Set();for(const id of ids){urls.add(textureUrl(id));if(sides)urls.add(textureUrl(id,'side'));}
 return Promise.all([...urls].filter(Boolean).map(load));
}
// Neutral swatches identify missing texture coverage rather than inventing block art.
export function swatchStyle(id){const url=textureUrl(id);return url?`background-image:url('${url}');background-size:cover;image-rendering:pixelated`:'background-color:#39485b';}
