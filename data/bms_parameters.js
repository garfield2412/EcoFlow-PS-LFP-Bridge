/* JBD Software Board Universal Protocol V12, parameter command 0xFA.
 * Source: https://cdn-files.myshopline.com/file/store/1720492677212/JBD-Smart-BMS-RS485-RS232-UART-Protocl-New-pdf-WiFi.pdf
 * Register numbers below are DECIMAL. This page never writes a BMS parameter.
 */
const JBDParameters = (() => {
  const groups = [];
  function group(title, rows) { groups.push({title, rows}); }
  group('General and capacity', [
    [31,'Configured cell count','integer'],[0,'Nominal capacity','capacity'],[1,'Cycle capacity','capacity'],
    [112,'Learned capacity','capacity'],[2,'Full-charge voltage (SOC)','cellV'],[3,'End-of-discharge voltage (SOC)','cellV'],
    [4,'System consumption','mA'],[7,'Cycle count','integer'],[113,'Correction interval','s'],[122,'Sleep time','s']
  ]);
  group('Cell voltage protection', [
    [20,'Overvoltage: trip threshold','cellV'],[21,'Overvoltage: release threshold','cellV'],[51,'Overvoltage: delay','s'],
    [22,'Undervoltage: trip threshold','cellV'],[23,'Undervoltage: release threshold','cellV'],[50,'Undervoltage: delay','s']
  ]);
  group('Pack voltage protection', [
    [16,'Overvoltage: trip threshold','packV'],[17,'Overvoltage: release threshold','packV'],[49,'Overvoltage: delay','s'],
    [18,'Undervoltage: trip threshold','packV'],[19,'Undervoltage: release threshold','packV'],[48,'Undervoltage: delay','s']
  ]);
  group('Charge temperature protection', [
    [8,'Overtemperature: trip threshold','temp'],[9,'Overtemperature: release threshold','temp'],[45,'Overtemperature: delay','s'],
    [10,'Undertemperature: trip threshold','temp'],[11,'Undertemperature: release threshold','temp'],[44,'Undertemperature: delay','s']
  ]);
  group('Discharge temperature protection', [
    [12,'Overtemperature: trip threshold','temp'],[13,'Overtemperature: release threshold','temp'],[47,'Overtemperature: delay','s'],
    [14,'Undertemperature: trip threshold','temp'],[15,'Undertemperature: release threshold','temp'],[46,'Undertemperature: delay','s']
  ]);
  group('Current protection', [
    [24,'Charge overcurrent: threshold','current'],[52,'Charge overcurrent: delay','s'],[53,'Charge overcurrent: release delay','s'],
    [25,'Discharge overcurrent: threshold','dischargeCurrent'],[54,'Discharge overcurrent: delay','s'],[55,'Discharge overcurrent: release delay','s']
  ]);
  group('Balancing and sensors', [
    [26,'Balancing: start voltage','cellV'],[27,'Balancing: minimum difference','mV'],[28,'Shunt resistance','shunt'],
    [29,'Feature configuration','flags'],[30,'Enabled temperature sensors','ntcs'],[32,'Switch time','s'],[33,'LED operating time','s']
  ]);
  group('SOC voltage points', [
    [111,'100 %','cellV'],[106,'90 %','cellV'],[34,'80 %','cellV'],[107,'70 %','cellV'],[35,'60 %','cellV'],
    [108,'50 %','cellV'],[36,'40 %','cellV'],[109,'30 %','cellV'],[37,'20 %','cellV'],[110,'10 %','cellV']
  ]);
  group('Hardware protection', [
    [38,'Hardware overvoltage','cellV'],[39,'Hardware undervoltage','cellV'],
    [40,'Secondary overcurrent (IC-specific)','raw'],[41,'Short circuit (IC-specific)','raw'],
    [42,'Hardware delays (IC-specific)','raw'],[43,'Short circuit: release delay','s']
  ]);
  group('Ratings and other parameters', [
    [114,'Rated voltage','tenthV'],[115,'Rated current','A'],[116,'Maximum power','W'],[117,'Rated charging voltage','tenthV'],
    [118,'Rated discharge current','A'],[119,'Rated charging current','A'],[120,'Rated discharge power','W'],[121,'Minimum detected current','mA'],
    [104,'GPS cutoff voltage','cellV'],[105,'GPS cutoff delay','s']
  ]);
  group('BMS information', [[5,'Production date','date'],[6,'Serial number','integer'],
    [56,'Manufacturer','text',16],[72,'BMS identifier','text',16],[88,'Barcode','text',16]]);
  const flagNames = ['Low-current switch','Short-circuit load detection','Balancing','Balance only while charging',
    'LED','LED count (bit)','FCC limit','RTC','Charge handshake','GPS','Buzzer','Starter battery mode','Extended current/capacity units'];
  function ready(s,index) { return s.status?.[index] === 1 && Number.isInteger(s.raw?.[index]); }
  function hex(value) { return '0x' + value.toString(16).toUpperCase().padStart(4,'0'); }
  function decode(row,s) {
    const [index,,type,count=1] = row;
    for (let i=0;i<count;i++) {
      if (!ready(s,index+i)) return s.status?.[index+i] === 2 ? 'No valid response / unsupported' : 'Not read yet';
    }
    const value=s.raw[index];
    if (type==='text') {
      const bytes=[];
      for(let i=0;i<count;i++) bytes.push(s.raw[index+i]>>8,s.raw[index+i]&255);
      if(bytes[0]>bytes.length-1) return 'Invalid text length (check raw data)';
      return bytes.slice(1,1+bytes[0]).map(b=>b>=32&&b<127 ? String.fromCharCode(b) : '?').join('') || '(empty)';
    }
    if (type==='raw') return hex(value) + ' (raw value; IC-specific decoding)';
    if (type==='flags') return flagNames.map((name,i)=>(value&(1<<i) ? '[on] ' : '[off] ')+name).join(' / ') +
      (value&0xe000 ? ' / Other bits: '+hex(value&0xe000) : '');
    if (type==='ntcs') return Array.from({length:16},(_,i)=>value&(1<<i) ? String(i+1) : null).filter(Boolean).join(', ') || 'None';
    if (type==='capacity'||type==='current'||type==='dischargeCurrent') {
      if(!ready(s,29)) {
        return s.running && s.status?.[29] === 0
          ? 'Reading units...'
          : 'Unknown units (feature configuration unavailable)';
      }
      const scale=s.raw[29]&(1<<12) ? 0.1 : 0.01;
      const n=type==='dischargeCurrent' ? Math.abs(value&0x8000 ? value-65536 : value) : value;
      return (n*scale).toFixed(2) + (type==='capacity' ? ' Ah' : ' A');
    }
    if(type==='cellV') return (value/1000).toFixed(3)+' V';
    if(type==='packV') return (value/100).toFixed(2)+' V';
    if(type==='tenthV') return (value/10).toFixed(1)+' V';
    if(type==='temp') return ((value-2731)/10).toFixed(1)+' \u00b0C';
    if(type==='shunt') return ((value&0x7fff)*(value&0x8000 ? 0.01 : 0.1)).toFixed(2)+' mOhm';
    if(type==='date') {
      const day=value&31,month=(value>>5)&15,year=2000+(value>>9);
      return month>=1&&month<=12&&day>=1&&day<=31 ? `${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}` : 'Invalid date';
    }
    return String(value)+(type==='integer' ? '' : ' '+type);
  }
  function capacityPreview(snapshot, input) {
    if (!snapshot || snapshot.running || !ready(snapshot, 0) || !ready(snapshot, 29)) {
      throw Error('Read the BMS parameters first.');
    }
    const match = /^(\d{1,5})(?:\.(\d{1,2}))?$/.exec(input.trim().replace(',', '.'));
    if (!match) throw Error('Enter a capacity in Ah with up to two decimal places.');
    const hundredths = Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'));
    const extended = Boolean(snapshot.raw[29] & (1 << 12));
    const raw = hundredths / (extended ? 10 : 1);
    if (!Number.isInteger(raw) || raw < 1 || raw > 65535) {
      throw Error(extended ? 'Use 0.1 Ah steps from 0.1 to 6553.5 Ah.' : 'Use 0.01 Ah steps from 0.01 to 655.35 Ah.');
    }
    return {raw, oldAh: decode([0, '', 'capacity'], snapshot), newAh: (hundredths / 100).toFixed(2) + ' Ah'};
  }
  return {groups,decode,hex,ready,capacityPreview};

})();

if (typeof document !== 'undefined') {
  const get=id=>document.getElementById(id);
  const fields=[];
  const editors=new Map();
  const drafts=new Map();
  const editable=new Map([[0,{unit:'Ah',preview:JBDParameters.capacityPreview}]]);
  let latest=null;
  JBDParameters.groups.forEach(group=>{
    const card=document.createElement('section');card.className='card';
    const heading=document.createElement('h2');heading.textContent=group.title;card.append(heading);
    group.rows.forEach(row=>{
      const item=document.createElement('div');item.className='parameter';
      const label=document.createElement('div');label.className='label';label.textContent=row[1];
      const value=document.createElement('div');value.className='value';value.textContent='Not read yet';
      const raw=document.createElement('div');raw.className='raw';
      item.append(label,value);
      if (editable.has(row[0])) {
        const input=document.createElement('input');
        input.id='parameter-'+row[0];
        input.type='text';
        input.inputMode='decimal';
        input.maxLength=8;
        input.setAttribute('aria-label',row[1]+' ('+editable.get(row[0]).unit+')');
        const unit=document.createElement('span');
        unit.textContent=editable.get(row[0]).unit;
        const editor=document.createElement('div');
        editor.className='parameter-editor';
        editor.hidden=true;
        const hint=document.createElement('small');
        hint.className='muted parameter-editor-hint';
        hint.id=input.id+'-hint';
        input.setAttribute('aria-describedby',hint.id);
        editor.append(input,unit);
        item.append(editor,hint);
        editors.set(row[0],{input,editor,hint,value});
        input.addEventListener('input',()=>{
          const existing=drafts.get(row[0]);
          drafts.set(row[0],{text:input.value,baseline:existing?.baseline ?? latest});
          syncChanges();
        });
      }
      item.append(raw);card.append(item);fields.push({row,value,raw});
    });
    get('groups').append(card);
  });
  let timer=null,controller=null,closed=false;
  const capacityRoute = '/api/bms/parameters/capacity-test';
  let capacityReady = false;
  const capacityWrite = get('capacityWrite');
  function syncChanges() {
    const changes=[];
    let invalid=false;
    for (const [index,field] of editors) {
      const draft=drafts.get(index);
      const available=latest && !latest.running &&
        JBDParameters.ready(latest,index) && JBDParameters.ready(latest,29);
      field.editor.hidden=!available&&!draft;
      field.value.hidden=!field.editor.hidden;
      field.input.disabled=!available||!capacityReady;
      const step=available ? 'Step: '+(latest.raw[29] & 4096 ? '0.1' : '0.01')+' Ah' : '';
      field.hint.textContent=step;
      field.hint.toggleAttribute('data-step-only',!draft);
      field.input.removeAttribute('aria-invalid');
      if (!draft) {
        field.input.value=available ? JBDParameters.decode([index,'','capacity'],latest).split(' ')[0] : '';
        continue;
      }
      try {
        if (!available) throw Error('Waiting for current parameters.');
        if (latest.raw[index]!==draft.baseline.raw[index] || latest.raw[29]!==draft.baseline.raw[29]) {
          throw Error('The saved value or units changed. Discard this edit and review the current value.');
        }
        const change=editable.get(index).preview(draft.baseline,draft.text);
        if (change.raw===latest.raw[index]) {
          drafts.delete(index);
        } else {
          changes.push({index,...change});
          field.hint.textContent='Unsaved change. Current: '+change.oldAh+'. '+step;
        }
      } catch(error) {
        invalid=true;
        field.input.setAttribute('aria-invalid','true');
        field.hint.textContent=error.message;
      }
    }
    get('changeCount').textContent=changes.length===1 ? '1 unsaved change' : changes.length+' unsaved changes';
    capacityWrite.disabled=!capacityReady||invalid||!changes.length;
    get('discardChanges').disabled=!drafts.size||!capacityReady;
    return changes;
  }
  get('discardChanges').addEventListener('click',()=>{drafts.clear();syncChanges();});
  async function capacityStatus() {
    const response = await fetch(capacityRoute, {cache:'no-store',signal:AbortSignal.timeout(6000)});
    if (!response.ok) return;
    const state = await response.text();
    capacityReady = ['ready','verified','rejected'].includes(state);
    get('capacityTest').hidden = false;
    get('capacityResult').textContent = ({
      ready:'',
      queued:'Write queued.',
      busy:'Write in progress.',
      checking:'Waiting for the parameter scan to confirm the saved value.',
      rejected:'Preflight failed. Check connection, current and parameter values.',
      verified:'Write acknowledged and verified by readback. The parameter scan has restarted.',
      unknown:'Write result unknown. Inspect the new parameter scan before taking further action.'
    })[state] ?? '';
    syncChanges();
    if (!closed && (state === 'queued' || state === 'busy' || state === 'checking')) {
      setTimeout(() => capacityStatus().catch(() => {
        get('capacityResult').textContent = 'Status unavailable. Read the parameters again before further action.';
      }), 1000);
    }
  }
  get('capacityExport').addEventListener('click', () => {
    if (!latest || latest.running || !JBDParameters.ready(latest,0) || !JBDParameters.ready(latest,29)) {
      get('capacityResult').textContent = 'Read the parameters before exporting.';
      return;
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(latest,null,2)], {type:'application/json'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'jbd-parameters-before.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    syncChanges();
  });
  capacityWrite.addEventListener('click', async () => {
    try {
      const changes=syncChanges();
      if (capacityWrite.disabled || changes.length!==1 || changes[0].index!==0) return;
      const proposed=changes[0];
      const baseline=drafts.get(0).baseline;
      if (!window.confirm('Write nominal capacity from ' + proposed.oldAh + ' to ' + proposed.newAh +
          '? Charging and loads must be disconnected. Protection event counters may be reset.')) return;
      capacityWrite.disabled = true;
      capacityReady = false;syncChanges();
      const response = await fetch(capacityRoute, {
        method:'POST', headers:{'X-BMS-Capacity-Test':'confirmed'},
        body:new URLSearchParams({before:baseline.raw[0], after:proposed.raw, flags:baseline.raw[29]}),
        signal:AbortSignal.timeout(6000)
      });
      if (!response.ok) throw Error('Request rejected. Check the current parameter scan.');
      drafts.clear();latest=null;syncChanges();
      refresh();
      await capacityStatus();
    } catch (error) {
      get('capacityResult').textContent = error.message + ' Check the result before attempting another write.';
    }
  });
  capacityStatus().catch(() => {});

  async function request(url,options={}) {
    controller=new AbortController();const timeout=setTimeout(()=>controller?.abort(),8000);
    try {const response=await fetch(url,{...options,cache:'no-store',signal:controller.signal});
      const data=await response.json();if(!response.ok) throw Error(data.error||`HTTP ${response.status}`);return data;
    } finally {clearTimeout(timeout);controller=null;}
  }
  async function refresh() {
    clearTimeout(timer);
    try {
      const s=await request('/api/bms/parameters');
      if(closed)return;
      latest=s;
      fields.forEach(({row,value,raw})=>{
        value.textContent=JBDParameters.decode(row,s);
        value.classList.toggle('missing',!JBDParameters.ready(s,row[0]));
        const parts=[];
        for(let i=0;i<(row[3]||1);i++) if(JBDParameters.ready(s,row[0]+i)) parts.push(JBDParameters.hex(s.raw[row[0]+i]));
        raw.textContent=`Parameter ${row[0]}`+(parts.length ? ' | '+parts.join(' ') : '');
      });
      syncChanges();
      const ok=s.status.filter(v=>v===1).length;
      const failed=s.status.filter(v=>v===2).length;
      get('progress').max=s.total;get('progress').value=s.completed;
      get('read').disabled=s.running;
      get('status').textContent=!s.started ? 'Ready to read.' : s.running ?
        `Reading: ${s.completed}/${s.total} registers (${ok} received, ${failed} without response)` :
        `Complete: ${ok}/${s.total} registers received, ${failed} without a valid response.`;
      get('age').textContent=Number.isFinite(s.age_ms) ? `Last block read ${Math.floor(s.age_ms/1000)} s ago` : '';
      if(!closed)timer=setTimeout(refresh,s.running?1000:5000);
    } catch(error) {
      if(closed)return;
      latest=null;syncChanges();
      get('status').textContent='Request failed: '+error.message;
      get('read').disabled=false;timer=setTimeout(refresh,5000);
    }
  }
  get('read').addEventListener('click',async()=>{
    clearTimeout(timer);latest=null;syncChanges();get('read').disabled=true;
    try {await request('/api/bms/parameters/read',{method:'POST'});await refresh();}
    catch(error){get('status').textContent=error.message;get('read').disabled=false;timer=setTimeout(refresh,3000);}
  });
  window.addEventListener('pagehide',()=>{closed=true;clearTimeout(timer);controller?.abort();});
  refresh();
}
