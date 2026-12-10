const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const root=path.join(__dirname,'..'),script=fs.readFileSync(path.join(root,'data/monitoring.js'),'utf8');
const pure={};vm.createContext(pure);vm.runInContext(script,pure);const api=vm.runInContext('BridgeMonitoring',pure);
assert.equal(api.driver(0),'Stopped');assert.equal(api.driver(1),'Running');assert.equal(api.driver(2),'Bus off');assert.equal(api.driver(4294967295),'Unavailable');
assert.equal(api.heartbeat(0),'No heartbeat observed');assert.equal(api.heartbeat(3),'CAN reception disabled');assert.equal(api.age(null),'Not observed');assert.equal(api.age(0),'0.0 s');
assert.equal(api.enabled(false),'Disabled');assert.equal(api.hex(0,8),'0x00000000');
assert.match(api.event({kind:'charge_mos',before:2,after:0})[1],/Unknown -> Disabled/);
assert.match(api.event({kind:'balancing',before:1,after:4})[1],/Cells 1 -> Cells 3/);
assert.match(api.event({kind:'ps_heartbeat',before:0,after:1})[1],/No heartbeat observed -> Heartbeat recent/);
assert.equal(api.source('protection'),'bms');assert.equal(api.source('can_driver'),'can');assert.equal(api.source('wifi'),'wifi');
const diagnostic={rs485:{fresh:true,basic_age_ms:20,cells_age_ms:10,last_reply_age_ms:10,last_rtt_ms:8,last_command:4,last_status:0,requests:20,read_requests:20,write_requests:0,valid_frames:20,basic_replies:10,cell_replies:10,parameter_blocks:0,timeouts:0,checksum_errors:0,framing_errors:0,rejected_frames:0,noise_bytes:0},can:{driver_state:1,rx_enabled:true,tx_enabled:true,rx_frames:0,frames_processed:0,last_rx_age_ms:null,last_rx_id:0,tx_queued:0,tx_enqueue_failed:0,tx_failed_count:0,bus_error_count:0,rx_queue_dropped:0,rx_missed_count:0,rx_overrun_count:0},powerstream:{heartbeat_state:0,serial:'',heartbeat_age_ms:null,heartbeat_timeout_ms:800,message_age_ms:null,last_message_type:0,parsed_messages:0,configured_charge_mv:28800,configured_soc_upper:100,configured_soc_lower:5},battery:{voltage:26.3,current:0,power_w:0,age_ms:10}};
async function render(page,fixture,fail=false){
 const html=fs.readFileSync(path.join(root,'data',page+'.html'),'utf8'),ids=new Set([...html.matchAll(/id="([^"]+)"/g)].map(m=>m[1])),elements={};
 function el(){const classes=new Set();return {textContent:'',value:'all',children:[],handlers:{},hidden:false,classList:{toggle(name,on){on?classes.add(name):classes.delete(name)},contains(name){return classes.has(name)}},append(...nodes){this.children.push(...nodes)},replaceChildren(){this.children=[]},addEventListener(key,fn){this.handlers[key]=fn}}}
 const c={document:{body:{dataset:{page}},getElementById(id){return ids.has(id)?(elements[id]||=el()):null},createElement:el},window:{addEventListener(){}},AbortController,setTimeout(){return 1},clearTimeout(){},fetch:async()=>({ok:!fail,status:503,json:async()=>fixture})};
 vm.createContext(c);vm.runInContext(script,c);await new Promise(setImmediate);return elements;
}
(async()=>{
 let elements=await render('diagnostics',diagnostic);assert.equal(elements.rsState.textContent,'Fresh BMS data');assert.ok(elements.rsTraffic.children.some(n=>n.textContent===0));
 elements=await render('powerstream',diagnostic);assert.equal(elements.psState.textContent,'No heartbeat observed');assert.ok(elements.psPeer.children.some(n=>n.textContent==='Not observed'));
 assert.ok(!elements.psState.textContent.includes('Connected'));
 elements=await render('powerstream',diagnostic,true);assert.match(elements.fetchStatus.textContent,/Update failed/);assert.ok(elements.observations.classList.contains('stale'));
 elements=await render('events',{capacity:128,overwritten:5,events:[{kind:'monitor_started',before:0,after:0,uptime_ms:1,epoch_s:0},{kind:'bms_link',before:1,after:0,uptime_ms:10000,epoch_s:0}]});
 assert.equal(elements.eventRows.children.length,2);assert.equal(elements.eventRows.children[0].children[2].textContent,'BMS data stale');assert.match(elements.eventSummary.textContent,/5 older/);
 elements.eventFilter.value='wifi';elements.eventFilter.handlers.change();assert.equal(elements.eventRows.children.length,0);assert.equal(elements.emptyEvents.hidden,false);
 console.log('PASS: offline/disabled CAN is not connected, zero/missing values, RS485 counters, stale-fetch handling, event decoding/order/filtering');
})().catch(error=>{console.error(error);process.exitCode=1});
