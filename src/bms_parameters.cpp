#include "bms_parameters.h"
#include "bms.h"
#include "config.h"

namespace {
constexpr unsigned PARAM_COUNT = 123;
struct Snapshot {
  uint16_t raw[PARAM_COUNT] = {};
  uint8_t status[PARAM_COUNT] = {}; // 0=pending/unread, 1=valid response, 2=no valid response
  unsigned completed = 0;
  uint32_t updatedAt = 0;
  bool started = false;
  bool running = false;
};
Snapshot snapshot;
portMUX_TYPE snapshotMux = portMUX_INITIALIZER_UNLOCKED;
}

void bmsParametersTick() {
  portENTER_CRITICAL(&snapshotMux);
  const bool running = snapshot.running;
  const unsigned first = snapshot.completed;
  portEXIT_CRITICAL(&snapshotMux);
  if (!running) return;

  const uint8_t count = min(8u, PARAM_COUNT - first);
  uint16_t values[8] = {};
  // Only 0xDD 0xA5 0xFA reads. No factory-mode, EEPROM or MOS control writes.
  const bool ok = bms.read_parameter_block(first, count, values);
  portENTER_CRITICAL(&snapshotMux);
  for (unsigned i = 0; i < count; ++i) {
    snapshot.raw[first + i] = values[i];
    snapshot.status[first + i] = ok ? 1 : 2;
  }
  snapshot.completed += count;
  snapshot.updatedAt = millis();
  if (snapshot.completed == PARAM_COUNT) snapshot.running = false;
  portEXIT_CRITICAL(&snapshotMux);
}

void bmsParametersRoutes(AsyncWebServer &server) {
  server.on("/api/bms/parameters/read", HTTP_POST, [](AsyncWebServerRequest *request) {
    if (!bms.has_basic_reading() || bms.basic_age_ms() > 10000) {
      request->send(409, "application/json", "{\"error\":\"No current BMS connection\"}");
      return;
    }
    portENTER_CRITICAL(&snapshotMux);
    const bool busy = snapshot.running;
    if (!busy) {
      snapshot = Snapshot{};
      snapshot.started = true;
      snapshot.running = true;
    }
    portEXIT_CRITICAL(&snapshotMux);
    request->send(busy ? 409 : 202, "application/json", busy ? "{\"error\":\"Parameter read already in progress\"}" : "{\"ok\":true}");
  });
  server.on("/api/bms/parameters", HTTP_GET, [](AsyncWebServerRequest *request) {
    Snapshot copy;
    portENTER_CRITICAL(&snapshotMux);
    copy = snapshot;
    portEXIT_CRITICAL(&snapshotMux);
    String json;
    json.reserve(2400);
    json = "{\"protocol\":\"JBD V12 / 0xFA\",\"fw_version\":\"" + String(FW_VERSION) + "\",\"started\":";
    json += copy.started ? "true" : "false";
    json += ",\"running\":";
    json += copy.running ? "true" : "false";
    json += ",\"completed\":" + String(copy.completed) + ",\"total\":" + String(PARAM_COUNT);
    json += ",\"age_ms\":";
    json += copy.completed ? String((uint32_t)(millis() - copy.updatedAt)) : String("null");
    json += ",\"raw\":[";
    for (unsigned i = 0; i < PARAM_COUNT; ++i) {
      if (i) json += ',';
      json += copy.status[i] == 1 ? String(copy.raw[i]) : String("null");
    }
    json += "],\"status\":[";
    for (unsigned i = 0; i < PARAM_COUNT; ++i) {
      if (i) json += ',';
      json += String(copy.status[i]);
    }
    json += "]}";
    request->send(200, "application/json", json);
  });
}
