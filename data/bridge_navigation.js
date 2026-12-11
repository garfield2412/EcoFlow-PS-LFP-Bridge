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

// The configured hostname is shared by every page and contains no credentials.
window.refreshBridgeHostname = async function () {
  const response = await fetch('/api/hostname', {cache:'no-store'});
  if (!response.ok) throw new Error('Hostname unavailable');
  const {hostname, active_hostname} = await response.json();
  document.querySelectorAll('[data-bridge-name]').forEach(label => {
    const title = hostname || 'EcoFlow PS LFP Bridge';
    label.textContent = title;
    label.closest('a').setAttribute('aria-label',title+' home');
  });
  return hostname || active_hostname || "";
};
if (typeof fetch === 'function') window.refreshBridgeHostname().catch(() => {});
