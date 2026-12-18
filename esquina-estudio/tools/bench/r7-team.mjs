/**
 * R7 — /team con video. `node tools/bench/r7-team.mjs heights|video`
 * heights: alto de documento de /team (390/1024/1920 × en/es) + scroll horizontal.
 * video: estado del <video> (paused/loop/muted/4:3), con y sin reduced-motion.
 */
import { launchChrome } from "./cdp.mjs";
import { openPage } from "./page.mjs";
import { startServer } from "./server.mjs";

const mode = process.argv[2];
const server = await startServer();
const client = await launchChrome();
const out = [];
try {
  const widths = mode === "heights" ? [320, 390, 1024, 1920] : [390, 1920];
  const reducedOpts = mode === "video" ? [false, true] : [false];
  for (const reduced of reducedOpts) {
    for (const locale of ["en", "es"]) {
      for (const width of widths) {
        const page = await openPage(client, { width, height: 900, locale });
        if (reduced) {
          await page.send("Emulation.setEmulatedMedia", {
            features: [{ name: "prefers-reduced-motion", value: "reduce" }],
          });
        }
        await page.goto(`${server.origin}/team`, { settleMs: 400 });
        await page.evaluate(
          `new Promise(r=>setTimeout(r,mode_wait))`.replace("mode_wait", "1500"),
        );
        const value = await page.evaluate(`(() => {
          const v = document.querySelector("video");
          const img = document.querySelector('img[src*="team"]');
          const el = v || img;
          const r = el ? el.getBoundingClientRect() : null;
          return {
            docH: document.documentElement.scrollHeight,
            hScroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            tag: el && el.tagName,
            box: r && [r.width, r.height, r.width / r.height],
            video: v && { paused: v.paused, loop: v.loop, muted: v.muted,
              t: v.currentTime, ready: v.readyState, aria: v.getAttribute("aria-label"),
              controls: v.controls, poster: v.getAttribute("poster") },
          };
        })()`);
        out.push({ reduced, locale, width, ...value });
        process.stderr.write(`${reduced} ${locale} ${width}\n`);
      }
    }
  }
  console.log(JSON.stringify(out));
} finally {
  await client.close?.();
  await server.stop();
}
