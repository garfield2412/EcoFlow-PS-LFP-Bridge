const BridgeMonitoring = (()=>{
  const hex=(n,width=2)=>Number.isInteger(n)?'0x'+(n>>>0).toString(16).toUpperCase().padStart(width,'0'):'Not observed';
  const age=n=>Number.isFinite(n)?`${(n/1000).toFixed(1)} s`:'Not observed';
  const enabled=n=>typeof n==='boolean'?(n?'Enabled':'Disabled'):'Unavailable';
  const driver=n=>({'0':'Stopped','1':'Running','2':'Bus off','3':'Recovering'})[String(n)]||'Unavailable';
  const heartbeat=n=>['No heartbeat observed','Heartbeat recent','Heartbeat stale','CAN reception disabled'][n]||'Unknown';
  const source=kind=>kind==='wifi'?'wifi':kind.startsWith('can_')||kind==='ps_heartbeat'?'can':kind==='monitor_started'?'system':'bms';
  const cells=mask=>{const out=[];for(let i=0;i<32;i++)if((mask>>>i)&1)out.push(i+1);return out.length?'Cells '+out.join(', '):'None';};
  function event(e){
    const states=n=>n===2?'Unknown':n?'Enabled':'Disabled';
    const protection=bits=>typeof bmsProtectionText==='function'?bmsProtectionText(bits):hex(bits,4);
    switch(e.kind){
      case 'monitor_started':return ['Monitoring started','Volatile event log; counters and entries start again after ESP reboot.'];
      case 'wifi':return [e.after?'WiFi connected':'WiFi disconnected','Observed network state.'];
      case 'bms_link':return [e.after?'BMS data available':'BMS data stale','Based on successful basic and cell replies; stale after 10 seconds.'];
      case 'protection':return [e.after?'BMS protection active':'BMS protection cleared',protection(e.after)+' (previous: '+protection(e.before)+')'];
      case 'charge_mos':return ['Charge MOS status',states(e.before)+' -> '+states(e.after)];
      case 'discharge_mos':return ['Discharge MOS status',states(e.before)+' -> '+states(e.after)];
      case 'balancing':return ['Balancing changed',cells(e.before)+' -> '+cells(e.after)];
      case 'can_driver':return ['CAN driver state',driver(e.before)+' -> '+driver(e.after)];
      case 'ps_heartbeat':return ['PowerStream heartbeat',heartbeat(e.before)+' -> '+heartbeat(e.after)];
      case 'can_rx':return ['CAN reception setting',states(e.before)+' -> '+states(e.after)];
      case 'can_tx':return ['CAN transmission setting',states(e.before)+' -> '+states(e.after)];
      case 'rs485_errors':return ['RS485 error summary',`${e.before} frame errors/rejections, ${e.after} timeouts since boot.`];
      default:return [e.kind,'Unrecognized event'];
    }
  }
  return {hex,age,enabled,driver,heartbeat,source,event,cells};
})();
if(typeof document!=='undefined'){
  const get=id=>document.getElementById(id),page=document.body.dataset.page;
  let timer=null,closed=false,controller=null,lastEvents=null;
  function kv(id,rows){const target=get(id);target.replaceChildren();for(const [label,value] of rows){const a=document.createElement('span'),b=document.createElement('span');a.textContent=label;b.textContent=value??'Unavailable';target.append(a,b);}}
  function renderEvents(){
    if(!lastEvents)return;const filter=get('eventFilter').value,target=get('eventRows');target.replaceChildren();let visible=0;
    for(const e of [...lastEvents.events].reverse()){
      if(filter!=='all'&&BridgeMonitoring.source(e.kind)!==filter)continue;
      const description=BridgeMonitoring.event(e),row=document.createElement('tr');
      const stamp=e.epoch_s?new Date(e.epoch_s*1000).toLocaleString():`Uptime ${(e.uptime_ms/1000).toFixed(1)} s`;
      for(const value of [stamp,BridgeMonitoring.source(e.kind).toUpperCase(),...description]){const cell=document.createElement('td');cell.textContent=value;row.append(cell);}target.append(row);visible++;
    }
    get('emptyEvents').hidden=visible>0;
    get('eventSummary').textContent=`${lastEvents.events.length}/${lastEvents.capacity} retained; ${lastEvents.overwritten} older events overwritten`;
  }
  function diagnostics(d){
    const r=d.rs485,C=BridgeMonitoring;get('rsState').textContent=r.fresh?'Fresh BMS data':r.basic_age_ms===null?'No BMS data received':'Stale BMS data';get('rsState').className='badge '+(r.fresh?'ok':'warn');
    kv('rsFreshness',[['Basic data age',C.age(r.basic_age_ms)],['Cell data age',C.age(r.cells_age_ms)],['Last framed reply',C.age(r.last_reply_age_ms)],['Last response time',r.last_reply_age_ms===null?'Unavailable':r.last_rtt_ms+' ms'],['Last reply command',r.last_reply_age_ms===null?'Not observed':C.hex(r.last_command)],['Last BMS status',r.last_reply_age_ms===null?'Not observed':C.hex(r.last_status)]]);
    kv('rsTraffic',[['Total requests',r.requests],['Read requests',r.read_requests],['Existing write requests',r.write_requests],['Valid response frames',r.valid_frames],['Basic replies',r.basic_replies],['Cell replies',r.cell_replies],['Parameter blocks read',r.parameter_blocks]]);
    kv('rsErrors',[['Timeout attempts',r.timeouts],['Checksum errors',r.checksum_errors],['Framing / payload errors',r.framing_errors],['Rejected replies',r.rejected_frames],['Skipped noise bytes',r.noise_bytes]]);
  }
  function powerstream(d){
    const p=d.powerstream,c=d.can,b=d.battery,C=BridgeMonitoring;
    get('psState').textContent=C.heartbeat(p.heartbeat_state);get('psState').className='badge '+(p.heartbeat_state===1?'ok':p.heartbeat_state===2?'warn':'unknown');
    kv('psPeer',[['Last observed serial',p.serial||'Not observed'],['Heartbeat age',C.age(p.heartbeat_age_ms)],['Heartbeat timeout',p.heartbeat_timeout_ms+' ms'],['Last parsed message',C.age(p.message_age_ms)],['Last message type',p.message_age_ms===null?'Not observed':C.hex(p.last_message_type)],['Parsed 0x14001 messages',p.parsed_messages]]);
    kv('canTraffic',[['Driver state',C.driver(c.driver_state)],['CAN reception',C.enabled(c.rx_enabled)],['CAN transmission',C.enabled(c.tx_enabled)],['Received frames',c.rx_frames],['Frames passed to decoder',c.frames_processed],['Last received frame',C.age(c.last_rx_age_ms)],['Last CAN identifier',c.last_rx_age_ms===null?'Not observed':C.hex(c.last_rx_id,8)],['TX frames queued',c.tx_queued]]);
    kv('canErrors',[['TX enqueue failures',c.tx_enqueue_failed],['Driver TX failures',c.tx_failed_count],['Bus errors',c.bus_error_count],['Software queue drops',c.rx_queue_dropped],['Driver RX missed',c.rx_missed_count],['Driver RX overruns',c.rx_overrun_count]]);
    kv('psLimits',[['Charge voltage',Number.isFinite(p.configured_charge_mv)?(p.configured_charge_mv/1000).toFixed(3)+' V':'Unavailable'],['Upper SOC limit',p.configured_soc_upper+' %'],['Lower SOC limit',p.configured_soc_lower+' %']]);
    const value=(n,unit)=>Number.isFinite(n)?n.toFixed(2)+' '+unit:'Unavailable';
    kv('batteryValues',[['Voltage',value(b.voltage,'V')],['Current',value(b.current,'A')],['Power',value(b.power_w,'W')],['Reading age',C.age(b.age_ms)]]);
    get('batteryObservation').classList.toggle('stale',b.age_ms===null||b.age_ms>10000);
  }
  async function refresh(){
    clearTimeout(timer);const current=new AbortController();controller=current;const timeout=setTimeout(()=>current.abort(),8000);
    try{const response=await fetch(page==='events'?'/api/events':'/api/diagnostics',{cache:'no-store',signal:current.signal});if(!response.ok)throw Error('HTTP '+response.status);const data=await response.json();if(closed)return;
      if(page==='events'){lastEvents=data;renderEvents();}else if(page==='diagnostics')diagnostics(data);else powerstream(data);
      get('fetchStatus').textContent='Updated '+new Date().toLocaleTimeString();get('fetchStatus').className='fetch-status';if(get('observations'))get('observations').classList.toggle('stale',false);
    }catch(error){if(!closed){get('fetchStatus').textContent='Update failed; displayed values may be stale: '+error.message;get('fetchStatus').className='fetch-status warn';if(get('observations'))get('observations').classList.toggle('stale',true);}}
    finally{clearTimeout(timeout);if(controller===current)controller=null;if(!closed)timer=setTimeout(refresh,2000);}
  }
  if(get('eventFilter'))get('eventFilter').addEventListener('change',renderEvents);
  if(get('refresh'))get('refresh').addEventListener('click',()=>{if(!controller)refresh();});
  window.addEventListener('pagehide',()=>{closed=true;clearTimeout(timer);controller?.abort();},{once:true});refresh();
}
