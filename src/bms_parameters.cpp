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
// Unknown results stay locked until reboot. All serial work runs in the BMS loop.
enum CapacityState { Ready, Queued, Busy, Rejected, Verified, Unknown, Checking };
CapacityState capacityState = Ready;
uint16_t oldCapacity, proposedCapacity, expectedFlags;
portMUX_TYPE snapshotMux = portMUX_INITIALIZER_UNLOCKED;
}

void bmsParametersTick() {
  portENTER_CRITICAL(&snapshotMux);
  const bool runTest = capacityState == Queued;
  if (runTest) capacityState = Busy;
  portEXIT_CRITICAL(&snapshotMux);
  if (runTest) {
    uint16_t old = 0, flags = 0, actual = 0;
    CapacityState result = Rejected;
    if (bms.has_basic_reading() && bms.basic_age_ms() <= 10000 && fabsf(bms.get_current()) < 0.1f &&
        bms.read_parameter_block(0, 1, &old) && bms.read_parameter_block(29, 1, &flags) &&
        old == oldCapacity && flags == expectedFlags && old != proposedCapacity) {
      bool sessionClosed = false;
      bms.write_nominal_capacity(proposedCapacity, sessionClosed);
      const bool readBack = bms.read_parameter_block(0, 1, &actual);
      result = !sessionClosed ? Unknown : readBack && actual == proposedCapacity ? Verified : Checking;
    }
    portENTER_CRITICAL(&snapshotMux);
    capacityState = result;
    snapshot = Snapshot{};
    snapshot.started = snapshot.running = true;
    portEXIT_CRITICAL(&snapshotMux);
    return;
  }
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
  if (snapshot.completed == PARAM_COUNT) {
    snapshot.running = false;
    if (capacityState == Checking) {
      capacityState = snapshot.status[0] == 1 && snapshot.raw[0] == proposedCapacity &&
          snapshot.status[29] == 1 && snapshot.raw[29] == expectedFlags ? Verified : Unknown;
    }
  }
  portEXIT_CRITICAL(&snapshotMux);
}

void bmsParametersRoutes(AsyncWebServer &server) {
  server.on("/api/bms/parameters/capacity-test", HTTP_GET, [](AsyncWebServerRequest *request) {
    portENTER_CRITICAL(&snapshotMux);
    const auto state = capacityState;
    portEXIT_CRITICAL(&snapshotMux);
    const char* names[] = {"ready", "queued", "busy", "rejected", "verified", "unknown", "checking"};
    request->send(200, "text/plain", names[state]);
  });
  server.on("/api/bms/parameters/capacity-test", HTTP_POST, [](AsyncWebServerRequest *request) {
    // Requires a non-simple header, so a cross-origin HTML form cannot trigger it.
    if (!request->hasHeader("X-BMS-Capacity-Test") ||
        request->getHeader("X-BMS-Capacity-Test")->value() != "confirmed") {
      request->send(403);
      return;
    }
    auto parseWord = [&](const char* name, uint16_t& out) {
      if (!request->hasParam(name, true)) return false;
      const String value = request->getParam(name, true)->value();
      if (!value.length() || value.length() > 5) return false;
      unsigned number = 0;
      for (unsigned i = 0; i < value.length(); ++i) {
        if (value[i] < '0' || value[i] > '9') return false;
        number = number * 10 + value[i] - '0';
      }
      if (number > 65535) return false;
      out = number;
      return true;
    };
    uint16_t before, after, flags;
    if (!parseWord("before", before) || !parseWord("after", after) || !parseWord("flags", flags) ||
        !after || before == after) {
      request->send(400);
      return;
    }
    portENTER_CRITICAL(&snapshotMux);
    const bool allowed = (capacityState == Ready || capacityState == Verified || capacityState == Rejected) && !snapshot.running &&
        snapshot.status[0] == 1 && snapshot.status[29] == 1 &&
        snapshot.raw[0] == before && snapshot.raw[29] == flags;
    if (allowed) {
      oldCapacity = before;
      proposedCapacity = after;
      expectedFlags = flags;
      capacityState = Queued;
    }
    portEXIT_CRITICAL(&snapshotMux);
    request->send(allowed ? 202 : 409);
  });
  server.on("/api/bms/parameters/read", HTTP_POST, [](AsyncWebServerRequest *request) {
    if (!bms.has_basic_reading() || bms.basic_age_ms() > 10000) {
      request->send(409, "application/json", "{\"error\":\"No current BMS connection\"}");
      return;
    }
    portENTER_CRITICAL(&snapshotMux);
    const bool busy = snapshot.running
        || capacityState == Queued || capacityState == Busy
        ;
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
