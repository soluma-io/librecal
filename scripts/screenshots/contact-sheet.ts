/**
 * Contact sheets: every screen of a screenshot folder side by side, one sheet per role, so shell,
 * width and header can be compared across pages at a glance before a release.
 *
 *   COMPARE_DIR=shots COMPARE_SET=all COMPARE_WIDTHS=390,1440 COMPARE_SCHEMES=light \
 *     npx playwright test tests/e2e/screens.spec.ts --project=chromium
 *   npx tsx scripts/screenshots/contact-sheet.ts shots sheets [title]
 *
 * Reads `<role>-<screen>-<width>-<scheme>.png` and writes, per role, `<role>.html` (the images
 * linked) and `<role>.png` (the page rendered): one row per screen, 1440 on the left and 390 on the
 * right, the screen's name above them.
 */
import { copyFileSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const [inDir, outDir, title = "Meetpad"] = process.argv.slice(2);
if (!inDir || !outDir) {
  console.error("usage: contact-sheet.ts <screenshot-dir> <out-dir> [title]");
  process.exit(2);
}

const SHOT = /^([a-z0-9-]+)-(\d+)-(light|dark)\.png$/;
type Shot = { file: string; width: number };
const screens = new Map<string, Shot[]>();
for (const file of readdirSync(inDir).sort()) {
  const m = SHOT.exec(file);
  if (!m || m[3] !== "light") continue;
  const [, name, width] = m as unknown as [string, string, string];
  const list = screens.get(name) ?? [];
  list.push({ file, width: Number(width) });
  screens.set(name, list);
}

const roles = [...new Set([...screens.keys()].map((name) => name.split("-")[0]!))];
const escape = (text: string) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

async function main() {
  mkdirSync(path.join(outDir, "img"), { recursive: true });
  const browser = await chromium.launch();
  for (const role of roles) {
    const rows = [...screens.entries()]
      .filter(([name]) => name.split("-")[0] === role)
      .map(([name, shots]) => {
        const cell = (width: number) => {
          const shot = shots.find((s) => s.width === width);
          if (!shot) return `<div class="shot empty w${width}"></div>`;
          copyFileSync(path.join(inDir, shot.file), path.join(outDir, "img", shot.file));
          return `<img class="shot w${width}" src="img/${shot.file}" alt="${escape(`${name} at ${width}`)}">`;
        };
        return `<section><h2>${escape(name)}</h2><div class="pair">${cell(1440)}${cell(390)}</div></section>`;
      })
      .join("\n");
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escape(`${title}: ${role}`)}</title><style>
      body { margin: 24px; font: 13px system-ui, sans-serif; background: #f2f0eb; color: #1c1b17; }
      h1 { font-size: 20px; margin: 0 0 16px; }
      section { margin: 0 0 28px; }
      h2 { font-size: 14px; margin: 0 0 8px; }
      .pair { display: flex; gap: 24px; align-items: flex-start; }
      .shot { border: 1px solid #d8d3c8; background: #fff; display: block; }
      .w1440 { width: 960px; } .w390 { width: 260px; }
      .empty.w1440 { height: 600px; } .empty.w390 { height: 563px; }
    </style></head><body><h1>${escape(`${title}: ${role}`)}</h1>
  ${rows}
  </body></html>`;
    const file = path.join(outDir, `${role}.html`);
    writeFileSync(file, html);
    const page = await browser.newPage({ viewport: { width: 1300, height: 900 } });
    await page.goto(`file://${path.resolve(file)}`);
    await page.waitForFunction(() => [...document.images].every((img) => img.complete));
    await page.screenshot({ path: path.join(outDir, `${role}.png`), fullPage: true });
    await page.close();
    console.log(`${role}: ${file}`);
  }
  await browser.close();
}

void main();
