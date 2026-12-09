// Visitor-triggered checks. The server enforces a global five-minute gate.
async function check(){
 if(document.hidden)return;
 try{
  const res=await fetch('/api/build-monitor',{method:'POST'});
  const data=await res.json();
  const label=document.getElementById('notification-status');
  if(label)label.textContent=res.ok?({baseline:'Notifications initialized; future changes will be posted.',notified:'New build update posted to Discord.',unchanged:'No new build update.', 'recently-checked':'The monitor was checked recently.'}[data.status]||'Update check complete.'):(data.status==='not-configured'?'Discord notifications await private server configuration.':'Notification check unavailable; reports below remain accessible.');
 }catch{const label=document.getElementById('notification-status');if(label)label.textContent='Notifications unavailable on this host.';}
}
check();setInterval(check,300000);
