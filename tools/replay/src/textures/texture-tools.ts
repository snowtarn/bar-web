// The pinned texture encoders (astcenc and etcpak) that scripts/install-texture-tools.sh
// installs under TEXTURE_TOOLS_DIR (default $BAR_WEB_ROOT/cache/texture-tools), one folder per
// pair of versions; installed on first use when they are not there.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { barWebRoot, REPO } from "../common/workspace.ts";

/** The encoders' versions: those scripts/install-texture-tools.sh pins. */
export const ENCODERS = { astcenc: "5.7.1", etcpak: "2.1" };

/** The folder whose bin/ holds astcenc and etcpak. */
export function textureToolsDir(env = process.env): string {
  const base = env.TEXTURE_TOOLS_DIR ?? join(barWebRoot(env), "cache", "texture-tools");
  return join(base, `astcenc-${ENCODERS.astcenc}-etcpak-${ENCODERS.etcpak}`);
}

/** The encoders' folder, installing them first when they are not there. */
export function installedTextureTools(): string {
  const dir = textureToolsDir();
  if (!existsSync(join(dir, "bin", "astcenc")) || !existsSync(join(dir, "bin", "etcpak")))
    execFileSync(join(REPO, "scripts", "install-texture-tools.sh"), { stdio: ["ignore", 2, 2] });
  return dir;
}
