#include "monitoring.h"
#include "bms.h"
#include "can.h"
#include "ecoflow.h"
#include "config.h"
#include <WiFi.h>
#include <time.h>

namespace {
constexpr unsigned EVENT_CAPACITY = 128;
enum Kind : uint8_t {START,WIFI,BMS_LINK,PROTECTION,CHARGE_MOS,DISCHARGE_MOS,BALANCING,CAN_DRIVER,PS_HEARTBEAT,RX_SETTING,TX_SETTING,RS485_ERRORS};
const char *const kindNames[] = {"monitor_started","wifi","bms_link","protection","charge_mos","discharge_mos","balancing","can_driver","ps_heartbeat","can_rx","can_tx","rs485_errors"};
struct Event { uint32_t sequence, uptime_ms, epoch_s, before, after; Kind kind; };
Event events[EVENT_CAPACITY];
unsigned eventHead = 0, eventCount = 0;
uint32_t sequence = 0;
portMUX_TYPE eventMux = portMUX_INITIALIZER_UNLOCKED;
void record(Kind kind, uint32_t before, uint32_t after) {
  const time_t epoch = time(nullptr);
  Event event = {0, millis(), epoch >= 1577836800 ? (uint32_t)epoch : 0, before, after, kind};
  portENTER_CRITICAL(&eventMux);
  event.sequence = ++sequence;
  events[eventHead] = event;
  eventHead = (eventHead + 1) % EVENT_CAPACITY;
  if (eventCount < EVENT_CAPACITY) ++eventCount;
  portEXIT_CRITICAL(&eventMux);
}
bool bmsFresh() {
  return bms.has_basic_reading() && bms.has_cell_reading() && bms.basic_age_ms() <= 10000 && bms.cells_age_ms() <= 10000;
}
unsigned psState(const PowerStreamObservation &ps) {
  if (!config.canRxEnabled) return 3;
  if (!ps.heartbeat_seen) return 0;
  return (uint32_t)(millis() - ps.heartbeat_ms) <= powerStreamHeartbeatTimeoutMs() ? 1 : 2;
}
String escaped(const char *text) {
  String result;
  while (*text) { if (*text == '"' || *text == '\\') result += '\\'; result += *text++; }
  return result;
}
void age(AsyncResponseStream *out, const char *name, bool seen, uint32_t ms) {
  out->printf("\"%s\":", name);
  if (seen) out->printf("%lu", (unsigned long)ms); else out->print("null");
}
}

void monitoringTick() {
  static bool started = false, previousWifi = false, previousBms = false, hadBms = false;
  static uint16_t previousProtection = 0;
  static bool previousCharge = false, previousDischarge = false;
  static uint32_t previousBalance = 0, lastTick = 0, lastErrorsAt = 0, previousErrors = 0, previousTimeouts = 0;
  static int previousCan = -1;
  static unsigned previousPs = 0;
  static bool previousRx = false, previousTx = false;
  const uint32_t now = millis();
  if (started && (uint32_t)(now - lastTick) < 1000) return;
  lastTick = now;
  const bool wifi = WiFi.isConnected(), fresh = bmsFresh();
  const auto ps = getPowerStreamObservation();
  const unsigned observedPs = psState(ps);
  twai_status_info_t canStatus = {};
  const int driver = twai_ok && twai_get_status_info(&canStatus) == ESP_OK ? (int)canStatus.state : -1;
  if (!started) {
    record(START, 0, 0);
    record(WIFI, 2, wifi);
    previousWifi = wifi;
    previousRx = config.canRxEnabled; previousTx = config.canTxEnabled;
    previousCan = driver; previousPs = observedPs;
    started = true;
  }
  if (wifi != previousWifi) { record(WIFI, previousWifi, wifi); previousWifi = wifi; }
  if (fresh != previousBms) { record(BMS_LINK, previousBms, fresh); previousBms = fresh; }
  if (bms.has_basic_reading() && bms.basic_age_ms() <= 10000) {
    const uint16_t protection = bms.protection_bits();
    const bool charge = bms.get_charge_mosfet_status(), discharge = bms.get_discharge_mosfet_status();
    uint32_t balance = 0;
    for (unsigned i = 0; i < min((unsigned)bms.get_num_cells(), (unsigned)BMS_MAX_CELLS); ++i)
      if (bms.get_balance_status(i)) balance |= (1UL << i);
    if (protection != previousProtection) record(PROTECTION, previousProtection, protection);
    if (!hadBms || charge != previousCharge) record(CHARGE_MOS, hadBms ? previousCharge : 2, charge);
    if (!hadBms || discharge != previousDischarge) record(DISCHARGE_MOS, hadBms ? previousDischarge : 2, discharge);
    if (balance != previousBalance) record(BALANCING, previousBalance, balance);
    previousProtection = protection; previousCharge = charge; previousDischarge = discharge;
    previousBalance = balance; hadBms = true;
  }
  if (driver != previousCan) { record(CAN_DRIVER, (uint32_t)previousCan, (uint32_t)driver); previousCan = driver; }
  if (observedPs != previousPs) { record(PS_HEARTBEAT, previousPs, observedPs); previousPs = observedPs; }
  if (config.canRxEnabled != previousRx) { record(RX_SETTING, previousRx, config.canRxEnabled); previousRx = config.canRxEnabled; }
  if (config.canTxEnabled != previousTx) { record(TX_SETTING, previousTx, config.canTxEnabled); previousTx = config.canTxEnabled; }
  const auto link = bms.link_diagnostics();
  const uint32_t errors = link.checksum_errors + link.framing_errors + link.rejected_frames;
  if ((errors != previousErrors || link.timeouts != previousTimeouts) && (uint32_t)(now - lastErrorsAt) >= 10000) {
    record(RS485_ERRORS, errors, link.timeouts);
    previousErrors = errors; previousTimeouts = link.timeouts; lastErrorsAt = now;
  }
}

void monitoringRoutes(AsyncWebServer &server) {
  server.on("/api/events", HTTP_GET, [](AsyncWebServerRequest *request){
    unsigned head, count; uint32_t latest;
    portENTER_CRITICAL(&eventMux);
    head = eventHead; count = eventCount; latest = sequence;
    portEXIT_CRITICAL(&eventMux);
    auto *out = request->beginResponseStream("application/json");
    out->addHeader("Cache-Control", "no-store");
    out->printf("{\"capacity\":%u,\"overwritten\":%lu,\"persistent\":false,\"events\":[", EVENT_CAPACITY, (unsigned long)(latest > EVENT_CAPACITY ? latest - EVENT_CAPACITY : 0));
    bool first = true;
    for (unsigned i = 0; i < count; ++i) {
      Event event;
      portENTER_CRITICAL(&eventMux);
      event = events[(head + EVENT_CAPACITY - count + i) % EVENT_CAPACITY];
      portEXIT_CRITICAL(&eventMux);
      if (event.sequence > latest || event.sequence <= latest - count) continue;
      if (!first) out->print(',');
      first = false;
      out->printf("{\"id\":%lu,\"uptime_ms\":%lu,\"epoch_s\":%lu,\"kind\":\"%s\",\"before\":%lu,\"after\":%lu}",
        (unsigned long)event.sequence, (unsigned long)event.uptime_ms, (unsigned long)event.epoch_s,
        kindNames[event.kind], (unsigned long)event.before, (unsigned long)event.after);
    }
    out->print("]}"); request->send(out);
  });
  server.on("/api/diagnostics", HTTP_GET, [](AsyncWebServerRequest *request){
    const auto link = bms.link_diagnostics();
    const auto can = getCanObservation();
    const auto ps = getPowerStreamObservation();
    const uint32_t now = millis();
    twai_status_info_t st = {};
    const bool driver = twai_ok && twai_get_status_info(&st) == ESP_OK;
    auto *out = request->beginResponseStream("application/json");
    out->addHeader("Cache-Control", "no-store");
    out->printf("{\"uptime_ms\":%lu,\"rs485\":{\"baud\":9600,\"fresh\":%s,", (unsigned long)now, bmsFresh() ? "true" : "false");
    age(out,"basic_age_ms",bms.has_basic_reading(),bms.basic_age_ms());out->print(',');
    age(out,"cells_age_ms",bms.has_cell_reading(),bms.cells_age_ms());out->print(',');
    age(out,"last_reply_age_ms",link.reply_seen,now-link.last_rx_ms);
    out->printf(",\"requests\":%lu,\"read_requests\":%lu,\"write_requests\":%lu,\"valid_frames\":%lu,\"checksum_errors\":%lu,\"framing_errors\":%lu,\"rejected_frames\":%lu,\"noise_bytes\":%lu,\"timeouts\":%lu,\"basic_replies\":%lu,\"cell_replies\":%lu,\"parameter_blocks\":%lu,\"last_rtt_ms\":%lu,\"last_command\":%u,\"last_status\":%u},",
      (unsigned long)link.requests,(unsigned long)link.read_requests,(unsigned long)link.write_requests,(unsigned long)link.valid_frames,
      (unsigned long)link.checksum_errors,(unsigned long)link.framing_errors,(unsigned long)link.rejected_frames,(unsigned long)link.noise_bytes,
      (unsigned long)link.timeouts,(unsigned long)link.basic_replies,(unsigned long)link.cell_replies,(unsigned long)link.parameter_blocks,
      (unsigned long)link.last_rtt_ms,link.last_rx_command,link.last_status);
    out->printf("\"can\":{\"driver_ready\":%s,\"driver_state\":%d,\"rx_enabled\":%s,\"tx_enabled\":%s,\"rx_frames\":%lu,\"rx_queue_dropped\":%lu,\"frames_processed\":%lu,\"tx_queued\":%lu,\"tx_enqueue_failed\":%lu,",
      driver?"true":"false",driver?(int)st.state:-1,config.canRxEnabled?"true":"false",config.canTxEnabled?"true":"false",
      (unsigned long)can_rx_count,(unsigned long)can_rx_dropped,(unsigned long)can_decoded,(unsigned long)can.tx_queued,(unsigned long)can.tx_enqueue_failed);
    age(out,"last_rx_age_ms",can.rx_seen,now-can.last_rx_ms);
    out->printf(",\"last_rx_id\":%lu,\"bus_error_count\":%lu,\"tx_failed_count\":%lu,\"rx_missed_count\":%lu,\"rx_overrun_count\":%lu},",
      (unsigned long)can.last_rx_id,(unsigned long)st.bus_error_count,(unsigned long)st.tx_failed_count,(unsigned long)st.rx_missed_count,(unsigned long)st.rx_overrun_count);
    out->printf("\"powerstream\":{\"heartbeat_state\":%u,\"heartbeat_timeout_ms\":%lu,\"heartbeat_seen\":%s,", psState(ps),(unsigned long)powerStreamHeartbeatTimeoutMs(),ps.heartbeat_seen?"true":"false");
    age(out,"heartbeat_age_ms",ps.heartbeat_seen,now-ps.heartbeat_ms);out->print(',');
    age(out,"message_age_ms",ps.message_seen,now-ps.message_ms);
    out->printf(",\"parsed_messages\":%lu,\"last_message_type\":%u,\"serial\":\"%s\",\"message_crc_verified\":false,\"reported_operating_mode\":null,\"configured_charge_mv\":%u,\"configured_soc_upper\":%u,\"configured_soc_lower\":%u},",
      (unsigned long)ps.parsed_messages,ps.last_type,escaped(ps.serial).c_str(),config.chgvolt,config.bmsChgUp,config.bmsChgDn);
    out->print("\"battery\":{");
    if (bms.has_basic_reading()) out->printf("\"voltage\":%.3f,\"current\":%.3f,\"power_w\":%.2f,",bms.get_voltage(),bms.get_current(),bms.get_voltage()*bms.get_current());
    else out->print("\"voltage\":null,\"current\":null,\"power_w\":null,");
    age(out,"age_ms",bms.has_basic_reading(),bms.basic_age_ms());out->print("}}");
    request->send(out);
  });
}
