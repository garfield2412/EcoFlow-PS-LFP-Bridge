const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.join(__dirname, '..');
const elements = {};
function element() {
  const classes = new Set();
  return {checked:false,handlers:{},addEventListener(k,f){this.handlers[k]=f},textContent:'',children:[],style:{},title:'',
    classList:{toggle(name,on){on ? classes.add(name) : classes.delete(name)},contains(name){return classes.has(name)}},
    setAttribute(){},replaceChildren(){this.children=[]},append(...nodes){this.children.push(...nodes)}};
}
let now = 0;
const timers = [];
const c = {document:{getElementById(id){return elements[id] ||= element()},createElement:element},
  performance:{now(){return now}},setInterval(fn){timers.push(fn)}};
vm.createContext(c);
vm.runInContext(fs.readFileSync(path.join(root,'data/bms_panel.js'),'utf8'),c);
vm.runInContext("var panel = createBmsPanel({age:'age',protection:'protection',card:'card',dataCard:'data',count:'count',min:'min',max:'max',delta:'delta',cells:'cells',volts:true})",c);
assert.match(elements.age.textContent,/No BMS/);
assert.ok(elements.card.classList.contains('bms-stale'));
function update(cells,bits=0,extra={}) {
  c.d = {cells_mv:cells,min_cell_mv:Math.min(...cells),max_cell_mv:Math.max(...cells),
    cell_delta_mv:Math.max(...cells)-Math.min(...cells),basic_age_ms:0,cells_age_ms:100,
    protection_bits:bits,fw_version:'2.1.5-garfield.1',fw_build:'test',...extra};
  vm.runInContext('panel.update(d)',c);
}
update([3200,3300,3400]);
assert.equal(elements.count.textContent,'3');
assert.equal(elements.delta.textContent,'200 mV');
assert.equal(elements.cells.children[1].children[1].textContent,'3.200 V');
assert.equal(elements.cells.children[1].children[0].style.width,'64%');
assert.ok(elements.cells.children[1].classList.contains('bms-low'));
assert.ok(elements.cells.children[5].classList.contains('bms-high'));
assert.ok(!elements.card.classList.contains('bms-stale'));
const field=elements.cells.children[1];update([3200,3300,3400]);assert.equal(elements.cells.children[1],field);
now=11000;timers.forEach(fn=>fn());assert.match(elements.age.textContent,/STALE/);
assert.match(elements.protection.textContent,/Last known/);assert.ok(elements.data.classList.contains('bms-stale'));
update([3300],2,{basic_age_ms:12000,cells_age_ms:0});assert.match(elements.age.textContent,/STALE/);
update([3300],2,{basic_age_ms:0,cells_age_ms:12000});assert.match(elements.age.textContent,/STALE/);
update([3300],2);assert.match(elements.protection.textContent,/Cell undervoltage/);
assert.ok(!elements.card.classList.contains('bms-stale'));assert.ok(elements.protection.classList.contains('bms-protection-active'));
for(let bit=0;bit<13;bit++) {c.bits=1<<bit;assert.doesNotMatch(vm.runInContext('bmsProtectionText(bits)',c),/No active/)}
c.bits=0x2000;assert.match(vm.runInContext('bmsProtectionText(bits)',c),/Unknown protection/);
update(Array(16).fill(3300));assert.equal(elements.cells.children.length,32);assert.equal(elements.delta.textContent,'0 mV');
assert.ok(elements.cells.children[1].classList.contains('bms-low'));assert.ok(elements.cells.children[1].classList.contains('bms-high'));
update([null],0,{min_cell_mv:null,max_cell_mv:null,cell_delta_mv:null,basic_age_ms:null,cells_age_ms:null});
assert.equal(elements.cells.children[1].children[1].textContent,'\u2014');assert.match(elements.protection.textContent,/unavailable/);
update([3300],0,{fw_version:'old'});assert.equal(elements.version,undefined);
c.d={cells_mv:[3300,3310],min_cell_mv:3300,max_cell_mv:3310,cell_delta_mv:10,basic_age_ms:0,cells_age_ms:0,protection_bits:0,balancing:[true,false]};vm.runInContext('panel.update(d)',c);
assert.ok(elements.cells.children[1].classList.contains('bms-balancing'));assert.match(elements.cells.children[1].children[1].textContent,/BAL/);assert.match(elements.cells.children[1].title,/Balancing active/);
c.d.balancing=[false,false];vm.runInContext('panel.update(d)',c);assert.ok(!elements.cells.children[1].classList.contains('bms-balancing'));assert.doesNotMatch(elements.cells.children[1].children[1].textContent,/BAL/);
assert.equal(vm.runInContext('bmsExtremeCells([3300,3310,3310],3310)',c),'Cells 2, 3');
assert.equal(vm.runInContext('bmsExtremeCells([3300,3300],3300)',c),'All 2 cells');
assert.equal(vm.runInContext('bmsExtremeCells([null,3300],null)',c),'Unavailable');
assert.equal(vm.runInContext('bmsExtremeCells([3300,3310],3300)',c),'Cell 1');
vm.runInContext("var zoomPanel = createBmsPanel({age:'zAge',protection:'zProtection',card:'zCard',count:'zCount',min:'zMin',max:'zMax',delta:'zDelta',cells:'zCells',minIndex:'zMinIndex',maxIndex:'zMaxIndex',zoom:'zoom',scaleNote:'scale',volts:true})",c);
c.z={cells_mv:[3260,3262],min_cell_mv:3260,max_cell_mv:3262,cell_delta_mv:2,basic_age_ms:0,cells_age_ms:0,protection_bits:0};vm.runInContext('zoomPanel.update(z)',c);
assert.equal(elements.zMinIndex.textContent,'Cell 1');assert.equal(elements.zMaxIndex.textContent,'Cell 2');
assert.match(elements.scale.textContent,/Fixed scale/);const oldWidth=elements.zCells.children[1].children[0].style.width;
elements.zoom.checked=true;elements.zoom.handlers.change();assert.match(elements.scale.textContent,/ZOOMED scale/);
assert.match(elements.scale.textContent,/20 mV window/);assert.notEqual(elements.zCells.children[1].children[0].style.width,oldWidth);
c.outlier=vm.runInContext('bmsCellScale([3260,3262,207],true)',c);assert.ok(c.outlier.min<=207&&c.outlier.max>=3262);
assert.ok(!vm.runInContext('bmsCellScale([null],true).zoomed',c));
elements.zoom.checked=false;elements.zoom.handlers.change();assert.equal(elements.zCells.children[1].children[0].style.width,oldWidth);
for (const file of ['index.html','bms_readings.html']) {
 const html=fs.readFileSync(path.join(root,'data',file),'utf8');
 for (const script of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new vm.Script(script[1]);
 const config=html.match(/createBmsPanel\((\{[^;]+?\})\)/)[1];
 const ids=vm.runInNewContext('('+config+')');
 for(const [key,value] of Object.entries(ids)) if(key!=='volts') assert.ok(html.includes('id="'+value+'"'),file+': '+value);
 assert.ok(html.includes('/bms_panel.js?v=2.1.5-garfield.1'));
}
console.log('PASS: stale/no-data/recovery, both response ages, all protection bits, extrema/bars, 16 cells, missing values, hidden version metadata, page integration');
