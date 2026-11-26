// Syncs static call audio and Spine 3.6 webgl runtime from ../eidolon-sc/frontend/public
// into mobile-app/public before building, so the APK bundles them offline without duplicating source.

import { cpSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const candidatePublics = [
  path.resolve(root, "..", "frontend", "public"),
  path.resolve(root, "..", "eidolon-sc", "frontend", "public"),
];
const sourcePublic =
  candidatePublics.find((dir) => existsSync(path.join(dir, "sounds"))) ?? candidatePublics[0];
const targetPublic = path.resolve(root, "public");

const pairs = [
  ["sounds", "sounds"],
  [path.join("vendor", "spine-3.6"), path.join("vendor", "spine-3.6")],
];

for (const [srcRel, dstRel] of pairs) {
  const src = path.join(sourcePublic, srcRel);
  const dst = path.join(targetPublic, dstRel);
  if (existsSync(src)) {
    mkdirSync(path.dirname(dst), { recursive: true });
    cpSync(src, dst, { recursive: true, force: true });
    console.log(`[sync-assets] synced ${srcRel}`);
  } else if (!existsSync(dst)) {
    console.warn(`[sync-assets] source not found and target missing: ${src}`);
  }
}
