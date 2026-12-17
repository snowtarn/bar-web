// Worker side of bar-config.mjs: posts per tick what changed in BAR's settings files.
// The first running tick is the baseline, so BAR's own start-up settings are not changes.

import { changedConfig, parseConfig, WIDGET_DATA_PATH } from "./config-file.mjs";

export function configWatcher({ read, directory, running, post }) {
  let config = null;
  let widgetData = "";
  const readFiles = () => ({
    now: parseConfig(read(`${directory}/springsettings.cfg`)),
    data: read(`${directory}/${WIDGET_DATA_PATH}`),
  });
  return () => {
    if (!running()) return;
    const { now, data } = readFiles();
    if (config === null) {
      config = now;
      widgetData = data;
      return;
    }
    const change = changedConfig(config, now);
    const dataChanged = data !== "" && data !== widgetData;
    if (Object.keys(change).length === 0 && !dataChanged) return;
    config = now;
    widgetData = data;
    post({ config: change, ...(dataChanged ? { widgetData: data } : {}) });
  };
}
