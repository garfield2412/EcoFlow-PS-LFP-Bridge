const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const script=fs.readFileSync(path.join(__dirname,'../data/bridge_navigation.js'),'utf8');
function start(store={},blocked=false){
 const control={checked:false,addEventListener(key,fn){this[key]=fn}},links=Array.from({length:5},()=>({hidden:true})),listeners={};
 const c={document:{getElementById(id){assert.equal(id,'expertMode');return control},querySelectorAll(selector){assert.equal(selector,'[data-expert]');return links}},window:{addEventListener(key,fn){listeners[key]=fn}},localStorage:{getItem(key){if(blocked)throw Error('blocked');return store[key]??null},setItem(key,value){if(blocked)throw Error('blocked');store[key]=value}}};
 vm.createContext(c);vm.runInContext(script,c);return {control,links,listeners};
}
const store={},first=start(store);assert.equal(first.control.checked,false);assert.ok(first.links.every(link=>link.hidden));
first.control.checked=true;first.control.change();assert.ok(first.links.every(link=>!link.hidden));assert.equal(store['ecoflow.expert_mode'],'1');
const reload=start(store);assert.equal(reload.control.checked,true);assert.ok(reload.links.every(link=>!link.hidden));
reload.listeners.storage({key:'ecoflow.expert_mode',newValue:'0'});assert.equal(reload.control.checked,false);assert.ok(reload.links.every(link=>link.hidden));
reload.listeners.storage({key:'other',newValue:'1'});assert.equal(reload.control.checked,false);
reload.listeners.storage({key:'ecoflow.expert_mode',newValue:'1'});assert.equal(reload.control.checked,true);
reload.listeners.storage({key:null,newValue:null});assert.equal(reload.control.checked,false);
const blocked=start({},true);blocked.control.checked=true;blocked.control.change();assert.ok(blocked.links.every(link=>!link.hidden));
console.log('PASS: default off, toggle, saved state on reload, tab synchronization, storage clearing/denial; no network access');
