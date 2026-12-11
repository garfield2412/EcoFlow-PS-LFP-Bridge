// Web UI release: keep aligned with FW_VERSION for paired deployments.
const BMS_UI_VERSION = '2.1.5-garfield.1';
const BMS_PROTECTIONS = [
  'Cell overvoltage', 'Cell undervoltage', 'Pack overvoltage', 'Pack undervoltage',
  'Charge overtemperature', 'Charge undertemperature', 'Discharge overtemperature',
  'Discharge undertemperature', 'Charge overcurrent', 'Discharge overcurrent',
  'Short circuit', 'Cell measurement IC fault', 'MOS software lock'
];
function bmsProtectionText(bits) {
  const active = BMS_PROTECTIONS.filter((_, i) => bits & (1 << i));
  if (bits & ~0x1fff) active.push('Unknown protection: 0x' + (bits & ~0x1fff).toString(16));
  return active.length ? active.join(' / ') : 'No active protection';
}
// Zoom always includes every valid reported cell, including outliers.
function bmsCellScale(cells,zoom){
  const valid=cells.filter(Number.isFinite);
  if(!zoom||!valid.length)return {min:0,max:5000,zoomed:false};
  const low=Math.min(...valid),high=Math.max(...valid);
  const padding=Math.max(5,(20-(high-low))/2);
  return {min:Math.max(0,Math.floor(low-padding)),max:Math.ceil(high+padding),zoomed:true};
}
function bmsExtremeCells(cells,value){
  if(!Number.isFinite(value))return 'Unavailable';
  const indices=[];cells.forEach((mv,i)=>{if(Number.isFinite(mv)&&mv===value)indices.push(i+1);});
  if(!indices.length)return 'Unavailable';
  if(indices.length===1)return `Cell ${indices[0]}`;
  if(indices.length===cells.length)return `All ${indices.length} cells`;
  return 'Cells '+indices.join(', ');
}
function createBmsPanel(ids) {
  const get = id => document.getElementById(id);
  const fields = [];
  let lastData=null;
  const zoom=ids.zoom?get(ids.zoom):null;
  if(zoom)zoom.addEventListener('change',()=>{if(lastData)renderCells(lastData);});
  let receivedAt = 0, basicAge = null, cellsAge = null;
  let protectionText = "Protection status unavailable", protectionKnown = false;
  const ageEl = get(ids.age), protectionEl = get(ids.protection), card = get(ids.card);
  function tick() {
    const elapsed = performance.now() - receivedAt;
    const valid = Number.isFinite(basicAge) && Number.isFinite(cellsAge);
    const age = valid ? Math.max(basicAge, cellsAge) + elapsed : null;
    const stale = age === null || age > 10000;
    ageEl.textContent = age === null ? 'No BMS readings received' :
      `BMS data: ${(age / 1000).toFixed(1)} s old` + (stale ? ' - STALE' : '');
    protectionEl.textContent = (stale && protectionKnown ? 'Last known: ' : '') + protectionText;
    card.classList.toggle('bms-stale', stale);
    if (ids.dataCard) get(ids.dataCard).classList.toggle('bms-stale', stale);
    ageEl.classList.toggle('bms-warning', stale);
  }
  setInterval(tick, 1000);
  tick();
  return { update(d) {
    basicAge = d.basic_age_ms ?? null;
    cellsAge = d.cells_age_ms ?? null;
    receivedAt = performance.now();
    const known = Number.isFinite(basicAge) && Number.isInteger(d.protection_bits);
    protectionKnown = known;
    protectionText = known ? bmsProtectionText(d.protection_bits) : 'Protection status unavailable';
    protectionEl.classList.toggle('bms-protection-active', known && d.protection_bits !== 0);
    lastData=d;
    renderCells(d);
    tick();
  }};
  function renderCells(d){
    const cells = Array.isArray(d.cells_mv) ? d.cells_mv : [];
    get(ids.count).textContent = String(cells.length);
    get(ids.min).textContent = format(d.min_cell_mv);
    if(ids.minIndex)get(ids.minIndex).textContent=bmsExtremeCells(cells,d.min_cell_mv);
    if(ids.maxIndex)get(ids.maxIndex).textContent=bmsExtremeCells(cells,d.max_cell_mv);
    const scale=bmsCellScale(cells,zoom&&zoom.checked);
    if(ids.scaleNote)get(ids.scaleNote).textContent=scale.zoomed?
      `ZOOMED scale: ${(scale.min/1000).toFixed(3)}-${(scale.max/1000).toFixed(3)} V (${scale.max-scale.min} mV window). Differences are magnified; all reported cells are included.`:
      (zoom&&zoom.checked?'Zoom unavailable: no valid readings. ':'')+'Fixed scale: 0-5 V per cell';
    get(ids.max).textContent = format(d.max_cell_mv);
    get(ids.delta).textContent = Number.isFinite(d.cell_delta_mv) ?
      String(d.cell_delta_mv) + (ids.volts ? ' mV' : '') : '—';
    if (fields.length !== cells.length) {
      const container = get(ids.cells);
      container.replaceChildren(); fields.length = 0;
      cells.forEach((_, i) => {
        const label = document.createElement('span'); label.className = 'bms-cell-label';
        const number = document.createElement('span'); number.textContent = `Cell ${String(i + 1).padStart(2, '0')}`;
        const lowBadge = document.createElement('span'); lowBadge.className = 'bms-extremum bms-extremum-low';
        lowBadge.textContent = '\u2193'; lowBadge.title = 'Lowest cell voltage'; lowBadge.hidden = true;
        lowBadge.setAttribute('role','img'); lowBadge.setAttribute('aria-label',lowBadge.title);
        const highBadge = document.createElement('span'); highBadge.className = 'bms-extremum bms-extremum-high';
        highBadge.textContent = '\u2191'; highBadge.title = 'Highest cell voltage'; highBadge.hidden = true;
        highBadge.setAttribute('role','img'); highBadge.setAttribute('aria-label',highBadge.title);
        label.append(number, lowBadge, highBadge);
        const value = document.createElement('span'); value.className = 'bms-cell';
        const fill = document.createElement('span'); fill.className = 'bms-bar'; fill.setAttribute('aria-hidden', 'true');
        const text = document.createElement('span'); text.className = 'bms-cell-text';
        value.append(fill, text); container.append(label, value); fields.push({lowBadge, highBadge, value, fill, text});
      });
    }
    cells.forEach((mv, i) => {
      const f = fields[i], valid = Number.isFinite(mv);
      f.text.textContent = valid ? `${(mv / 1000).toFixed(3)} V` : '—';
      f.fill.style.width = valid ? `${Math.max(0, Math.min(100, (mv-scale.min)/(scale.max-scale.min)*100))}%` : '0%';
      f.value.setAttribute('style', '--cell-fill:' + f.fill.style.width);
      const low = valid && mv === d.min_cell_mv, high = valid && mv === d.max_cell_mv;
      f.lowBadge.hidden = !low;
      f.highBadge.hidden = !high;
      f.value.classList.toggle('bms-low', low); f.value.classList.toggle('bms-high', high);
      const balancing = Array.isArray(d.balancing) && d.balancing[i] === true;
      f.value.classList.toggle('bms-balancing', balancing);
      f.text.textContent += balancing ? ' \u2022 BAL' : '';
      f.value.title = low && high ? 'Lowest and highest cell' : low ? 'Lowest cell' : high ? 'Highest cell' : '';
      if (balancing) f.value.title += (f.value.title ? ' / ' : '') + 'Balancing active';
    });
  }
  function format(mv) {
    return Number.isFinite(mv) ? (ids.volts ? `${(mv / 1000).toFixed(3)} V` : String(mv)) : '—';
  }
}
