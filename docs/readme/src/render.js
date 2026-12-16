// Renders the two README images from their HTML sources, with headless Chromium.
//
//   node docs/readme/src/render.js            (needs Playwright: npm i -D playwright, or set PLAYWRIGHT=/path/to/playwright)
//
// hero.html -> ../hero.png, how-it-works.html -> ../how-it-works.png. No network, no server.
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require(process.env.PLAYWRIGHT || "playwright");

const PAGES = [
  { source: "hero.html", image: "hero.png", width: 1600, height: 600 },
  { source: "how-it-works.html", image: "how-it-works.png", width: 1600, height: 778 },
];

(async () => {
  const browser = await chromium.launch({ headless: true });
  for (const { source, image, width, height } of PAGES) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1.5 });
    await page.goto(pathToFileURL(path.join(__dirname, source)).href, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: path.join(__dirname, "..", image) });
    await page.close();
    console.log(`${source} -> ${image}`);
  }
  await browser.close();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
