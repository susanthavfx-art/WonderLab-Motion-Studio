import { test, expect } from "@playwright/test";
import { unzipSync } from "fflate";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { execFileSync } from "node:child_process";
import { characterGlb } from "../fixtures/character-glb.js";

test("download source ZIP builds and plays independently under a subdirectory without studio storage", async ({
  page,
  context,
}) => {
  test.setTimeout(180000);
  await page.goto("/");
  await page.locator("#projectName").fill("Export Jungle");
  await page.locator("#brandTitle").fill("Client Jungle");
  await page.locator("#brandTitle").dispatchEvent("input");
  await page.locator("#environmentMode").selectOption("endless");
  await page.locator("#brandLogo").setInputFiles({
    name: "logo.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
      "base64",
    ),
  });
  await expect(page.locator("#logoPreview")).toBeVisible();
  await page.locator("#openAssets").click();
  await expect(page.locator("#assetsDialog")).not.toHaveAttribute("inert");
  await page.locator("#libraryFile").setInputFiles({
    name: "actor.glb",
    mimeType: "model/gltf-binary",
    buffer: Buffer.from(characterGlb({ texture: true })),
  });
  await expect(page.locator("#assetList .studio-row")).toHaveCount(1, {
    timeout: 20000,
  });
  for (const slot of ["character", "tree", "log"]) {
    await page
      .locator("#assetList")
      .getByRole("button", { name: `Use as ${slot}`, exact: true })
      .click();
    await expect(page.locator("#studioStatus")).toContainText(
      `as ${slot}. Save`,
      { timeout: 30000 },
    );
  }
  await page.locator('[data-close="assetsDialog"]').click();
  const downloadEvent = page.waitForEvent("download");
  await page.locator("#exportGame").click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toBe("Export-Jungle.zip");
  const files = unzipSync(fs.readFileSync(await download.path()));
  expect(
    Object.keys(files).some(
      (p) =>
        p.includes("storage.js") ||
        p.includes("forest-catalog") ||
        p.includes("object-editor"),
    ),
  ).toBe(false);
  expect(
    Object.keys(files).filter((p) => p.startsWith("public/game-assets/")),
  ).toHaveLength(2);
  fs.mkdirSync(".cache", { recursive: true });
  const root = fs.mkdtempSync(path.resolve(".cache/export-smoke-"));
  for (const [name, bytes] of Object.entries(files)) {
    const dest = path.join(root, name);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, bytes);
  }
  fs.symlinkSync(
    path.resolve("node_modules"),
    path.join(root, "node_modules"),
    "dir",
  );
  execFileSync(
    process.execPath,
    [path.resolve("node_modules/vite/bin/vite.js"), "build"],
    { cwd: root, timeout: 60000, stdio: "pipe" },
  );
  const mime = {
    ".js": "text/javascript",
    ".css": "text/css",
    ".html": "text/html",
    ".wasm": "application/wasm",
  };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    const name =
      url.pathname === "/game/"
        ? "index.html"
        : url.pathname.slice("/game/".length);
    const file = path.resolve(root, "dist", name);
    if (
      !url.pathname.startsWith("/game/") ||
      !file.startsWith(root + "/dist/") ||
      !fs.existsSync(file) ||
      !fs.statSync(file).isFile()
    ) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.setHeader(
      "Content-Type",
      mime[path.extname(file)] || "application/octet-stream",
    );
    res.end(fs.readFileSync(file));
  });
  await new Promise((resolve) => server.listen(0, "0.0.0.0", resolve));
  const standalone = await context.newPage(),
    errors = [];
  standalone.on("pageerror", (e) => errors.push(e.message));
  await standalone.addInitScript(() => {
    window.cameraRequests = 0;
    navigator.mediaDevices.getUserMedia = async () => {
      window.cameraRequests++;
      throw Error("Camera denied for test");
    };
    indexedDB.open = () => {
      throw Error("Standalone must not use IndexedDB");
    };
  });
  try {
    await standalone.goto(`http://127.0.0.1:${server.address().port}/game/`);
    await expect(standalone.locator("body")).toHaveAttribute(
      "data-game-ready",
      "true",
      { timeout: 30000 },
    );
    await expect(standalone).toHaveTitle("Client Jungle");
    await expect(standalone.locator("#openAssets")).toHaveCount(0);
    await expect(standalone.locator("#brandTitle")).not.toBeVisible();
    expect(await standalone.evaluate(() => window.cameraRequests)).toBe(0);
    await expect(standalone.locator(".game-logo")).toBeVisible();
    await standalone.locator("#monitorEnable").click();
    await expect
      .poll(() => standalone.evaluate(() => window.cameraRequests))
      .toBe(1);
    await expect(standalone.locator("#runnerState")).not.toHaveText("RUNNING");
    await standalone.locator("#monitorKeyboard").click();
    await standalone.locator("#playRunner").click();
    await expect(standalone.locator("#runnerState")).toHaveText("RUNNING", {
      timeout: 20000,
    });
    await expect
      .poll(() => standalone.locator("#gameScore").textContent())
      .not.toBe("0");
    await standalone.keyboard.press("Escape");
    await expect(standalone.locator("#runnerState")).toHaveText("PAUSED");
    await standalone.reload();
    await expect(standalone.locator("body")).toHaveAttribute(
      "data-game-ready",
      "true",
      { timeout: 30000 },
    );
    expect(await standalone.evaluate(() => window.cameraRequests)).toBe(0);
    await standalone.route("**/game/game-assets/**", (r) =>
      r.fulfill({ status: 404, body: "missing" }),
    );
    await standalone.reload();
    await expect(standalone.locator("body")).toHaveAttribute(
      "data-game-ready",
      "error",
      { timeout: 20000 },
    );
    await expect(standalone.locator("#playerLoadStatus")).toContainText(
      "Missing game asset",
    );
    expect(errors).toEqual([]);
  } finally {
    await standalone.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
