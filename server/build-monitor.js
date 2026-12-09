import {createHash} from 'node:crypto';
export const REPORT='https://api.github.com/repos/imu31465/Bloxd-Build-Monitor/contents/CHANGES.md';
export async function checkBuild({store,fetcher=fetch,webhook}) {
  const lease=await store.claim();
  if(!lease)return {status:'recently-checked'};
  const previous=lease.hash;
  const response=await fetcher(REPORT,{headers:{Accept:'application/vnd.github.raw+json'},signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw new Error('Upstream report unavailable');
  const report=await response.text();
  const hash=createHash('sha256').update(report).digest('hex');
  let status=previous?'unchanged':'baseline';
  if(previous && previous!==hash){
    const url=new URL(webhook);url.searchParams.set('wait','true');
    const delivery=await fetcher(url,{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(10000),body:JSON.stringify({allowed_mentions:{parse:[]},content:'Bloxd build update detected\n'+report.slice(0,1200)+'\nView update and frontend code: https://bloxdtools-idk-0f82.vercel.app/tools/monitor/'})});
    if(!delivery.ok)throw new Error('Discord delivery unavailable');
    status='notified';
  }
  await store.finish(lease,hash);
  return {status};
}
