const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..','data');
const expected=['/','/bms_readings','/bms_parameters','/events','/diagnostics','/powerstream','/log','/debug','/wifi_setup.html','/mqtt_setup.html','/ota_update'];
for(const [file,active] of [['index.html','/'],['bms_readings.html','/bms_readings'],['bms_parameters.html','/bms_parameters'],['canlog_streaming.html','/log'],['debug_streaming.html','/debug'],['ota_update.html','/ota_update'],['events.html','/events'],['diagnostics.html','/diagnostics'],['powerstream.html','/powerstream'],['wifi_setup.html','/wifi_setup.html'],['mqtt_setup.html','/mqtt_setup.html']]){
 const html=fs.readFileSync(path.join(root,file),'utf8');
 assert.equal((html.match(/<header\b/g)||[]).length,1,file);assert.equal((html.match(/<\/header>/g)||[]).length,1,file);
 const nav=html.match(/<nav class="bridge-nav"[^>]*>([\s\S]*?)<\/nav>/)[1];
 const links=[...nav.matchAll(/<a class="nav-link" href="([^"]+)"([^>]*)>/g)];assert.deepEqual(links.map(x=>x[1]),expected,file);
 assert.equal(links.filter(x=>x[2].includes('aria-current="page"')).length,1);
 assert.equal(links.find(x=>x[2].includes('aria-current="page"'))[1],active);
 assert.equal((html.match(/href="\/reboot"/g)||[]).length,1);assert.ok(!nav.includes('/reboot'));
 assert.ok(html.includes('/bridge_navigation.css?v=3'));
 assert.equal((html.match(/data-bridge-name/g)||[]).length,1,file);
 assert.ok(html.includes('id="expertMode"'));assert.ok(html.includes('/bridge_navigation.js?v=3'));
 const expert=new Set(['/events','/diagnostics','/powerstream','/log','/debug']);
 for(const link of links){assert.equal(link[2].includes('data-expert'),expert.has(link[1]));assert.equal(/\bhidden\b/.test(link[2]),expert.has(link[1]));}
 for(const script of html.matchAll(/<script>([\s\S]*?)<\/script>/g))new vm.Script(script[1]);
 if(file==='index.html'){const controls=html.slice(html.indexOf('<h3>Controls'),html.indexOf('id="snapshotCard"'));assert.ok(!controls.includes('href='));for(const id of ['wDot','mDot','cDot','fwTxt','psSerial','ipTxt'])assert.ok(html.includes('id="'+id+'"'))}
 if(file.includes('streaming'))assert.ok(html.includes('id="pauseBtn"'));
}
console.log('PASS: identical links across eleven pages, current-page state, separate reboot action, preserved status/log controls, valid scripts');
