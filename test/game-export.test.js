import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { unzipSync, strFromU8 } from "fflate";
import { newProject } from "../src/projects/schema.js";
import {
  buildGameExport,
  zipGameExport,
  exportFilename,
} from "../src/export/game-export.js";
import { characterGlb, packGlb } from "../fixtures/character-glb.js";
const snapshot = () => ({ ...newProject("Client / Jungle"), files: {} });
const sources = {
  "src/main.js": "// player",
  "index.html": '<div id="app"></div>',
};
test("standalone export snapshots settings without browser IDs, references or unassigned assets", async () => {
  const good = snapshot();
  good.branding.title = "<Client>";
  good.settings.environment.mode = "endless";
  const { data, filename } = await zipGameExport(good, sources);
  const files = unzipSync(data),
    manifest = JSON.parse(strFromU8(files["game.json"]));
  assert.equal(filename, "Client-Jungle.zip");
  assert.equal(manifest.branding.title, "<Client>");
  assert.equal(manifest.settings.environment.mode, "endless");
  assert.deepEqual(manifest.assets, {});
  for (const key of ["assetRefs", "id", "updatedAt", "files"])
    assert.equal(manifest[key], undefined);
  assert.ok(files["package.json"]);
  assert.ok(files["public/CREDITS.txt"]);
  assert.ok(!Object.keys(files).some((p) => p.includes("storage.js")));
  assert.equal(exportFilename("../../"), "motion-game.zip");
});
test("only assigned content is included, deduplicated by hash, with forest credits", async () => {
  const p = snapshot();
  const bytes = fs.readFileSync("public/packs/forest-v1/tree-trunk-010-28.glb");
  const file = new File([bytes], "../../bad-name.glb", {
    type: "model/gltf-binary",
  });
  p.files.tree = file;
  p.files.rock = file;
  const { files, manifest } = await buildGameExport(p, sources);
  assert.equal(
    Object.keys(files).filter((k) => k.startsWith("public/game-assets/"))
      .length,
    1,
  );
  assert.equal(manifest.assets.tree.path, manifest.assets.rock.path);
  assert.equal(manifest.assets.tree.bytes, bytes.length);
  assert.ok(strFromU8(files["CREDITS.txt"]).includes("Ragat Vdoo Kaf"));
  assert.ok(!manifest.assets.tree.path.includes("bad-name"));
  assert.equal(p.files.tree, file);
});
test("invalid settings, external GLBs, unsafe source paths and oversized files fail without a ZIP", async () => {
  const p = snapshot();
  p.settings.environment.length = -1;
  await assert.rejects(() => buildGameExport(p, sources));
  await assert.rejects(() =>
    buildGameExport(snapshot(), { "../escape": "bad" }),
  );
  const q = snapshot();
  q.files.tree = new File(["bad"], "bad.glb");
  await assert.rejects(() => buildGameExport(q, sources));
  q.files.tree = { size: 21 * 1024 * 1024 };
  await assert.rejects(() => buildGameExport(q, sources), /oversized/);
  q.files.tree = new File(
    [
      packGlb({
        asset: { version: "2.0" },
        buffers: [{ uri: "https://example.com/remote.bin", byteLength: 16 }],
      }),
    ],
    "external.glb",
  );
  await assert.rejects(() => buildGameExport(q, sources), /self-contained/);
  q.files.tree = new File([characterGlb({ animated: false })], "prop.glb");
  const { manifest } = await buildGameExport(q, sources, {
    attributions: { tree: "Client owns this prop" },
  });
  assert.equal(manifest.assets.tree.attribution, "Client owns this prop");
});
