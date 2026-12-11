// Browser-only, bounded history. No extra BMS queries or external chart libraries.
class BmsHistory {
  constructor(capacity=240) {
    this.capacity=capacity;this.times=new Float64Array(capacity);
    this.voltage=new Float64Array(capacity);this.current=new Float64Array(capacity);
    this.soc=new Float64Array(capacity);
    this.temperatures=Array.from({length:4},()=>new Float64Array(capacity));
    this.temperature=this.temperatures[0];
    this.clear();
  }
  clear(){this.head=0;this.count=0;this.lastSource=-Infinity;}
  index(i){return (this.head-this.count+i+this.capacity)%this.capacity;}
  add(d,now){
    if(!Number.isFinite(d.basic_age_ms)||d.basic_age_ms<0||d.basic_age_ms>10000||
       !Number.isFinite(d.voltage)||!Number.isFinite(d.current))return false;
    const source=now-d.basic_age_ms;
    // Repeated WebSocket snapshots must not manufacture extra BMS samples.
    if(source-this.lastSource<1000)return false;
    this.times[this.head]=source;this.voltage[this.head]=d.voltage;this.current[this.head]=d.current;
    this.soc[this.head]=Number.isFinite(d.soc)&&d.soc>=0&&d.soc<=100?d.soc:NaN;
    const temperatures=Array.isArray(d.temperatures_c)?d.temperatures_c:[d.temperature];
    for(let i=0;i<4;i++)this.temperatures[i][this.head]=Number.isFinite(temperatures[i])?temperatures[i]:NaN;
    this.head=(this.head+1)%this.capacity;this.count=Math.min(this.count+1,this.capacity);
    this.lastSource=source;return true;
  }
}
const BMS_SENSOR_COLORS=['#f5b846','#5dd4ff','#f08fc7','#32d5a0'];
function bmsChartSeries(history,key){return key==='temperature'?history.temperatures:[history[key]];}
function bmsChartHasData(history,key,now){
  return bmsChartSeries(history,key).some(series=>{
    for(let i=0;i<history.count;i++){const n=history.index(i);if(history.times[n]>=now-600000&&Number.isFinite(series[n]))return true;}
    return false;
  });
}
function bmsChartRange(history,key,now){
  if(key==='soc')return [0,100];
  let min=Infinity,max=-Infinity;
  for(const series of bmsChartSeries(history,key))for(let i=0;i<history.count;i++){
    const n=history.index(i);if(history.times[n]<now-600000||!Number.isFinite(series[n]))continue;
    min=Math.min(min,series[n]);max=Math.max(max,series[n]);
  }
  if(key==='current'){const bound=Math.max(1,Math.abs(Number.isFinite(min)?min:0),Math.abs(Number.isFinite(max)?max:0))*1.15;return [-bound,bound];}
  if(!Number.isFinite(min))return [0,1];
  const pad=Math.max(key==='temperature'?1:.05,(max-min)*.15);return [min-pad,max+pad];
}
function drawBmsChart(canvas,history,key,color,now){
  const width=Math.round(canvas.getBoundingClientRect().width),height=190;
  if(width<60)return;
  const ratio=Math.min(window.devicePixelRatio||1,2);
  if(canvas.width!==Math.round(width*ratio)||canvas.height!==Math.round(height*ratio)){
    canvas.width=Math.round(width*ratio);canvas.height=Math.round(height*ratio);
  }
  const ctx=canvas.getContext('2d');if(!ctx)return;
  ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,width,height);
  const left=48,right=12,top=12,bottom=28,w=width-left-right,h=height-top-bottom;
  const range=bmsChartRange(history,key,now),lo=range[0],hi=range[1];
  const first=history.count?history.times[history.index(0)]:now;
  const duration=Math.min(600000,Math.max(60000,now-first)),start=now-duration;
  const x=t=>left+(t-start)/duration*w,y=v=>top+(hi-v)/(hi-lo)*h;
  ctx.font='10px system-ui';ctx.textAlign='right';ctx.textBaseline='middle';ctx.lineWidth=1;
  for(let i=0;i<=4;i++){
    const value=lo+(hi-lo)*i/4,yy=y(value);
    ctx.strokeStyle='#26374d';ctx.beginPath();ctx.moveTo(left,yy);ctx.lineTo(width-right,yy);ctx.stroke();
    ctx.fillStyle='#91a2bc';ctx.fillText(value.toFixed(key==='voltage'?2:1),left-8,yy);
  }
  if(key==='current'){
    ctx.setLineDash([4,4]);ctx.strokeStyle='#61758e';ctx.beginPath();ctx.moveTo(left,y(0));ctx.lineTo(width-right,y(0));ctx.stroke();ctx.setLineDash([]);
  }
  ctx.fillStyle='#91a2bc';ctx.textBaseline='top';ctx.textAlign='left';
  ctx.fillText(duration<120000?'-60 s':`-${Math.round(duration/60000)} min`,left,height-17);
  ctx.textAlign='right';ctx.fillText('now',width-right,height-17);
  const allSeries=bmsChartSeries(history,key);
  allSeries.forEach((series,seriesIndex)=>{
    const lineColor=key==='temperature'?BMS_SENSOR_COLORS[seriesIndex]:color;
    ctx.strokeStyle=lineColor;ctx.lineWidth=2;ctx.lineJoin='round';ctx.lineCap='round';ctx.beginPath();
    let previous=null,last=null;
    for(let i=0;i<history.count;i++){
      const n=history.index(i),time=history.times[n];if(time<start)continue;
      if(!Number.isFinite(series[n])){previous=null;continue;}
      const xx=x(time),yy=y(series[n]);
      if(previous===null||time-previous>10000)ctx.moveTo(xx,yy);else ctx.lineTo(xx,yy);
      previous=time;last=[xx,yy];
    }
    ctx.stroke();
    if(last){ctx.fillStyle=lineColor;ctx.beginPath();ctx.arc(last[0],last[1],3,0,Math.PI*2);ctx.fill();}
  });
}
function createBmsDashboard(panel){
  const get=id=>document.getElementById(id),history=new BmsHistory();
  let socket=null,retryTimer=null,retry=500,closed=false,lastMessage=null,lastData=null,receivedAt=0;
  const sensorFields=[];
  const fmt=(n,d=2)=>Number.isFinite(n)?n.toFixed(d):'\u2014';
  function status(text,kind){get('status').textContent=text;get('dot').className='dot '+kind;}
  function paint(){
    if(!get('historyDetails').open)return;
    const now=performance.now();
    drawBmsChart(get('voltageChart'),history,'voltage','#5dd4ff',now);
    drawBmsChart(get('currentChart'),history,'current','#32d5a0',now);
    drawBmsChart(get('temperatureChart'),history,'temperature','#f5b846',now);
    drawBmsChart(get('socChart'),history,'soc','#b58aff',now);
    for(const key of ['voltage','current','temperature','soc'])get(key+'Empty').hidden=bmsChartHasData(history,key,now);
  }
  function tick(){
    const now=performance.now(),messageAge=lastMessage===null?null:now-lastMessage;
    get('stale').textContent=messageAge===null?'Waiting for data':messageAge<3000?'Receiving':`${Math.floor(messageAge/1000)} s since last message`;
    const fresh=lastData&&Number.isFinite(lastData.basic_age_ms)&&lastData.basic_age_ms+now-receivedAt<=10000;
    const cells = lastData?.cells_mv;
    const freshCells = fresh && Number.isFinite(lastData.cells_age_ms) &&
      lastData.cells_age_ms + now - receivedAt <= 10000;
    const completeCells = freshCells && Array.isArray(cells) && cells.length > 0 &&
      cells.every(mv => Number.isFinite(mv) && mv > 0);
    get('averageCellVal').textContent = completeCells
      ? (cells.reduce((sum, mv) => sum + mv, 0) / cells.length / 1000).toFixed(3) + ' V'
      : '\u2014';
    if(!fresh)get('flowState').textContent=lastData?'Data stale':'Waiting for data';
    else if(!Number.isFinite(lastData.current))get('flowState').textContent='Current unavailable';
    else get('flowState').textContent=Math.abs(lastData.current)<.02?'Idle':lastData.current>0?'Charging':'Discharging';
    get('mosReadings').classList.toggle('telemetry-stale',!fresh);
    get('sensorReadings').classList.toggle('telemetry-stale',!fresh);
    if(!document.hidden)paint();
  }
  function render(d){
    const now=performance.now();lastMessage=now;lastData=d;receivedAt=now;
    panel.update(d);get('last').textContent=new Date().toLocaleTimeString();
    const soc=Number.isFinite(d.soc)&&d.soc>=0&&d.soc<=100?d.soc:null;
    get('socVal').textContent=soc===null?'\u2014':`${soc} %`;
    get('socArc').setAttribute('stroke-dasharray',`${soc===null?0:soc} 100`);
    get('socGauge').setAttribute('aria-label',soc===null?'State of charge unavailable':`State of charge: ${soc} percent`);
    get('voltageVal').textContent=Number.isFinite(d.voltage)?`${fmt(d.voltage)} V`:'\u2014';
    get('currentVal').textContent=Number.isFinite(d.current)?`${d.current>0?'+':''}${fmt(d.current)} A`:'\u2014';
    get('powerVal').textContent=Number.isFinite(d.voltage)&&Number.isFinite(d.current)?`${fmt(d.voltage*d.current,1)} W`:'\u2014';
    get('temperatureVal').textContent=Number.isFinite(d.temperature)?`${fmt(d.temperature,1)} \u00b0C`:'\u2014';
    for(const [key,id] of [['chgruntime','chgruntimeVal'],['disruntime','disruntimeVal']])
      get(id).textContent=Number.isFinite(d[key])?`${d[key]} min`:'\u2014';
    get('remainingVal').textContent=Number.isFinite(d.remaining_capacity_ah)?`${fmt(d.remaining_capacity_ah)} Ah`:'\u2014';
    get('nominalVal').textContent=Number.isFinite(d.nominal_capacity_ah)?`${fmt(d.nominal_capacity_ah)} Ah`:'\u2014';
    get('cyclesVal').textContent=Number.isInteger(d.cycle_count)?String(d.cycle_count):'\u2014';
    for(const [key,id] of [['charge_mosfet','chargeMosVal'],['discharge_mosfet','dischargeMosVal']]){
      const node=get(id),known=typeof d[key]==='boolean';
      node.textContent=known?(d[key]?'Enabled':'Disabled'):'Unavailable';
      node.classList.toggle('mos-on',known&&d[key]);node.classList.toggle('mos-off',known&&!d[key]);
    }
    const balance=Array.isArray(d.balancing)?d.balancing:null;
    const balanceKnown=balance&&balance.length>0&&balance.every(value=>typeof value==='boolean');
    const active=balanceKnown?balance.filter(Boolean).length:0;
    get('balanceVal').textContent=balanceKnown?(active?`${active} active`:'Inactive'):'Unavailable';
    get('balanceVal').classList.toggle('mos-on',active>0);
    const temperatures=Array.isArray(d.temperatures_c)?d.temperatures_c.slice(0,4):[];
    if(sensorFields.length!==temperatures.length){
      get('sensorReadings').replaceChildren();get('temperatureLegend').replaceChildren();sensorFields.length=0;
      temperatures.forEach((_,i)=>{
        const box=document.createElement('div'),label=document.createElement('span'),value=document.createElement('strong');
        label.textContent=`Sensor ${i+1}`;label.style.color=BMS_SENSOR_COLORS[i];box.append(label,value);
        get('sensorReadings').append(box);sensorFields.push(value);
        const legend=document.createElement('span');legend.textContent=`Sensor ${i+1}`;legend.style.color=BMS_SENSOR_COLORS[i];
        get('temperatureLegend').append(legend);
      });
    }
    temperatures.forEach((value,i)=>{sensorFields[i].textContent=Number.isFinite(value)?`${fmt(value,1)} \u00b0C`:'Unavailable';});
    get('sensorReadings').setAttribute('aria-label',temperatures.length?`${temperatures.length} reported temperature sensors`:'No temperature sensors reported');
    history.add(d,now);tick();
  }
  function connect(){
    if(closed)return;clearTimeout(retryTimer);
    const old=socket;socket=null;if(old)old.close();
    const ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/bms');socket=ws;
    status('Connecting...','warn');
    ws.onopen=()=>{if(socket!==ws||closed)return;retry=500;status('Connected','ok');};
    ws.onmessage=e=>{if(socket!==ws||closed)return;let d;try{d=JSON.parse(e.data)}catch{return;}
      if(d&&typeof d==='object'&&'voltage' in d&&'current' in d)render(d);};
    ws.onerror=()=>{if(socket===ws&&!closed){status('Connection interrupted','warn');ws.close();}};
    ws.onclose=()=>{if(socket!==ws||closed)return;status('Reconnecting...','warn');retryTimer=setTimeout(connect,retry);retry=Math.min(retry*2,10000);};
  }
  function clearHistory(){history.clear();paint();}
  // Set the compact defaults once. Live updates never change the user's choice.
  const compact=typeof window.matchMedia==='function'&&window.matchMedia('(max-width:650px)').matches;
  get('statusDetails').open=!compact;get('historyDetails').open=!compact;
  get('historyDetails').addEventListener('toggle',paint);
  get('reconnect').addEventListener('click',()=>{retry=500;connect();});
  get('clearHistory').addEventListener('click',clearHistory);
  let timer;
  const resize=()=>{if(!document.hidden)paint();};
  const visibility=()=>{if(!document.hidden)tick();};
  function resume(){
    closed=false;retry=500;
    timer=setInterval(tick,1000);
    window.addEventListener('resize',resize);
    document.addEventListener('visibilitychange',visibility);
    connect();tick();
  }
  window.addEventListener('pagehide',()=>{
    closed=true;clearTimeout(retryTimer);clearInterval(timer);
    window.removeEventListener('resize',resize);
    document.removeEventListener('visibilitychange',visibility);
    const previous=socket;socket=null;if(previous)previous.close();
  });
  window.addEventListener('pageshow',event=>{if(event.persisted&&closed)resume();});
  resume();
  return {history,render,clearHistory};
}
