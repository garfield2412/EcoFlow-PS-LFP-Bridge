#pragma once
#include <ESPAsyncWebServer.h>
void bmsParametersRoutes(AsyncWebServer &server);
// Runs in the BMS loop, never in the HTTP callback/another serial task.
void bmsParametersTick();
