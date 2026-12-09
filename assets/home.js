let category='all';
const search=document.getElementById('tool-search');
function filter(){let n=0;for(const card of document.querySelectorAll('.tool-card')){card.hidden=!(category==='all'||card.dataset.category===category)||!card.textContent.toLowerCase().includes(search.value.trim().toLowerCase());if(!card.hidden)n++;}document.getElementById('tool-count').textContent=`${n} ${n===1?'tool':'tools'}`;document.getElementById('no-tools').hidden=n>0;}
search.addEventListener('input',filter);
for(const button of document.querySelectorAll('[data-filter]'))button.onclick=()=>{category=button.dataset.filter;document.querySelectorAll('[data-filter]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));filter();};
