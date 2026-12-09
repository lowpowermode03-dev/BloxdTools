// Progressive select enhancement: the OS file chooser is only used for actual uploads.
let active=null;
function enhance(select){
 if(select.multiple||select.size>1||select.dataset.enhanced)return;
 select.dataset.enhanced='true';
 const wrap=document.createElement('span');wrap.className='select-control';
 select.before(wrap);wrap.append(select);
 const trigger=document.createElement('button');trigger.type='button';trigger.className='select-trigger';trigger.setAttribute('role','combobox');trigger.setAttribute('aria-expanded','false');trigger.setAttribute('aria-haspopup','listbox');
 const menu=document.createElement('div');menu.className='select-menu';menu.id='choices-'+(select.id||Math.random().toString(36).slice(2));menu.setAttribute('role','listbox');menu.hidden=true;trigger.setAttribute('aria-controls',menu.id);
 wrap.append(trigger);document.body.append(menu);select.classList.add('enhanced-native');
 let index=0,search='',timer;
 const labels=[...select.labels||[]];
 const label=()=>select.getAttribute('aria-label')||labels.map(l=>l.childNodes.length===1?l.textContent:[...l.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join(' ')).join(' ').trim()||select.id||'Choose an option';
 function close(){menu.hidden=true;trigger.setAttribute('aria-expanded','false');trigger.removeAttribute('aria-activedescendant');if(active===close)active=null;}
 function position(){const r=trigger.getBoundingClientRect();menu.style.left=Math.max(8,Math.min(r.left,innerWidth-Math.max(r.width,240)-8))+'px';menu.style.width=Math.min(innerWidth-16,Math.max(r.width,240))+'px';const below=innerHeight-r.bottom-12;menu.style.maxHeight=Math.min(320,Math.max(120,below>160?below:r.top-12))+'px';menu.style.top=(below>160?r.bottom+6:Math.max(8,r.top-Math.min(320,r.top-12)))+'px';}
 function highlight(){[...menu.children].forEach((el,i)=>{el.classList.toggle('highlight',i===index);el.setAttribute('aria-selected',String(i===select.selectedIndex));});const item=menu.children[index];if(item){trigger.setAttribute('aria-activedescendant',item.id);item.scrollIntoView({block:'nearest'});}}
 function choose(i){if(!select.options[i]||select.options[i].disabled)return;select.selectedIndex=i;select.dispatchEvent(new Event('input',{bubbles:true}));select.dispatchEvent(new Event('change',{bubbles:true}));sync();close();trigger.focus();}
 function sync(){trigger.textContent=select.selectedOptions[0]?.textContent||'No files available';if(select.selectedOptions[0]?.dataset.texture){const chip=document.createElement('span');chip.className='texture-chip';chip.style.backgroundImage=`url("${select.selectedOptions[0].dataset.texture}")`;chip.setAttribute('aria-hidden','true');trigger.prepend(chip);}trigger.disabled=select.disabled||!select.options.length;trigger.setAttribute('aria-label',label()+': '+trigger.textContent);menu.replaceChildren();[...select.options].forEach((o,i)=>{const row=document.createElement('div');row.className='select-option';row.id=menu.id+'-'+i;row.setAttribute('role','option');row.textContent=o.textContent;if(o.dataset.texture){const chip=document.createElement('span');chip.className='texture-chip';chip.style.backgroundImage=`url("${o.dataset.texture}")`;chip.setAttribute('aria-hidden','true');row.prepend(chip);}row.setAttribute('aria-disabled',String(o.disabled));row.onclick=()=>choose(i);menu.append(row);});if(!menu.hidden)highlight();}
 function open(){if(trigger.disabled)return;active?.();active=close;index=Math.max(0,select.selectedIndex);menu.hidden=false;trigger.setAttribute('aria-expanded','true');position();highlight();}
 trigger.onclick=()=>menu.hidden?open():close();
 trigger.onkeydown=e=>{
  if(['ArrowDown','ArrowUp','Home','End','Enter',' ','Escape','Tab'].includes(e.key)){
   if(e.key==='Tab'){close();return;}e.preventDefault();
   if(e.key==='Escape'){close();return;}
   if(menu.hidden){open();return;}
   if(e.key==='Enter'||e.key===' '){choose(index);return;}
   index=e.key==='Home'?0:e.key==='End'?select.options.length-1:Math.max(0,Math.min(select.options.length-1,index+(e.key==='ArrowDown'?1:-1)));highlight();
  }else if(e.key.length===1){clearTimeout(timer);search+=e.key.toLowerCase();timer=setTimeout(()=>search='',700);if(menu.hidden)open();const i=[...select.options].findIndex(o=>o.textContent.toLowerCase().startsWith(search));if(i>=0){index=i;highlight();}}
 };
 labels.forEach(l=>l.addEventListener('click',e=>{if(e.target===trigger)return;e.preventDefault();trigger.focus();}));
 document.addEventListener('pointerdown',e=>{if(!wrap.contains(e.target)&&!menu.contains(e.target))close();});
 window.addEventListener('resize',close);window.addEventListener('scroll',e=>{if(!menu.contains(e.target))close();},true);
 select.addEventListener('change',sync);new MutationObserver(sync).observe(select,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled','selected','label']});sync();
}
document.querySelectorAll('select').forEach(enhance);
