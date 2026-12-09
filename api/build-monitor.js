import {blobStore} from '../server/monitor-store.js';
import {checkBuild} from '../server/build-monitor.js';
export default async function handler(req,res){
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='POST'){res.setHeader('Allow','POST');return res.status(405).json({error:'POST required'});}
  const allowed=new Set(['https://bloxdtools-idk-0f82.vercel.app','https://bloxdseedfinder-bloxdtools.vercel.app',...(process.env.MONITOR_ALLOWED_ORIGIN?[process.env.MONITOR_ALLOWED_ORIGIN]:[])]);
  if(!allowed.has(req.headers.origin))return res.status(403).json({error:'Origin not allowed'});
  const {DISCORD_WEBHOOK_URL,BLOB_READ_WRITE_TOKEN}=process.env;
  if(!BLOB_READ_WRITE_TOKEN||!DISCORD_WEBHOOK_URL)return res.status(503).json({status:'not-configured'});
  // All message content and URLs are fixed on the server, not supplied by visitors.
  try{return res.status(200).json(await checkBuild({store:blobStore,webhook:DISCORD_WEBHOOK_URL}));}
  catch{return res.status(502).json({status:'check-failed'});}
}
