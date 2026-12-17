// The stream package's sources read the render interface from the scene package's build
// (renderer/ts/scene/dist), so the commands that read or write a recording need it built.

export const SCENE_UNBUILT =
  "the scene package is not built (renderer/ts/scene/dist): make replay, or npm ci and npm run build in renderer/ts/scene";

/** Whether `error` is the failed import of a module of the scene package's build. */
export function missingSceneBuild(error: unknown): boolean {
  const e = error as { code?: string; message?: string } | null;
  return e?.code === "ERR_MODULE_NOT_FOUND" && (e.message ?? "").includes("/scene/dist/");
}
