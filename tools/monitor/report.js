
const status=document.querySelector('#status'),report=document.querySelector('#report'),button=document.querySelector('#refresh');
let etag='',busy=false;
async function refresh(){if(busy)return;busy=true;button.disabled=true;try{const res=await fetch('https://api.github.com/repos/imu31465/Bloxd-Build-Monitor/contents/CHANGES.md',{headers:{Accept:'application/vnd.github.raw+json',...(etag?{'If-None-Match':etag}:{})}});if(res.status!==304){if(!res.ok)throw new Error('GitHub returned '+res.status);const text=await res.text();report.textContent=text;etag=res.headers.get('etag')||'';}status.textContent='Last checked: '+new Date().toLocaleString();}catch(e){status.textContent='Could not refresh: '+e.message+'. Try again later or open build history.';}finally{busy=false;button.disabled=false;}}
button.onclick=refresh;setInterval(()=>{if(!document.hidden)refresh();},300000);refresh();
