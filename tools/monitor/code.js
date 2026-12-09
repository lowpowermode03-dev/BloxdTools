const ROOT='https://api.github.com/repos/imu31465/Bloxd-Build-Monitor';
const $=id=>document.getElementById(id);
let revision='',files=[],lines=[],generation=0;
async function get(path,raw=false){const r=await fetch(ROOT+path,{headers:{Accept:raw?'application/vnd.github.raw+json':'application/vnd.github+json'}});if(!r.ok)throw new Error('GitHub returned '+r.status);return raw?r.text():r.json();}
async function list(){
 const version=++generation; $('file').replaceChildren();
 $('source').value='';lines=[];$('source-link').hidden=true;
 $('code-status').textContent='Loading archive file list…';$('load-code').disabled=true;
 try{
 if(!revision){const c=await get('/commits/main');revision=c.sha;if(!/^[a-f0-9]{40}$/.test(revision))throw new Error('Invalid archive revision');}
 const path=`bundles/${$('environment').value}/${$('directory').value}`;
 files=await get(`/contents/${path}?ref=${revision}`);
 if(version!==generation)return;
 if(!Array.isArray(files))throw new Error('Archive directory unavailable');
 $('file').replaceChildren();
 for(const f of files.filter(f=>f.type==='file'&&/\.(js|css)$/.test(f.name))){const o=document.createElement('option');o.value=f.path;o.textContent=f.name+' · '+(f.size/1024).toFixed(0)+' KB';o.dataset.size=f.size;$('file').append(o);}
 $('load-code').disabled=!$('file').options.length;
 $('code-status').textContent=`${$('file').options.length} files · snapshot ${revision.slice(0,8)}. Select a file to read.`;
 }catch(e){if(version===generation)$('code-status').textContent=e.message+'. Try the archive link instead.';}
}
$('load-code').onclick=async()=>{
 const opt=$('file').selectedOptions[0];if(!opt)return;
 const version=++generation; const snapshot=revision;
 $('load-code').disabled=true;$('code-status').textContent='Downloading source text…';
 try{
 if(Number(opt.dataset.size)>8*1024*1024)throw new Error('File exceeds the 8 MB viewer limit; use the archive link');
 const text=await get(`/contents/${opt.value.split('/').map(encodeURIComponent).join('/')}?ref=${revision}`,true);
 if(version!==generation)return;
 lines=text.split('\n');$('source').value=text;
 $('source-link').href=`https://github.com/imu31465/Bloxd-Build-Monitor/blob/${revision}/${opt.value}`;
 $('source-link').hidden=false;
 $('code-status').textContent=`${opt.textContent} · ${lines.length.toLocaleString()} lines · read-only snapshot ${revision.slice(0,8)}`;
 }catch(e){if(version===generation)$('code-status').textContent=e.message;}finally{if(version===generation)$('load-code').disabled=false;}
};
$('jump').onclick=()=>{const n=Math.max(1,Math.min(lines.length,Math.floor(Number($('line').value))||1));let offset=0;for(let i=0;i<n-1;i++)offset+=lines[i].length+1;$('source').focus();$('source').setSelectionRange(offset,offset+(lines[n-1]?.length||0));$('source').scrollTop=(n-1)*20;};
$('find').onclick=()=>{const q=$('query').value;if(!q)return;const source=$('source'),start=source.selectionEnd;let at=source.value.indexOf(q,start);if(at<0)at=source.value.indexOf(q);if(at<0){$('code-status').textContent='No match.';return;}source.focus();source.setSelectionRange(at,at+q.length);source.scrollTop=(source.value.slice(0,at).split('\n').length-1)*20;};
$('query').addEventListener('keydown',e=>{if(e.key==='Enter')$('find').click();});
$('environment').onchange=list;$('directory').onchange=list;list();
