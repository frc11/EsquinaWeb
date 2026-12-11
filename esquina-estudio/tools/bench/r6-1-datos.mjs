/**
 * R6.1 — datos reales: por proyecto, bloques de texto de `content` y `contentEs`,
 * cuántos en blanco y si el emparejamiento por posición queda corrido.
 * Solo lectura sobre la API pública. `node tools/bench/r6-1-datos.mjs`
 */
import { readFileSync } from "node:fs";

const env = readFileSync(".env.local", "utf8");
const pid = /^NEXT_PUBLIC_SANITY_PROJECT_ID=(.*)$/m.exec(env)[1].trim().replace(/^["']|["']$/g, "");
const q = encodeURIComponent('*[_type=="project" && !(_id in path("drafts.**"))]{"slug": slug.current, content, contentEs}');
const { result } = await (await fetch(`https://${pid}.${process.env.HOST ?? "api"}.sanity.io/v2024-01-01/data/query/production?query=${q}`)).json();

const text = (b) => (b.children ?? []).map((c) => c.text ?? "").join("");
const blank = (b) => !(b.children ?? []).some((c) => typeof c.text === "string" && c.text.trim().length > 0);
const rows = result.map((p) => {
  const en = (p.content ?? []).filter((b) => b._type === "block");
  const es = (p.contentEs ?? []).filter((b) => b._type === "block");
  const enB = en.filter(blank).length;
  const esB = es.filter(blank).length;
  // corrido: la posición n de en y de es no coinciden en "tiene texto"
  const shifted = en.some((b, i) => es[i] && blank(b) !== blank(es[i]));
  return { slug: p.slug, enBloques: en.length, enBlanco: enB, esBloques: es.length, esBlanco: esB, corrido: shifted };
});
console.table(rows);
if (process.argv[2]) {
  const p = result.find((r) => r.slug === process.argv[2]);
  for (const k of ["content", "contentEs"]) {
    console.log(k);
    (p[k] ?? []).forEach((b, i) => console.log(i, b._type, blank(b) && b._type === "block" ? "[BLANCO]" : JSON.stringify(text(b)).slice(0, 70)));
  }
}
