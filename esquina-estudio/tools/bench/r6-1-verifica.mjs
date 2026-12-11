/**
 * R6.1 — el cuerpo del proyecto en castellano sale solo en castellano.
 * Por proyecto del dataset, en es (390 y 1920) y en en (1920): los párrafos
 * renderizados, el alto del documento, y la cuenta contra lo que dicen los
 * datos (emparejados de forma independiente de `projectContent`).
 * Requiere `npm run build`.   node tools/bench/r6-1-verifica.mjs <salida.json>
 * Sale con código 1 si algún párrafo castellano no corresponde a los datos.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { launchChrome } from "./cdp.mjs";
import { openPage } from "./page.mjs";
import { startServer } from "./server.mjs";

const out = process.argv[2];
const env = readFileSync(".env.local", "utf8");
const pid = /^NEXT_PUBLIC_SANITY_PROJECT_ID=(.*)$/m.exec(env)[1].trim().replace(/^["']|["']$/g, "");
const q = encodeURIComponent('*[_type=="project" && defined(slug.current) && !(_id in path("drafts.**"))]{"slug": slug.current, content, contentEs}');
const { result } = await (await fetch(`https://${pid}.api.sanity.io/v2024-01-01/data/query/production?query=${q}`)).json();

const txt = (b) => (b.children ?? []).map((c) => c.text ?? "").join("");
const has = (b) => (b.children ?? []).some((c) => typeof c.text === "string" && c.text.trim().length > 0);
const norm = (s) => s.replace(/\s+/g, " ").trim();

const server = await startServer();
const client = await launchChrome();
const rows = [];
let bad = 0;
try {
  for (const p of result) {
    const enText = (p.content ?? []).filter((b) => b._type === "block" && has(b)).map((b) => norm(txt(b)));
    const esText = (p.contentEs ?? []).filter((b) => b._type === "block" && has(b)).map((b) => norm(txt(b)));
    const expectedEs = enText.map((t, i) => esText[i] ?? t);
    for (const [locale, width, height] of [["es", 390, 844], ["es", 1920, 1080], ["en", 1920, 1080]]) {
      const page = await openPage(client, { width, height, locale });
      await page.goto(`${server.origin}/work/${p.slug}`, { settleMs: 600 });
      const r = await page.evaluate(`(() => {
        const ps = Array.from(document.querySelectorAll("[data-content-text]")).map((e) => e.textContent);
        return { ps, blocks: ps.length, h: document.documentElement.scrollHeight };
      })()`);
      await page.close();
      const rendered = r.ps.map(norm).filter(Boolean);
      const want = locale === "es" ? expectedEs : enText;
      const ok = JSON.stringify(rendered) === JSON.stringify(want);
      const leak = locale === "es" ? enText.filter((t, i) => esText[i] && rendered.includes(t)) : [];
      if (!ok || leak.length) bad += 1;
      rows.push({ slug: p.slug, locale, width, blocks: r.blocks, height: r.h, ok, leaks: leak.length, paragraphs: r.ps.map((t) => t.slice(0, 60)) });
    }
  }
} finally {
  await client.close?.();
  server.stop();
}
if (out) writeFileSync(out, JSON.stringify(rows, null, 1));
console.table(rows.map((r) => ({ ...r, paragraphs: undefined })));
const ak = rows.filter((r) => r.slug === "akasha-blends");
for (const r of ak) console.log(r.locale, r.width, JSON.stringify(r.paragraphs));
console.log(bad ? `ROJO: ${bad} fila(s)` : "VERDE");
process.exit(bad ? 1 : 0);
