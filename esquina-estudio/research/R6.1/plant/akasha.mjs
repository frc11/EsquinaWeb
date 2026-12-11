// Planta: akasha tal como estaba con contentEs SIN el párrafo en blanco inicial.
// Usa los datos reales (API pública) y quita ese blanco del lado castellano.
import { readFileSync } from "node:fs";
const env = readFileSync(".env.local", "utf8");
const pid = /^NEXT_PUBLIC_SANITY_PROJECT_ID=(.*)$/m.exec(env)[1].trim().replace(/^["']|["']$/g, "");
const q = encodeURIComponent('*[_type=="project" && slug.current=="akasha-blends" && !(_id in path("drafts.**"))][0]{content, contentEs}');
const { result: p } = await (await fetch(`https://${pid}.api.sanity.io/v2024-01-01/data/query/production?query=${q}`)).json();
const has = (b) => (b.children ?? []).some((c) => c.text?.trim());
const sinBlanco = { ...p, contentEs: p.contentEs.filter(has) };
for (const v of ["viejo", "nuevo"]) {
  const { projectContent } = await import(`./${v}.ts`);
  const out = projectContent(sinBlanco, "es").filter((b) => b._type === "block" && has(b)).map((b) => b.children.map((c) => c.text).join("").slice(0, 40));
  console.log(v, JSON.stringify(out));
}
