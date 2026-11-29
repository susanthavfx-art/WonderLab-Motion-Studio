// Explicit source allowlist: no IndexedDB store, project UI, catalog or other projects.
import playerHost from "./player-host.txt?raw";
import playerStyle from "./player-style.txt?raw";
import poseLicense from "./mediapipe-license.txt?raw";
import html from "../../index.html?raw";
const modules = import.meta.glob(
  [
    "../main.js",
    "../style.css",
    "../branding.js",
    "../runner.js",
    "../runner-game.js",
    "../motion/*.js",
    "../templates/*.js",
    "../assets/glb.js",
    "../assets/character-view.js",
    "../assets/character-settings.js",
    "../assets/object-view.js",
    "../assets/object-settings.js",
    "../assets/endless.js",
  ],
  { eager: true, query: "?raw", import: "default" },
);
const licenses = import.meta.glob(
  "/node_modules/{three,lucide,vite}/{LICENSE,LICENSE.md}",
  { eager: true, query: "?raw", import: "default" },
);
export function exportSources() {
  const files = {};
  for (const [path, text] of Object.entries(modules))
    files["src/" + path.slice(3)] = text;
  files["src/style.css"] += "\n" + playerStyle;
  files["src/projects/host.js"] = playerHost;
  files["index.html"] = html.replace(
    "Motion Lab · WonderLab Studio",
    "Standalone motion game",
  );
  for (const [path, text] of Object.entries(licenses))
    files["licenses/" + path.split("/")[2] + ".txt"] = text;
  files["licenses/mediapipe.txt"] = poseLicense;
  return files;
}
