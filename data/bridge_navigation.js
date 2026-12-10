// Navigation preference only; never sends configuration/control requests.
(()=>{
  const key='ecoflow.expert_mode';
  const control=document.getElementById('expertMode');
  if(!control)return;
  function apply(enabled){
    control.checked=enabled;
    document.querySelectorAll('[data-expert]').forEach(link=>{link.hidden=!enabled;});
  }
  let enabled=false;
  try{enabled=localStorage.getItem(key)==='1';}catch(_){}
  apply(enabled);
  control.addEventListener('change',()=>{
    apply(control.checked);
    try{localStorage.setItem(key,control.checked?'1':'0');}catch(_){}
  });
  window.addEventListener('storage',event=>{
    if(event.key===key||event.key===null)apply(event.newValue==='1');
  });
})();
