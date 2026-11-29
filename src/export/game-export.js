import { zip, strToU8 } from "fflate";
import { validateProject } from "../projects/schema.js";
import { OBJECT_KEYS } from "../assets/object-settings.js";
import { inspectGlb } from "../assets/glb.js";
import { forestCatalog } from "../assets/forest-pack.js";

export const EXPORT_LIMIT = 150 * 1024 * 1024;
export const exportFilename = (name) =>
  (name
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60) || "motion-game") + ".zip";
const hash = async (bytes) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("");
const packageJson = {
  name: "standalone-motion-game",
  version: "1.0.0",
  private: true,
  type: "module",
  scripts: {
    dev: "vite --host 0.0.0.0",
    build: "vite build",
    preview: "vite preview --host 0.0.0.0",
  },
  dependencies: {
    "@mediapipe/pose": "0.5.1675469404",
    lucide: "0.468.0",
    three: "0.180.0",
    vite: "6.4.6",
  },
};
export async function buildGameExport(
  snapshot,
  sources,
  { attributions = {} } = {},
) {
  const project = validateProject(snapshot);
  if (project.templateId !== "runner")
    throw Error("Only the runner template can be exported.");
  const files = {},
    assets = {},
    credits = new Set();
  for (const [name, text] of Object.entries(sources)) {
    if (name.startsWith("/") || name.split("/").includes(".."))
      throw Error("Unsafe export source path.");
    files[name] = strToU8(text);
  }
  let total = 0;
  const stored = new Map();
  for (const slot of ["logo", "background", "character", ...OBJECT_KEYS]) {
    const file = snapshot.files?.[slot];
    if (!file) continue;
    if (
      !file.size ||
      file.size >
        (slot === "logo" ? 2 : slot === "background" ? 8 : 20) * 1024 * 1024
    )
      throw Error(`Invalid or oversized ${slot} asset.`);
    total += file.size;
    if (total > EXPORT_LIMIT)
      throw Error(
        "Assigned assets exceed the 150 MB export limit. Use smaller assets.",
      );
    const bytes = new Uint8Array(await file.arrayBuffer());
    const model = slot !== "logo" && slot !== "background";
    if (model) inspectGlb(bytes.buffer);
    else if (!["image/png", "image/jpeg", "image/webp"].includes(file.type))
      throw Error(`Unsupported ${slot} image.`);
    const sha256 = await hash(bytes);
    const ext = model
      ? "glb"
      : { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" }[
          file.type
        ];
    const path = stored.get(sha256) || `game-assets/${sha256}.${ext}`;
    stored.set(sha256, path);
    files["public/" + path] = bytes;
    const curated = forestCatalog.assets.find((a) => a.sha256 === sha256);
    const attribution =
      attributions[slot] ||
      (curated
        ? `${forestCatalog.attribution} ${forestCatalog.licenseUrl} Source: ${forestCatalog.source}`
        : "");
    if (attribution) credits.add(attribution);
    assets[slot] = {
      path,
      name: file.name,
      type: model ? "model/gltf-binary" : file.type,
      bytes: bytes.length,
      sha256,
      ...(attribution ? { attribution } : {}),
    };
  }
  const manifest = {
    formatVersion: 1,
    templateId: "runner",
    name: project.name,
    branding: project.branding,
    settings: project.settings,
    assets,
  };
  files["game.json"] = strToU8(JSON.stringify(manifest, null, 2));
  files["package.json"] = strToU8(JSON.stringify(packageJson, null, 2));
  files["vite.config.js"] = strToU8(
    `import { defineConfig } from 'vite';\nexport default defineConfig({base:'./',server:{host:'0.0.0.0',allowedHosts:['.e2b.app']}});\n`,
  );
  files[".gitignore"] = strToU8("node_modules/\ndist/\n.env\n.env.*\n");
  files["CREDITS.txt"] = strToU8(
    "Generated with WonderLab Motion Studio.\n\n" +
      [...credits].join("\n\n") +
      "\n\nOther assigned assets: supplied by the operator; verify redistribution rights.\nDependencies: Three.js (MIT), Lucide (ISC), Vite (MIT), MediaPipe Pose (Apache-2.0; see upstream package/repository notices and model terms). See licenses/ and installed npm package notices. This export is not a license audit.\n",
  );
  files["README.md"] = strToU8(
    `# Standalone motion game\n\n## Run\nUse Node.js 22+. Run \`npm install\`, then \`npm run dev\`. For production: \`npm run build\`, then serve **dist/** over HTTPS (\`npm run preview\` for local testing). Do not double-click index.html: file:// is unsupported. Camera requires HTTPS or localhost, permission and full-body framing. First npm install requires internet; pose runtime/model files are bundled locally by Vite. Never enable a camera automatically.\n\n## Play and safety\nChoose Enable webcam or Use keyboard instead. Calibrate with head, hands, knees and feet visible; retain countdown/tracking-loss pause. A/D: lanes, Space: jump, S: duck, W: run in run-in-place mode. Escape pauses. Check safe movement space, framing, jump choice and collisions before an event. No recordings or browser projects are exported.\n\n## Edit\n- game.json: exported settings, branding, animation mappings and only assigned assets. Missing slots use generated geometry.\n- src/runner-game.js: gameplay rules/scoring.\n- src/motion/: tracking, detection and hands-free safety.\n- src/runner.js, src/assets/*-view.js, src/style.css: visuals; keep collision rules independent.\n- src/main.js: shared player controller; src/projects/host.js: standalone asset hydration. No IndexedDB/library/editor modules are included. Non-player diagnostic bindings remain hidden in the shared controller shell.\n- public/game-assets/: content-addressed assigned files. Update game.json SHA-256 and size if replacing files (or re-export). This is a snapshot, not a two-way sync with WonderLab.\n\n## GitHub\nCreate an empty repo, copy/extract this project's files, then commit/push (exclude node_modules and dist). Build via npm install and npm run build; publish dist using GitHub Actions/Pages or another static HTTPS host. Relative asset paths support project subdirectories. No GitHub credentials or automatic upload are included.\n\n## Rights\nRetain CREDITS.txt and licenses/ in source and client delivery. Review rights to all supplied assets. Export includes current unsaved edits, not a backup of the studio library. Camera data/calibration/session scores are not exported. Test on your event device before deployment.\n`,
  );
  // Keep notices in deployed output too, not just in the source ZIP.
  files["public/CREDITS.txt"] = files["CREDITS.txt"];
  for (const [path, bytes] of Object.entries(files))
    if (path.startsWith("licenses/")) files["public/" + path] = bytes;
  return { files, manifest };
}
export async function zipGameExport(snapshot, sources, options) {
  const { files, manifest } = await buildGameExport(snapshot, sources, options);
  const data = await new Promise((resolve, reject) =>
    zip(files, { level: 0 }, (error, data) =>
      error ? reject(error) : resolve(data),
    ),
  );
  return { data, manifest, filename: exportFilename(manifest.name) };
}
