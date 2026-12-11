/**
 * Capturas de R6, una por imagen de referencia (`docs/archivo/mockups/r6-*.jpg`),
 * mismo estado y tamaño que la referencia. Requiere `npm run build`.
 *
 *   node tools/bench/r6-capturas.mjs research/R6
 *
 * `r6-desk-01` (el «antes» del título) no se reproduce: es el estado viejo, que
 * ya no existe en el código.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { launchChrome, sleep } from "./cdp.mjs";
import { openPage } from "./page.mjs";
import { startServer } from "./server.mjs";

const out = process.argv[2] ?? "research/R6";
mkdirSync(out, { recursive: true });
const env = readFileSync(".env.local", "utf8");
const pid = /^NEXT_PUBLIC_SANITY_PROJECT_ID=(.*)$/m.exec(env)[1].trim().replace(/^["']|["']$/g, "");
const q = encodeURIComponent('*[_type=="project"]{"slug": slug.current, title, titleEs}');
const { result: projects } = await (await fetch(`https://${pid}.api.sanity.io/v2024-01-01/data/query/production?query=${q}`)).json();
const romar = projects.find((p) => /sustentab/i.test(`${p.title} ${p.titleEs ?? ""}`)) ?? projects[0];
const akasha = projects.find((p) => /akasha/i.test(p.slug)) ?? projects[0];

const server = await startServer();
const client = await launchChrome();
try {
  const shot = async (name, route, w, h, locale, prepare) => {
    const page = await openPage(client, { width: w, height: h, locale });
    await page.goto(`${server.origin}${route}`, { settleMs: 500 });
    if (prepare) await prepare(page);
    await sleep(600);
    writeFileSync(`${out}/${name}.png`, Buffer.from(await page.screenshot(), "base64"));
    await page.close();
    console.log("escrito", name);
  };
  const toSel = (sel, gap = 24) => async (page) =>
    page.evaluate(`window.scrollTo(0, document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect().top + scrollY - ${gap})`);
  await shot("r6-desk-02-meta-despues", `/work/${romar.slug}`, 1920, 1080, "es");
  await shot("r6-desk-03-precio", "/services", 1920, 1080, "es", async (page) => {
    await page.evaluate(`(() => { const el = Array.from(document.querySelectorAll("*")).find((e) => e.children.length === 0 && e.textContent.trim() === "U$D 85"); window.scrollTo(0, el.getBoundingClientRect().top + scrollY - 600); })()`);
  });
  await shot("r6-desk-04-team", "/team", 1920, 1080, "en");
  await shot("r6-mob-01-card", "/work", 390, 844, "en", toSel("[data-card-mobile]", 520));
  await shot("r6-mob-01-fotos", `/work/${akasha.slug}`, 390, 844, "en", async (page) => {
    await page.evaluate(`window.scrollTo(0, document.querySelector("[data-media-row]").getBoundingClientRect().top + scrollY - 140)`);
  });
  await shot("r6-mob-02-back-to-top", `/work/${akasha.slug}`, 390, 844, "en", async (page) => {
    await page.evaluate(`window.scrollTo(0, document.querySelector("[data-back-to-top]").getBoundingClientRect().bottom + scrollY - 500)`);
  });
} finally {
  await client.close();
  server.stop();
}
