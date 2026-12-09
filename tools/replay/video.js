import {getTexture,preloadTextures} from '../../assets/textures.js';
import {paletteColor} from '../img2schem/palette.js';

export function chooseVideoFormat(Recorder=globalThis.MediaRecorder){
 if(!Recorder?.isTypeSupported)return null;
 for(const [mime,extension] of [['video/mp4;codecs=avc1.42E01E','mp4'],['video/mp4','mp4'],['video/webm;codecs=vp9','webm'],['video/webm;codecs=vp8','webm'],['video/webm','webm']]){
  if(Recorder.isTypeSupported(mime))return {mime,extension};
 }
 return null;
}

// A bounded top-surface model of the reconstructed final terrain, not a gameplay renderer.
export function surfaceChunk(chunk,cells,stride=1){
 const result=[];
 for(let x=0;x<32;x+=stride)for(let z=0;z<32;z+=stride){
  for(let y=31;y>=0;y--){const id=cells[x*1024+y*32+z];if(!id)continue;
   result.push({x:chunk.x*32+x,y:chunk.y*32+y+1,z:chunk.z*32+z,id,size:stride});break;}
 }
 return result;
}

export function setupVideo({unpackChunk}){
 const $=id=>document.getElementById(id),canvas=$('videoCanvas'),ctx=canvas.getContext('2d');
 let chunks=[],points=[],generation=0,busy=false,abort=null,resultUrl=null,modelReady=false;
 const format=chooseVideoFormat();
 const status=text=>$('videoStatus').textContent=text;
 $('videoFormat').textContent=format?`${format.extension.toUpperCase()} · silent · 24 fps`:'Video recording is not supported in this browser';
 function clearDownload(){if(resultUrl)URL.revokeObjectURL(resultUrl);resultUrl=null;$('videoDownload').hidden=true;$('videoDownload').removeAttribute('href');}
 function draw(progress=0){
  const width=canvas.width,height=canvas.height;ctx.fillStyle='#0b1019';ctx.fillRect(0,0,width,height);
  if(points.length){
   const angle=progress*Math.PI*2+.6,c=Math.cos(angle),s=Math.sin(angle);
   const projected=points.map(p=>{const x=(p.x-center.x)*c-(p.z-center.z)*s,z=(p.x-center.x)*s+(p.z-center.z)*c;return {...p,px:x,py:z*.45-(p.y-center.y)*.85,depth:z+p.y*.01};});
   const scale=Math.min(width*.82/(span*1.42),height*.72/(span*.75));
   projected.sort((a,b)=>a.depth-b.depth);
   ctx.imageSmoothingEnabled=false;
   for(const p of projected){
    const x=width/2+p.px*scale,y=height/2+p.py*scale,t=getTexture(p.id),rgb=paletteColor(p.id)||[100,120,140];
    ctx.save();ctx.transform(c*scale,s*.45*scale,-s*scale,c*.45*scale,x,y);
    ctx.fillStyle=`rgb(${rgb.join(',')})`;ctx.fillRect(0,0,p.size,p.size);
    if(t)ctx.drawImage(t,0,0,p.size,p.size);ctx.restore();
   }
  }else{ctx.fillStyle='#8294ac';ctx.font='20px system-ui';ctx.fillText('Load a replay with terrain to preview',32,height/2);}
  ctx.fillStyle='#e8edf5';ctx.font='600 19px system-ui';ctx.fillText('BLOXDTOOLS / TERRAIN FLYOVER',28,38);
  ctx.fillStyle='#a8b7ca';ctx.font='14px system-ui';ctx.fillText('Reconstructed final terrain · not original gameplay',28,height-24);
 }
 let center={x:0,y:0,z:0},span=1;
 async function prepare(){
  const version=++generation;modelReady=false;points=[];clearDownload();$('videoExport').disabled=true;
  if(!chunks.length){status('Load a replay containing terrain first.');draw();return;}
  if(chunks.length>4096){status('This terrain is too large for browser video export (maximum 4,096 chunks).');draw();return;}
  status('Preparing terrain preview…');
  const columns=new Map(),stride=Math.min(32,Math.max(1,Math.ceil(Math.sqrt(chunks.length*1024/24000))));
  try{
   for(let i=0;i<chunks.length;i++){
    if(version!==generation)return;
    const chunk=chunks[i];
    for(const p of surfaceChunk(chunk,unpackChunk(chunk.blocks),stride)){const key=`${p.x},${p.z}`,old=columns.get(key);if(!old||p.y>old.y)columns.set(key,p);}
    if(i%16===0)await new Promise(r=>setTimeout(r,0));
   }
   const model=[...columns.values()];
   await preloadTextures(new Set(model.map(p=>p.id)));
   if(version!==generation)return;
   points=model;
   let minX=Infinity,minY=Infinity,minZ=Infinity,maxX=-Infinity,maxY=-Infinity,maxZ=-Infinity;
   for(const p of points){minX=Math.min(minX,p.x);maxX=Math.max(maxX,p.x+p.size);minY=Math.min(minY,p.y);maxY=Math.max(maxY,p.y);minZ=Math.min(minZ,p.z);maxZ=Math.max(maxZ,p.z+p.size);}
   center={x:(minX+maxX)/2,y:(minY+maxY)/2,z:(minZ+maxZ)/2};span=Math.max(1,Math.hypot(maxX-minX,maxZ-minZ),(maxY-minY)*1.6);
   modelReady=points.length>0;$('videoExport').disabled=!format||!modelReady;
   status(`${points.length.toLocaleString()} surface tiles · ${stride>1?`sampled every ${stride} blocks for performance`:'full surface detail'}. Hidden interiors and entities are not rendered.`);draw(Number($('videoAngle').value)/100);
  }catch(e){if(version!==generation)return;points=[];draw();status('Could not prepare terrain: '+e.message);}
 }
 function stop(){abort?.();}
 $('videoAngle').oninput=()=>{if(!busy)draw(Number($('videoAngle').value)/100);};
 $('videoCancel').onclick=stop;
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&busy)stop();});
 $('videoExport').onclick=async()=>{
  if(busy||!modelReady||!format)return;
  clearDownload();busy=true;$('videoExport').disabled=true;$('videoCancel').hidden=false;$('videoAngle').disabled=true;
  const seconds=Number($('videoDuration').value),width=Number($('videoResolution').value);canvas.width=width;canvas.height=Math.round(width*9/16);
  let stream,recorder,timer,cancelled=false,parts=[],failure=null;
  const start=performance.now();
  try{
   draw(0);stream=canvas.captureStream(24);recorder=new MediaRecorder(stream,{mimeType:format.mime,videoBitsPerSecond:width===1280?5000000:2500000});
   await new Promise((resolve,reject)=>{
    let settled=false;const fail=e=>{failure=e;cancelled=true;if(recorder.state!=='inactive')recorder.stop();if(!settled){settled=true;reject(e);}};
    abort=()=>{cancelled=true;if(recorder.state!=='inactive')recorder.stop();};
    recorder.ondataavailable=e=>{if(e.data.size)parts.push(e.data);};
    recorder.onerror=e=>fail(e.error||new Error('Recording failed'));
    recorder.onstop=()=>{if(!settled){settled=true;resolve();}};
    recorder.start(500);
    timer=setInterval(()=>{try{const t=Math.min(1,(performance.now()-start)/(seconds*1000));draw(t);$('videoProgress').value=t*100;status(`Recording ${Math.round(t*100)}% · keep this tab visible`);if(t>=1&&recorder.state!=='inactive')recorder.stop();}catch(e){fail(e);}},1000/24);
   });
   if(failure)throw failure;
   if(cancelled){status('Recording cancelled. Keep this tab visible during export.');return;}
   const type=recorder.mimeType||format.mime,blob=new Blob(parts,{type});
   if(!blob.size)throw new Error('The browser produced an empty recording.');
   const extension=type.includes('mp4')?'mp4':'webm';resultUrl=URL.createObjectURL(blob);const link=$('videoDownload');link.href=resultUrl;link.download=`replay-terrain-flyover.${extension}`;const size=blob.size<102400?`${Math.max(1,Math.round(blob.size/1024))} KB`:`${(blob.size/1048576).toFixed(1)} MB`;link.textContent=`Download ${extension.toUpperCase()} · ${size}`;link.hidden=false;
   status('Video ready. This is a silent orbit of the final terrain, not a gameplay recording.');
  }catch(e){status('Video export failed: '+e.message);}
  finally{clearInterval(timer);abort=null;stream?.getTracks().forEach(t=>t.stop());parts=[];busy=false;$('videoCancel').hidden=true;$('videoAngle').disabled=false;$('videoExport').disabled=!modelReady||!format;}
 };
 draw();
 return {setTerrain(next){stop();chunks=next;$('videoProgress').value=0;prepare();}};
}
