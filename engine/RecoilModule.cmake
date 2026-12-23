# bar-web's engine module: the render interface's exporter, and the recorder,
# compiled into the headless engine. The patched engine includes this file
# when configured with -DRECOIL_EXTRA_MODULES=<this directory> (the hook in
# its rts/build/cmake/RecoilExtraModules.cmake), once every engine target is
# defined. The engine reaches the code through weak calls: the registration
# seam in CGame::LoadFinalize starts the exporter, and the exporter's start
# the recorder; without this module both calls are skipped.
#
# - spring/ and recoil/spring/: always. The engine reads of the render interface, named after the
#   Lua API (Spring.GetUnitPosition -> Spring::GetUnitPosition): engine-free declarations in spring/,
#   the reads themselves in recoil/spring/.
# - render-interface/: always.
# - recorder/: native builds and wasm builds for Node (RECOIL_WASM_ENV=node);
#   a page's build (web) does not record.
# Each has its engine-free part there and the part that reads the engine in recoil/<the same
# name>/: only files under recoil/ include engine headers (scripts/engine-surface.sh check).
set(BAR_SPRING_DIR "${CMAKE_CURRENT_LIST_DIR}/spring")
set(BAR_RENDER_INTERFACE_DIR "${CMAKE_CURRENT_LIST_DIR}/render-interface")
set(BAR_RECORDER_DIR "${CMAKE_CURRENT_LIST_DIR}/recorder")
set(BAR_RECOIL_DIR "${CMAKE_CURRENT_LIST_DIR}/recoil")

function(bar_add_module_sources dir)
	file(GLOB sources CONFIGURE_DEPENDS "${dir}/*.cpp")
	target_sources(engine-headless PRIVATE ${sources})
	target_include_directories(engine-headless PRIVATE "${dir}")
endfunction()

bar_add_module_sources("${BAR_SPRING_DIR}")
bar_add_module_sources("${BAR_RECOIL_DIR}/spring")
bar_add_module_sources("${BAR_RENDER_INTERFACE_DIR}")
bar_add_module_sources("${BAR_RECOIL_DIR}/render-interface")
if(NOT EMSCRIPTEN OR RECOIL_WASM_ENV STREQUAL "node")
	bar_add_module_sources("${BAR_RECORDER_DIR}")
	bar_add_module_sources("${BAR_RECOIL_DIR}/recorder")
endif()

# The wasm engine's sleep after each simulation frame can be switched off while it catches up
# (recoil/wasm/SleepSkip.cpp wraps the libc call), by the page or, in a build for Node, by the
# recorder (BarRecordCatchUp).
if(EMSCRIPTEN AND RECOIL_WASM_ENV STREQUAL "node")
	target_sources(engine-headless PRIVATE "${BAR_RECOIL_DIR}/wasm/SleepSkip.cpp")
	target_link_options(engine-headless PRIVATE -Wl,--wrap=nanosleep)
endif()

# A page's build also reads its clocks without BigInts (recoil/wasm/ClockNow.cpp: Safari grows
# without bound on them).
if(EMSCRIPTEN AND RECOIL_WASM_ENV STREQUAL "web")
	bar_add_module_sources("${BAR_RECOIL_DIR}/wasm")
	target_link_options(engine-headless PRIVATE -Wl,--wrap=nanosleep)
	target_link_options(engine-headless PRIVATE -Wl,--wrap=clock_gettime -Wl,--wrap=__clock_gettime)
endif()
