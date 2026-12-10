const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const root=path.join(__dirname,'..'),c={};vm.createContext(c);vm.runInContext(fs.readFileSync(path.join(root,'data/bms_parameters.js'),'utf8'),c);const api=vm.runInContext('JBDParameters',c);
function state(){return {raw:Array(123).fill(null),status:Array(123).fill(0)}}
let s=state();const row=(index,type,count)=>[index,'test',type,...(count?[count]:[])];
assert.match(api.decode(row(0,'capacity'),s),/Not read/);s.status[0]=2;assert.match(api.decode(row(0,'capacity'),s),/No valid/);
s.status[0]=1;s.raw[0]=4500;assert.match(api.decode(row(0,'capacity'),s),/Unknown units/);
s.status[29]=1;s.raw[29]=0;assert.equal(api.decode(row(0,'capacity'),s),'45.00 Ah');s.raw[29]=4096;assert.equal(api.decode(row(0,'capacity'),s),'450.00 Ah');
for(const [index,value,type,expected] of [[8,2981,'temp','25.0 \u00b0C'],[10,2631,'temp','-10.0 \u00b0C'],[20,3650,'cellV','3.650 V'],[16,2920,'packV','29.20 V'],[31,8,'integer','8'],[28,0x800a,'shunt','0.10 mOhm']]){s.status[index]=1;s.raw[index]=value;assert.equal(api.decode(row(index,type),s),expected)}
s.raw[29]=0;s.status[25]=1;s.raw[25]=65536-12000;assert.equal(api.decode(row(25,'dischargeCurrent'),s),'120.00 A');
s.status[56]=s.status[57]=s.status[58]=1;s.raw[56]=0x0341;s.raw[57]=0x4243;s.raw[58]=0;assert.equal(api.decode(row(56,'text',3),s),'ABC');s.raw[56]=0x2041;assert.match(api.decode(row(56,'text',3),s),/Invalid/);
s.status[29]=1;s.raw[29]=4;assert.match(api.decode(row(29,'flags'),s),/\[on\] Balancing/);
const covered=new Set();for(const group of api.groups) for(const [index,,type,count=1] of group.rows) for(let i=0;i<count;i++){assert.ok(index+i<123);assert.ok(!covered.has(index+i),'duplicate '+(index+i));covered.add(index+i)}assert.equal(covered.size,123);
const backend=fs.readFileSync(path.join(root,'src/bms_parameters.cpp'),'utf8');assert.ok(!/enter_factory|exit_factory|set_0x|BMS_WRITE/.test(backend));
const driver=fs.readFileSync(path.join(root,'lib/Overkill-Solar-BMS_2-Arduino-Library/bms2.cpp'),'utf8');const read=driver.slice(driver.indexOf('bool OverkillSolarBms2::read_parameter_block'),driver.indexOf('bool OverkillSolarBms2::param_success'));
assert.ok(read.includes('write(BMS_READ, 0xFA'));assert.ok(!/BMS_WRITE|factory_mode/.test(read));
console.log('PASS: all 123 parameter descriptors, unit flags, signed current, temperatures, text bounds, unsupported data, read-only path');
