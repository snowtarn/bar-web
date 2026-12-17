# The build steps, each one script or the replay tool (scripts/README.md, tools/replay).
# Scripts skip what is current themselves (check stamps, build slots, kept builds); make only
# names the steps. Variables pass the scripts' arguments: `make site SITE_ARGS="--data URL --out DIR"`.

.PHONY: help check replay renderer texture-tools emsdk wasm-deps wasm native recorder \
	engine-package site

help:
	@echo "make check           lints, generated files and unit tests (scripts/check.sh)"
	@echo "make replay          the replay tool's packages and the scene build it needs (node tools/replay/src/cli.ts help)"
	@echo "make renderer        the renderer's bundles the pages import"
	@echo "make texture-tools   the pinned phone texture encoders"
	@echo "make emsdk           the pinned Emscripten SDK"
	@echo "make wasm-deps       the engine's dependencies for wasm"
	@echo "make wasm            the wasm64 engine (WASM_ENV=web or node)"
	@echo "make native          the amd64 headless engine (NATIVE_ARGS: cmake flags)"
	@echo "make recorder        the wasm64 recording build for Node the replay tool records with"
	@echo "make engine-package  the engine's browser build as published (ENGINE_PACKAGE_ARGS=\"--out DIR\")"
	@echo "make site            the static site (SITE_ARGS=\"--data URL --out DIR ...\")"

check:
	scripts/check.sh

replay:
	bash -c 'source scripts/lib.sh && ensure_npm_packages tools/replay && ensure_npm_packages renderer/ts/scene'
	npm --prefix renderer/ts/scene run --silent build

renderer:
	bash -c 'source scripts/lib.sh && source scripts/page-site.sh && build_renderer_packages scene webgpu assets webgl2'

texture-tools:
	scripts/install-texture-tools.sh

emsdk:
	scripts/install-emsdk.sh

wasm-deps: emsdk
	scripts/build-wasm-deps.sh

wasm: wasm-deps
	scripts/build-wasm.sh $(WASM_ARGS)

native:
	scripts/build-native.sh $(NATIVE_ARGS)

recorder: wasm-deps
	scripts/build-recorder.sh

engine-package:
	scripts/package-engine.sh $(ENGINE_PACKAGE_ARGS)

site:
	scripts/build-site.sh $(SITE_ARGS)
