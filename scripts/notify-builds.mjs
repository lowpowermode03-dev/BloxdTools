// Poll only the update report, never download or execute upstream bundles.
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const file=process.env.MONITOR_STATE || '/tmp/bloxd-monitor-state.json';
const response=await fetch('https://api.github.com/repos/imu31465/Bloxd-Build-Monitor/contents/CHANGES.md',{headers:{Accept:'application/vnd.github.raw+json',...(process.env.GITHUB_TOKEN?{Authorization:`Bearer ${process.env.GITHUB_TOKEN}`}:{})}});
if(!response.ok)throw new Error(`Report fetch failed: ${response.status}`);
const text=await response.text();
const hash=createHash('sha256').update(text).digest('hex');
let old;try{old=JSON.parse(await readFile(file,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
if(old && old.hash!==hash){
 const webhook=process.env.DISCORD_WEBHOOK_URL;
 if(!webhook)throw new Error('DISCORD_WEBHOOK_URL secret is not configured');
 const result=await fetch(webhook+'?wait=true',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({allowed_mentions:{parse:[]},content:'Bloxd build update detected\n'+text.slice(0,1200)+'\nFull report: https://github.com/imu31465/Bloxd-Build-Monitor/blob/main/CHANGES.md\nDashboard: https://bloxdtools-idk-0f82.vercel.app/tools/monitor/'})});
 if(!result.ok)throw new Error(`Discord delivery failed: ${result.status}`);
 console.log('Update delivered.');
}else console.log(old?'No update.':'Baseline saved; no historical notification sent.');
await writeFile(file,JSON.stringify({hash}));
