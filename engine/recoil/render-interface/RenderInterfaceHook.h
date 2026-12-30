// See RenderInterfaceHook.cpp. The engine's seam declares this weakly itself.
#pragma once

void BarRenderInterfaceStart();
void BarRenderInterfaceStop();
void BarRenderInterfaceHeightMapChanged(int x1, int z1, int x2, int z2);
bool BarRenderInterfaceDrawsWorld();
