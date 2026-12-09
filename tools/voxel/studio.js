import {getTexture,preloadTextures,textureUrl} from '../../assets/textures.js';
import {makeCamera,project,unproject,rotateDir} from './camera.js';
import {World,SIZE} from './world.js';
import {PALETTE} from '../img2schem/palette.js';
import {writeBloxdschem} from '../lib/schem.js';
const $=id=>document.getElementById(id), canvas=$('scene'), ctx=canvas.getContext('2d');
const world=new World(), cam=makeCamera({target:[16,0,16],zoom:14});
let view={cx:0,cy:0}, layer=0, drag=null;
const colors=new Map(PALETTE.map(b=>[b.id,b.rgb]));
for(const b of PALETTE){const opt=document.createElement('option'); opt.value=b.id;opt.textContent=b.name;opt.dataset.texture=textureUrl(b.id)||'';$('block').append(opt);}
try{const saved=JSON.parse(localStorage.getItem('bloxd-voxel-v1')||'[]'); if(Array.isArray(saved))for(const cell of saved.slice(0,32768))if(Array.isArray(cell)&&cell.length===4)world.set(...cell);world.undoStack=[];}catch{}
function save(){try{localStorage.setItem('bloxd-voxel-v1',JSON.stringify([...world.cells].map(([k,id])=>[...k.split(',').map(Number),id])));}catch{$('status').textContent='Browser storage full; download to keep this build.';}}
function changed(){save();draw();}
function point(p){return project(cam,p,view);}
function path(points,fill,stroke){ctx.beginPath();points.forEach((p,i)=>{const q=point(p);ctx[i?'lineTo':'moveTo'](q.sx,q.sy);});ctx.closePath();if(fill){ctx.fillStyle=fill;ctx.fill();}if(stroke){ctx.strokeStyle=stroke;ctx.stroke();}}
const faces=[
 {n:[1,0,0],v:[[1,0,0],[1,1,0],[1,1,1],[1,0,1]],shade:.78},
 {n:[-1,0,0],v:[[0,0,1],[0,1,1],[0,1,0],[0,0,0]],shade:.7},
 {n:[0,1,0],v:[[0,1,0],[0,1,1],[1,1,1],[1,1,0]],shade:1},
 {n:[0,0,1],v:[[0,0,1],[1,0,1],[1,1,1],[0,1,1]],shade:.86},
 {n:[0,0,-1],v:[[0,1,0],[1,1,0],[1,0,0],[0,0,0]],shade:.72}
];
function draw(){
 const r=canvas.getBoundingClientRect(),dpr=devicePixelRatio||1;
 canvas.width=Math.round(r.width*dpr);canvas.height=Math.round(r.height*dpr);ctx.setTransform(dpr,0,0,dpr,0,0);view={cx:r.width/2,cy:r.height*.58};
 ctx.clearRect(0,0,r.width,r.height);
 // Floor and layer guide sit behind the visible blocks.
 for(let i=0;i<=SIZE;i++)for(const pts of [[[i,layer,0],[i,layer,SIZE]],[[0,layer,i],[SIZE,layer,i]]]){
 ctx.beginPath();pts.forEach((p,j)=>{const q=point(p);ctx[j?'lineTo':'moveTo'](q.sx,q.sy);});ctx.strokeStyle=i%8?'#26364b':'#3e566e';ctx.stroke();}
 const polygons=[];
 for(const [key,id] of world.cells){const p=key.split(',').map(Number);if(p[1]>layer)continue;
 for(const f of faces){if(rotateDir(cam,f.n)[2]<=0)continue;
 const np=p.map((v,i)=>v+f.n[i]);if(np[1]<=layer&&world.get(...np))continue;
 const pts=f.v.map(v=>v.map((n,i)=>n+p[i]));const rgb=colors.get(id)||[150,150,150];
 polygons.push({pts,id,normal:f.n,shade:f.shade,depth:point(p.map((v,i)=>v+.5+f.n[i]*.5)).depth,fill:`rgb(${rgb.map(v=>Math.round(v*f.shade)).join(',')})`});}}
 polygons.sort((a,b)=>a.depth-b.depth);
 for(const f of polygons){
  const texture=getTexture(f.id,f.normal[1]?'top':'side');
  if(!texture){path(f.pts,f.fill,'#00000020');continue;}
  let pts=f.pts.map(point);
  if(f.normal[0])pts=[pts[1],pts[2],pts[3],pts[0]];
  else if(f.normal[2]===1)pts=[pts[3],pts[2],pts[1],pts[0]];
  const [a,b,,d]=pts;
  ctx.save();ctx.imageSmoothingEnabled=false;
  ctx.transform((b.sx-a.sx)/texture.width,(b.sy-a.sy)/texture.width,(d.sx-a.sx)/texture.height,(d.sy-a.sy)/texture.height,a.sx,a.sy);
  ctx.drawImage(texture,0,0);ctx.fillStyle=`rgba(0,0,0,${1-f.shade})`;ctx.fillRect(0,0,texture.width,texture.height);ctx.restore();
 }

 $('status').textContent=`${world.cells.size.toLocaleString()} blocks · layer ${layer}`;
}
$('layer').oninput=()=>{layer=Number($('layer').value);$('layerValue').textContent=layer;draw();};
canvas.addEventListener('pointerdown',e=>{if(e.button!==0)return;drag={x:e.clientX,y:e.clientY,yaw:cam.yaw,pitch:cam.pitch,moved:false};canvas.setPointerCapture(e.pointerId);});
canvas.addEventListener('pointermove',e=>{if(!drag)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(Math.hypot(dx,dy)>4)drag.moved=true;if(drag.moved){cam.yaw=drag.yaw+dx*.4;cam.pitch=Math.max(10,Math.min(85,drag.pitch+dy*.3));draw();}});
canvas.addEventListener('pointerup',e=>{if(!drag)return;const moved=drag.moved;drag=null;if(moved)return;const r=canvas.getBoundingClientRect();const p=unproject(cam,e.clientX-r.left,e.clientY-r.top,layer,view);if(world.set(Math.floor(p[0]),layer,Math.floor(p[2]),$('mode').value==='erase'?0:Number($('block').value)))changed();});
canvas.addEventListener('pointercancel',()=>drag=null);
canvas.addEventListener('wheel',e=>{e.preventDefault();cam.zoom=Math.max(5,Math.min(55,cam.zoom*Math.exp(-e.deltaY*.001)));draw();},{passive:false});
$('undo').onclick=()=>{world.undo();changed();};$('redo').onclick=()=>{world.redo();changed();};
$('clear').onclick=()=>{if(confirm('Clear every block? Download first if you want to keep this build.')){world.cells.clear();world.undoStack=[];world.redoStack=[];changed();}};
window.addEventListener('keydown',e=>{if(/INPUT|SELECT|TEXTAREA/.test(e.target.tagName))return;if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();if(e.shiftKey)world.redo();else world.undo();changed();}});
$('export').onclick=()=>{if(!world.cells.size){$('status').textContent='Place at least one block first.';return;}const name=$('name').value.replace(/[^a-zA-Z0-9_-]/g,'_')||'voxel-build';const url=URL.createObjectURL(new Blob([writeBloxdschem(world.schematic(name))],{type:'application/octet-stream'}));const a=document.createElement('a');a.href=url;a.download=name+'.bloxdschem';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
preloadTextures(PALETTE.map(b=>b.id),{sides:true}).then(draw);
new ResizeObserver(draw).observe(canvas);
