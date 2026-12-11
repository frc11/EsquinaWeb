/**
 * Banco de medición — R5/R5.2: las imágenes de un proyecto conservan su proporción
 * y todo bloque de contenido mide el ancho entero de la columna.
 *
 *   node tools/bench/r5-aspecto.mjs [salida.json]
 *
 * Requiere `npm run build` hecho. Levanta el servidor (3010) y Chrome headless,
 * carga `/work/akasha-blends` y `/work/pepe` en los dos idiomas, y para cada una
 * redimensiona la MISMA pestaña por la matriz de 5 anchos × 2 alturas (como lo
 * hace quien arrastra el borde de la ventana: es el defecto reportado).
 *
 * La verdad de las dimensiones NO sale del helper del componente, que es lo que
 * se prueba: sale de la API pública de Sanity (el id del asset codifica
 * `<ancho>x<alto>`). Los nodos se localizan por marca propia —`data-media-frame`
 * y `data-media-half`—, no por inferencia sobre el árbol (§7b, lección de M10).
 *
 * Cada aserción imprime los números medidos. Sale con código 1 si alguna falla.
 *
 *   A1  la caja (y la imagen pintada) tienen la proporción de la foto, ±0,5 %
 *   A2  esa proporción no se mueve entre las diez combinaciones, ±0,5 %
 *   A3  nada se recorta: ningún `object-fit: cover`, la imagen pintada cabe en su
 *       caja y la llena (no queda más chica de lo que necesita)
 *   A4  ningún bloque es más angosto que la columna de contenido (R5.2: sin tope de alto)
 *   A11 desde md, un solo ancho: texto, fotos solas, GIF y filas de par tienen el mismo
 *       borde izquierdo y derecho, ±1 px (R6/F4b; A11b: debajo de md las imágenes
 *       van de 0 a innerWidth y el texto conserva su margen)
 *   A5  en cada par las dos mitades y las dos imágenes miden lo mismo, ±1 px
 *   A10 sin aire horizontal en el par: izq + der + 2 px = ancho de la fila, ±1 px
 *   A6  sin scroll horizontal
 *   A7  en cada par la imagen más baja queda centrada vertical en su mitad
 *   A8  el `sizes` declara el ancho que de verdad se pinta
 *   A9  (informe) el tope de ancho que viaja a Sanity contra el ancho pintado × 2
 *   S   alcance: solo cambian los archivos permitidos de la tanda
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { launchChrome, sleep } from "./cdp.mjs";
import { openPage } from "./page.mjs";
import { startServer } from "./server.mjs";

// R5_ROUTES="pepe" acota la corrida a una ruta (para pruebas rápidas); sin ella, las tres.
const ROUTES = process.env.R5_ROUTES?.split(",") ?? ["akasha-blends", "tukumi", "matsu"];
// R6_ONLY="dark,work" acota la corrida a grupos de aserciones; sin ella, todos.
const ONLY = process.env.R6_ONLY?.split(",") ?? null;
const LOCALES = ["en", "es"];
const WIDTHS = [390, 768, 1024, 1366, 1920];
const HEIGHTS = [720, 1080];
const RATIO_TOL = 0.005; // 0,5 %
const PAIR_TOL_PX = 1;
const PAIR_GAP_PX = 2;
const EDGE_TOL_PX = 1;

// Alcance permitido de la tanda R5 (rutas desde la raíz del repositorio).
// R6: solo src/, tools/bench/, research/ y docs/.
const ALLOWED_SCOPE = [
  /^esquina-estudio\/src\//,
  /^esquina-estudio\/tools\/bench\//,
  /^esquina-estudio\/research\//,
  /^esquina-estudio\/docs\//,
];

const results = [];
function check(id, label, ok, detail) {
  results.push({ id, label, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${id} ${label} — ${detail}`);
}
const pct = (n) => `${(n * 100).toFixed(3)}%`;
const f = (n, d = 4) => Number(n).toFixed(d);

/* ── Verdad: dimensiones de cada imagen según la API pública de Sanity ── */
function projectId() {
  const env = readFileSync(".env.local", "utf8");
  const match = /^NEXT_PUBLIC_SANITY_PROJECT_ID=(.*)$/m.exec(env);
  if (!match) throw new Error("Falta NEXT_PUBLIC_SANITY_PROJECT_ID en .env.local");
  return match[1].trim().replace(/^["']|["']$/g, "");
}

async function expectedImages(slug) {
  const query = `*[_type=="project" && slug.current==$slug][0].content[_type in ["mediaItem","dualMedia"]]{
    _type, video, "file": file.asset._ref, "left": left.asset._ref, "right": right.asset._ref }`;
  const url =
    `https://${projectId()}.api.sanity.io/v2024-01-01/data/query/production` +
    `?query=${encodeURIComponent(query)}&$slug=${encodeURIComponent(JSON.stringify(slug))}`;
  const { result } = await (await fetch(url)).json();
  const dims = (ref) => {
    const m = /^image-[a-f0-9]+-(\d+)x(\d+)-[a-z]+$/.exec(ref ?? "");
    if (!m) throw new Error(`Id de asset sin dimensiones: ${ref}`);
    return { ref, width: Number(m[1]), height: Number(m[2]) };
  };
  const out = [];
  for (const block of result ?? []) {
    if (block._type === "mediaItem" && !block.video && block.file) {
      out.push({ ...dims(block.file), slot: "single" });
    } else if (block._type === "dualMedia") {
      const slot = block.left && block.right ? "half" : "single";
      if (block.left) out.push({ ...dims(block.left), slot });
      if (block.right) out.push({ ...dims(block.right), slot });
    }
  }
  return out;
}

/* ── Sonda en la página ─────────────────────────────────────────────── */
const PROBE = `(async () => {
  const frames = Array.from(document.querySelectorAll("[data-media-frame]"));
  // Todas eager: una imagen diferida sin cargar no tiene naturalWidth (§7b).
  frames.forEach((fr) => fr.querySelectorAll("img").forEach((i) => { i.loading = "eager"; }));
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const imgs = frames.map((fr) => fr.querySelector("img"));
    if (imgs.every((i) => i && i.complete && i.naturalWidth > 0)) break;
    await new Promise((r) => setTimeout(r, 50));
  }
  const rect = (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };
  const declaredWidth = (sizes) => {
    const parts = []; let depth = 0, cur = "";
    for (const ch of sizes) {
      if (ch === "(") depth++; if (ch === ")") depth--;
      if (ch === "," && depth === 0) { parts.push(cur.trim()); cur = ""; } else cur += ch;
    }
    parts.push(cur.trim());
    for (const part of parts) {
      const m = /^(\\([^)]*\\))\\s+(.*)$/.exec(part);
      if (m && !matchMedia(m[1]).matches) continue;
      const len = m ? m[2] : part;
      const probe = document.createElement("div");
      probe.style.cssText = "position:absolute;visibility:hidden;height:1px;width:" + len;
      document.body.appendChild(probe);
      const w = probe.getBoundingClientRect().width;
      probe.remove();
      return w;
    }
    return null;
  };
  const images = frames.map((fr, index) => {
    const img = fr.querySelector("img");
    const half = fr.closest("[data-media-half]");
    const row = half ? half.parentElement : null;
    const ir = rect(img), cs = getComputedStyle(img);
    const nw = img.naturalWidth, nh = img.naturalHeight;
    let pw = ir.w, ph = ir.h;
    if (cs.objectFit === "contain") { const s = Math.min(ir.w / nw, ir.h / nh); pw = nw * s; ph = nh * s; }
    else if (cs.objectFit === "cover") { const s = Math.max(ir.w / nw, ir.h / nh); pw = nw * s; ph = nh * s; }
    else if (cs.objectFit === "none") { pw = nw; ph = nh; }
    const sizes = img.getAttribute("sizes");
    return {
      index, frame: rect(fr), img: ir, painted: { w: pw, h: ph }, natural: { w: nw, h: nh },
      objectFit: cs.objectFit, sizes, declared: sizes ? declaredWidth(sizes) : null,
      src: img.currentSrc || img.src, half: !!half,
      rowIndex: row ? Array.from(document.querySelectorAll("[data-media-half]")).map((h) => h.parentElement).indexOf(row) : -1,
      row: row ? rect(row) : null, halfWidth: half ? half.getBoundingClientRect().width : null,
    };
  });
  // Bloques de contenido (R5.2): el texto, cada foto o GIF solo y cada fila de par.
  // Las fotos de un par no cuentan por separado: su fila ya es el bloque.
  const blocks = Array.from(document.querySelectorAll(
    "[data-content-text], [data-media-frame]:not([data-media-half] [data-media-frame]), [data-media-row]"
  )).map((el) => ({
    kind: el.hasAttribute("data-content-text") ? "texto" : el.hasAttribute("data-media-row") ? "par" : "foto",
    ...rect(el),
  }));
  const column = blocks.length ? rect(document.querySelector("[data-project-content]")) : null;
  return {
    blocks, column, images, vh: window.innerHeight, vw: window.innerWidth,
    scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth,
  };
})()`;

/* ── Aserciones ─────────────────────────────────────────────────────── */
function sanityWidthOf(src) {
  try {
    const raw = new URL(src, "http://x").searchParams.get("url") ?? src;
    return Number(new URL(raw).searchParams.get("w")) || null;
  } catch {
    return null;
  }
}

async function measureRoute(client, server, slug) {
  const expected = await expectedImages(slug);
  const samples = []; // { locale, w, h, probe }
  for (const locale of LOCALES) {
    const page = await openPage(client, { width: WIDTHS[0], height: HEIGHTS[0], locale });
    await page.goto(`${server.origin}/work/${slug}`);
    for (const w of WIDTHS) {
      for (const h of HEIGHTS) {
        await page.setViewport(w, h);
        await page.settle(200);
        samples.push({ locale, w, h, probe: await page.evaluate(PROBE) });
      }
    }
    await page.close();
  }
  return { expected, samples };
}

function assertRoute(slug, { expected, samples }) {
  const tag = `/work/${slug}`;
  const counts = new Set(samples.map((s) => s.probe.images.length));
  check("A0", `${tag} imágenes renderizadas = imágenes del contenido`,
    counts.size === 1 && counts.has(expected.length),
    `API ${expected.length}, DOM ${[...counts].join("/")} en ${samples.length} muestras`);
  if (!(counts.size === 1 && counts.has(expected.length))) return;

  expected.forEach((exp, i) => {
    const want = exp.width / exp.height;
    const name = `${tag} img#${i} (${exp.width}x${exp.height}, ${exp.slot})`;
    const frameRatios = samples.map((s) => s.probe.images[i].frame.w / s.probe.images[i].frame.h);
    const paintedRatios = samples.map((s) => s.probe.images[i].painted.w / s.probe.images[i].painted.h);
    const dev = (arr) => Math.max(...arr.map((r) => Math.abs(r / want - 1)));
    check("A1", `${name} proporción`, dev(frameRatios) <= RATIO_TOL && dev(paintedRatios) <= RATIO_TOL,
      `foto ${f(want)} · caja ${f(Math.min(...frameRatios))}..${f(Math.max(...frameRatios))} (desvío ${pct(dev(frameRatios))}) · pintada desvío ${pct(dev(paintedRatios))} · ${samples.length} muestras`);

    const spread = Math.max(...frameRatios) / Math.min(...frameRatios) - 1;
    check("A2", `${name} la proporción no se mueve`, spread <= RATIO_TOL,
      `caja ${f(Math.min(...frameRatios))}..${f(Math.max(...frameRatios))} · dispersión ${pct(spread)} entre ${WIDTHS.length * HEIGHTS.length} combinaciones × ${LOCALES.length} idiomas`);

    const covers = samples.filter((s) => s.probe.images[i].objectFit === "cover").length;
    const overflow = Math.max(...samples.map((s) => {
      const im = s.probe.images[i];
      return Math.max(im.painted.w / im.img.w, im.painted.h / im.img.h) - 1;
    }));
    const fill = Math.min(...samples.map((s) => {
      const im = s.probe.images[i];
      return Math.min(im.painted.w / im.frame.w, im.painted.h / im.frame.h);
    }));
    check("A3", `${name} sin recorte`, covers === 0 && overflow <= RATIO_TOL && fill >= 1 - RATIO_TOL,
      `object-fit:cover en ${covers}/${samples.length} muestras · exceso de la pintada sobre su caja ${pct(Math.max(0, overflow))} · llenado mínimo ${pct(fill)}`);

    const minW = Math.min(...samples.map((s) => s.probe.images[i].frame.w));
    const widths = samples.filter((s) => s.probe.images[i].declared !== null).map((s) => {
      const im = s.probe.images[i];
      return { diff: im.declared - im.frame.w, s };
    });
    if (widths.length) {
      const lo = Math.min(...widths.map((x) => x.diff));
      const hi = Math.max(...widths.map((x) => x.diff));
      check("A8", `${name} sizes = ancho pintado`, lo >= -0.5 && hi <= 1.5,
        `declarado − pintado ${f(lo, 2)}..${f(hi, 2)} px en ${widths.length} muestras (ancho pintado mín ${f(minW, 1)} px)`);
    } else {
      check("A8", `${name} sizes`, true, "<img> nativo (GIF): sin sizes, no aplica");
    }
  });

  // Pares
  const pairRows = new Map();
  samples.forEach((s, si) => s.probe.images.forEach((im) => {
    if (!im.half) return;
    const k = `${si}|${im.rowIndex}`;
    if (!pairRows.has(k)) pairRows.set(k, []);
    pairRows.get(k).push(im);
  }));
  const rowIds = new Set([...pairRows.keys()].map((k) => k.split("|")[1]));
  for (const rid of rowIds) {
    const rows = [...pairRows.entries()].filter(([k]) => k.endsWith(`|${rid}`)).map(([, v]) => v).filter((v) => v.length === 2);
    if (!rows.length) continue;
    const diffs = rows.map(([a, b]) => Math.abs(a.halfWidth - b.halfWidth));
    const imgDiffs = rows.map(([a, b]) => Math.abs(a.frame.w - b.frame.w));
    check("A5", `${tag} par#${rid} mitades e imágenes iguales`,
      Math.max(...diffs) <= PAIR_TOL_PX && Math.max(...imgDiffs) <= PAIR_TOL_PX,
      `|mitad izq − mitad der| máx ${f(Math.max(...diffs), 3)} px · |imagen izq − imagen der| máx ${f(Math.max(...imgDiffs), 3)} px en ${rows.length} muestras (mitad típica ${f(rows[0][0].halfWidth, 1)} px)`);
    // A10: la suma de las dos imágenes y el aire de 2 px es el ancho de la fila.
    const airs = rows.map(([a, b]) => a.row.w - (a.frame.w + b.frame.w + PAIR_GAP_PX));
    const worstAir = airs.reduce((m, v) => (Math.abs(v) > Math.abs(m) ? v : m), 0);
    check("A10", `${tag} par#${rid} sin aire horizontal`, Math.abs(worstAir) <= PAIR_TOL_PX,
      `fila − (izq + der + ${PAIR_GAP_PX}) máx ${f(worstAir, 3)} px en ${rows.length} muestras`);
    for (const [k, v] of pairRows.entries()) {
      const [si, r] = k.split("|");
      if (r !== rid || v.length !== 2 || samples[Number(si)].locale !== "en") continue;
      const s = samples[Number(si)];
      console.log(`INFO A10 ${tag} par#${rid} ${s.w}×${s.h}: fila ${f(v[0].row.w, 1)} = izq ${f(v[0].frame.w, 1)} + der ${f(v[1].frame.w, 1)} + ${PAIR_GAP_PX} → aire ${f(v[0].row.w - v[0].frame.w - v[1].frame.w - PAIR_GAP_PX, 2)} px`);
    }
    const gaps = rows.flatMap((pair) => pair.map((im) => {
      const top = im.frame.y - im.row.y;
      const bottom = im.row.y + im.row.h - (im.frame.y + im.frame.h);
      return Math.abs(top - bottom);
    }));
    const rowFit = rows.map((pair) => Math.abs(pair[0].row.h - Math.max(...pair.map((p) => p.frame.h))));
    check("A7", `${tag} par#${rid} centrado vertical`, Math.max(...gaps) <= PAIR_TOL_PX && Math.max(...rowFit) <= PAIR_TOL_PX,
      `|aire arriba − aire abajo| máx ${f(Math.max(...gaps), 3)} px · |alto de fila − alto de la más alta| máx ${f(Math.max(...rowFit), 3)} px`);
  }

  const over = samples.map((s) => s.probe.scrollW - s.probe.clientW);
  check("A6", `${tag} sin scroll horizontal`, Math.max(...over) <= 0,
    `scrollWidth − clientWidth máx ${Math.max(...over)} px en ${samples.length} muestras`);

  // A4 y A11 (R5.2; A11 reescrito en R6/F4b): desde md, todos los bloques comparten
  // el ancho de la columna. Debajo de md las fotos, los GIF y los pares salen de los
  // px-6 y miden el viewport entero (bordes 0 e innerWidth); el texto conserva los suyos.
  const narrow = samples.map((s) => Math.max(...s.probe.blocks.map((b) => s.probe.column.w - b.w)));
  check("A4", `${tag} ningún bloque más angosto que la columna`, Math.max(...narrow) <= EDGE_TOL_PX,
    `columna − bloque más angosto, máx ${f(Math.max(...narrow), 3)} px en ${samples.length} muestras (${samples[0].probe.blocks.length} bloques)`);
  const edgeSpread = (s) => {
    const l = s.probe.blocks.map((b) => b.x), r = s.probe.blocks.map((b) => b.x + b.w);
    return { l: Math.max(...l) - Math.min(...l), r: Math.max(...r) - Math.min(...r) };
  };
  const wide = samples.filter((s) => s.w >= 768);
  const spreads = wide.map(edgeSpread);
  const worstL = Math.max(...spreads.map((x) => x.l)), worstR = Math.max(...spreads.map((x) => x.r));
  check("A11", `${tag} desde md, un solo ancho para todos los bloques`, worstL <= EDGE_TOL_PX && worstR <= EDGE_TOL_PX,
    `dispersión del borde izquierdo máx ${f(worstL, 3)} px · del derecho máx ${f(worstR, 3)} px en ${wide.length} muestras ≥768 · ${samples[0].probe.blocks.length} bloques`);
  const narrowSamples = samples.filter((s) => s.w < 768 && s.probe.column);
  const bleedErr = [], textErr = [];
  for (const s of narrowSamples) {
    for (const b of s.probe.blocks) {
      if (b.kind === "texto") {
        textErr.push(Math.max(Math.abs(b.x - s.probe.column.x), Math.abs(b.x + b.w - (s.probe.column.x + s.probe.column.w))));
      } else {
        bleedErr.push(Math.max(Math.abs(b.x), Math.abs(b.x + b.w - s.probe.vw)));
      }
    }
  }
  if (narrowSamples.length) check("A11b", `${tag} debajo de md las imágenes van de borde a borde y el texto conserva su margen`,
    bleedErr.length > 0 && Math.max(...bleedErr) <= EDGE_TOL_PX && Math.max(...textErr, 0) <= EDGE_TOL_PX,
    `${bleedErr.length} bloques de imagen: desvío máx de 0 / innerWidth ${f(Math.max(...bleedErr, 0), 3)} px · ${textErr.length} de texto: desvío máx de sus bordes ${f(Math.max(...textErr, 0), 3)} px (margen ${f(narrowSamples[0].probe.column.x, 1)} px) en ${narrowSamples.length} muestras <768`);
  for (const s of samples) {
    if (s.locale !== "en") continue;
    const kinds = s.probe.blocks.reduce((m, b) => m.set(b.kind, (m.get(b.kind) ?? 0) + 1), new Map());
    const l = s.probe.blocks.map((b) => b.x), r = s.probe.blocks.map((b) => b.x + b.w);
    console.log(`INFO A11 ${tag} ${s.w}×${s.h}: bordes izq ${f(Math.min(...l), 1)}..${f(Math.max(...l), 1)} · der ${f(Math.min(...r), 1)}..${f(Math.max(...r), 1)} · ${[...kinds].map(([k, n]) => `${n} ${k}`).join(", ")}`);
  }

  // A9: informe
  expected.forEach((exp, i) => {
    const s = samples.find((x) => x.w === 1920 && x.h === 1080 && x.locale === "en");
    const im = s.probe.images[i];
    const cap = sanityWidthOf(im.src);
    const need = Math.min(Math.ceil(im.frame.w * 2), exp.width);
    console.log(`INFO A9 ${tag} img#${i}: tope a Sanity w=${cap} · pintada ${f(im.frame.w, 0)} px ×2 = ${Math.ceil(im.frame.w * 2)} (original ${exp.width}) · ${cap !== null && cap < need ? "TOPE MUERDE" : "tope no muerde"}`);
  });
}

function checkScope() {
  const root = execFileSync("git", ["rev-parse", "--show-toplevel"]).toString().trim();
  const git = (...args) => execFileSync("git", ["-C", root, ...args]).toString().split("\n").filter(Boolean);
  const changed = [...new Set([...git("diff", "--name-only", "main"), ...git("ls-files", "--others", "--exclude-standard")])];
  const outside = changed.filter((p) => !ALLOWED_SCOPE.some((re) => re.test(p)));
  check("S", "alcance de archivos", outside.length === 0,
    `${changed.length} archivos cambiados contra main, ${outside.length} fuera de lo permitido${outside.length ? `: ${outside.join(", ")}` : ""}`);
}

/* ── R6/F1: el sitio no cambia con el modo oscuro del navegador ───────── */
// Chrome con `WebContentsForceDark` oscurece el sitio si nadie declara su esquema
// de color. Se muestrea un píxel de fondo (a 2 px del borde, a media altura: es
// el gutter, sin contenido) leyendo la captura desde un canvas de la propia página.
async function samplePixel(page, x, y) {
  const png = await page.screenshot();
  return page.evaluate(`new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
      const g = c.getContext("2d"); g.drawImage(img, 0, 0);
      resolve(Array.from(g.getImageData(${x}, ${y}, 1, 1).data).slice(0, 3));
    };
    img.src = "data:image/png;base64,${png}";
  })`);
}

async function checkDarkMode(server) {
  const client = await launchChrome({ extraArgs: ["--enable-features=WebContentsForceDark"] });
  try {
    for (const route of ["/", "/work", "/team"]) {
      for (const [w, h] of [[390, 844], [1920, 1080]]) {
        const page = await openPage(client, { width: w, height: h, locale: "en" });
        await page.goto(`${server.origin}${route}`, { settleMs: 600 });
        const px = await samplePixel(page, 2, Math.round(h / 2));
        const scheme = await page.evaluate(
          `getComputedStyle(document.documentElement).colorScheme + " | meta: " + (document.querySelector('meta[name="color-scheme"]')?.content ?? "ninguna")`);
        const ok = px.every((v) => Math.abs(v - 0xf3) <= 3);
        check("D1", `${route} ${w}×${h} con oscurecido forzado, el fondo sigue siendo el off-white`, ok,
          `píxel rgb(${px.join(",")}) · esperado rgb(243,243,243) ±3 · color-scheme: ${scheme}`);
        await page.close();
      }
    }
    const studio = await openPage(client, { width: 1366, height: 800, locale: "en" });
    await studio.goto(`${server.origin}/studio`, { settleMs: 300 });
    const meta = await studio.evaluate(`document.querySelector('meta[name="color-scheme"]')?.content ?? null`);
    check("D2", "/studio no declara color-scheme (tiene su propio tema)", meta === null, `meta color-scheme: ${meta}`);
    await studio.close();
  } finally {
    await client.close();
  }
}

/* ── R6/F2: el título abre la columna de datos, en negrita y a la escala del resto ── */
async function allSlugs() {
  const url = `https://${projectId()}.api.sanity.io/v2024-01-01/data/query/production?query=${encodeURIComponent('*[_type=="project" && defined(slug.current)].slug.current')}`;
  const { result } = await (await fetch(url)).json();
  // R6_SLUGS="a,b" acota la lista (para las plantas, que no necesitan los once).
  return process.env.R6_SLUGS ? process.env.R6_SLUGS.split(",") : result;
}

const META_PROBE = `(() => {
  const meta = document.querySelector("[data-project-meta]");
  const h1 = document.querySelector("h1[data-project-title]");
  const content = document.querySelector("[data-project-content]");
  if (!meta || !h1 || !content) return null;
  const kids = Array.from(meta.children);
  const cs = (el) => getComputedStyle(el);
  const rect = (el) => { const r = el.getBoundingClientRect(); return { y: r.y, h: r.height, x: r.x, r: r.right }; };
  // El borde derecho de la palabra más larga: un Range por palabra del título.
  const walker = document.createTreeWalker(h1, NodeFilter.SHOW_TEXT);
  let right = 0, longest = "", longestLen = 0;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const re = /[^ ]+/g; let m;
    while ((m = re.exec(n.data))) {
      const range = document.createRange(); range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length);
      const rr = range.getBoundingClientRect();
      right = Math.max(right, rr.right);
      if (m[0].length > longestLen) { longestLen = m[0].length; longest = m[0]; }
    }
  }
  return {
    tag: h1.tagName, h1Count: document.querySelectorAll("h1").length,
    kids: kids.map((k) => ({ tag: k.tagName, ...rect(k), fs: cs(k).fontSize, lh: cs(k).lineHeight, fw: cs(k).fontWeight, tt: cs(k).textTransform })),
    contentLeft: content.getBoundingClientRect().left, metaRight: meta.getBoundingClientRect().right, contentTop: content.getBoundingClientRect().top,
    wordRight: right, longest, vw: innerWidth, scrollW: document.documentElement.scrollWidth,
  };
})()`;

async function checkMeta(client, server) {
  const slugs = await allSlugs();
  const worst = { dist: Infinity };
  let n = 0;
  for (const slug of slugs) {
    for (const locale of LOCALES) {
      const page = await openPage(client, { width: 1920, height: 1080, locale });
      await page.goto(`${server.origin}/work/${slug}`);
      for (const w of [390, 1024, 1366, 1920]) {
        await page.setViewport(w, 900);
        await page.settle(150);
        const m = await page.evaluate(META_PROBE);
        const tag = `/work/${slug} ${locale} ${w}`;
        if (!m) { check("M0", `${tag} existe el bloque de datos`, false, "faltan data-project-*"); continue; }
        n += 1;
        const [t, c, sv, y] = m.kids;
        const lh = parseFloat(t.lh);
        const sameScale = m.kids.every((k) => k.fs === t.fs && k.lh === t.lh);
        check("M1", `${tag} título primero, h1 único, negrita, mayúsculas, misma escala`,
          m.tag === "H1" && m.h1Count === 1 && Number(t.fw) >= 700 && t.tt === "uppercase" && sameScale && t.y < c.y && c.y < sv.y && sv.y < y.y,
          `${m.kids.map((k) => k.tag).join(">")} · ${t.fs}/${t.lh} peso ${t.fw} · resto ${c.fs}/${c.lh}`);
        const gaps = [c.y - (t.y + t.h), sv.y - (c.y + c.h), y.y - (sv.y + sv.h)];
        check("M2", `${tag} un renglón de aire entre grupos`, gaps.every((g) => Math.abs(g - lh) <= 1),
          `aire ${gaps.map((g) => f(g, 2)).join(" / ")} px · interlineado ${f(lh, 2)} px`);
        if (w >= 768) {
          const dist = m.contentLeft - m.wordRight;
          if (dist < worst.dist) Object.assign(worst, { dist, tag, word: m.longest });
          check("M3", `${tag} «${m.longest}» no llega a la columna de contenido`, dist > 0,
            `borde derecho de la palabra ${f(m.wordRight, 1)} · columna de contenido ${f(m.contentLeft, 1)} → ${f(dist, 1)} px`);
        } else {
          check("M3", `${tag} (apilado) «${m.longest}» cabe en el ancho`, m.wordRight <= m.vw - 24 + 0.5 && m.scrollW <= m.vw,
            `borde derecho ${f(m.wordRight, 1)} de ${m.vw} (gutter 24) · scrollW ${m.scrollW}`);
        }
      }
      await page.close();
    }
  }
  console.log(`INFO M3 ${n} muestras · distancia mínima ${f(worst.dist, 1)} px (${worst.tag}, «${worst.word}»)`);
}

/* ── R6/F3: precio de la consultoría y «Quiénes somos» como sección 01 ─── */
const TEAM_INTRO = {
  en: "ESQUINA ESTUDIO™ is a design studio focused on building brands and shaping ideas with clarity, intention, and strong visual identity. We help startups turn their vision into professional, visually compelling businesses, while also working with established brands to rethink and elevate their identity.",
  es: "ESQUINA ESTUDIO™ es un estudio de diseño dedicado a construir marcas y a dar forma a las ideas con claridad, intención e identidad visual. Ayudamos a startups a convertir su visión en negocios profesionales y visualmente potentes, y también a marcas establecidas a repensar y elevar su identidad.",
};
const TEAM_LABELS = {
  en: ["01 WHO WE ARE", "02 THE TEAM", "03 OUR APPROACH", "04 WHERE WE ARE HEADED"],
  es: ["01 QUIÉNES SOMOS", "02 EL EQUIPO", "03 NUESTRO ENFOQUE", "04 HACIA DÓNDE VAMOS"],
};
const PRICE = { en: "USD 85", es: "U$D 85" };

async function checkCopy(client, server) {
  for (const locale of LOCALES) {
    const svc = await openPage(client, { width: 1366, height: 900, locale });
    await svc.goto(`${server.origin}/services`);
    const text = await svc.evaluate("document.body.innerText");
    check("T1", `/services ${locale} el precio de la consultoría es ${PRICE[locale]}`,
      text.includes(PRICE[locale]) && !text.includes("$200"),
      `«${PRICE[locale]}» presente: ${text.includes(PRICE[locale])} · «$200» presente: ${text.includes("$200")}`);
    await svc.close();

    const page = await openPage(client, { width: 1366, height: 900, locale });
    await page.goto(`${server.origin}/team`);
    const t = await page.evaluate(`(() => {
      const nl = String.fromCharCode(10);
      const secs = Array.from(document.querySelectorAll("[data-team-section]"));
      return {
        body: document.body.innerText,
        labels: secs.map((s) => Array.from(s.querySelector("aside").children).map((c) => c.textContent).join(" ")),
        first: secs[0] ? secs[0].querySelector("p").textContent : null,
        firstBold: secs[0] ? Array.from(secs[0].querySelectorAll("p strong")).map((n) => n.textContent) : [],
        brs: secs.reduce((n, s) => n + s.querySelectorAll("br").length, 0),
        hardBreaks: secs.some((s) => Array.from(s.querySelectorAll("p")).some((p) => p.textContent.includes(nl))),
        centered: secs[0] ? getComputedStyle(secs[0].querySelector("p")).textAlign : null,
      };
    })()`);
    check("T2", `/team ${locale} sin placeholder de video`, !t.body.includes("VIDEO O GIF"), `«VIDEO O GIF» presente: ${t.body.includes("VIDEO O GIF")}`);
    check("T3", `/team ${locale} secciones 01–04 con sus rótulos`, JSON.stringify(t.labels) === JSON.stringify(TEAM_LABELS[locale]), `rótulos: ${t.labels.join(" | ")}`);
    check("T4", `/team ${locale} la sección 01 es el intro palabra por palabra, con la marca en negrita`,
      t.first === TEAM_INTRO[locale] && t.firstBold.join("|") === "ESQUINA ESTUDIO™",
      `texto igual: ${t.first === TEAM_INTRO[locale]} · en negrita: ${t.firstBold.join("|")} · alineación ${t.centered}`);
    check("T5", `/team ${locale} sin cortes de línea en el copy`, t.brs === 0 && !t.hardBreaks, `<br>: ${t.brs} · saltos duros en los párrafos: ${t.hardBreaks}`);
    await page.close();
  }
}

/* ── R6/F4a: la tarjeta de /work en mobile muestra solo título y año ───── */
async function checkCard(client, server) {
  const url = `https://${projectId()}.api.sanity.io/v2024-01-01/data/query/production?query=${encodeURIComponent('*[_type=="project"]{"year": year}.year')}`;
  const { result: years } = await (await fetch(url)).json();
  for (const [w, h] of [[390, 844], [768, 1024], [1366, 800]]) {
    const page = await openPage(client, { width: w, height: h, locale: "en" });
    await page.goto(`${server.origin}/work`);
    const m = await page.evaluate(`(() => {
      const blocks = Array.from(document.querySelectorAll("[data-card-mobile]"));
      const r = (e) => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
      return {
        display: blocks.map((b) => getComputedStyle(b).display),
        cards: blocks.map((b) => ({ box: r(b), kids: Array.from(b.children).map((c) => ({ tag: c.tagName, text: c.textContent, ...r(c) })),
          cover: r(b.previousElementSibling) })),
        overlayDisplay: Array.from(document.querySelectorAll("a[href^='/work/'] > div:first-child > div")).map((o) => getComputedStyle(o).display),
      };
    })()`);
    if (w < 1024) {
      const bad = m.cards.filter((c) => !(c.kids.length === 2 && c.kids[0].tag === "H2" &&
        Math.abs(c.kids[0].x - c.box.x) <= 1 && Math.abs(c.kids[1].x + c.kids[1].w - (c.box.x + c.box.w)) <= 1 &&
        c.kids[0].y < c.kids[1].y + c.kids[1].h && c.kids[1].y < c.kids[0].y + c.kids[0].h));
      const printed = m.cards.map((c) => c.kids[1]?.text.trim());
      const yearsOk = years.every((y) => printed.includes(String(y).trim()));
      check("C1", `/work ${w} la tarjeta: título a la izquierda, año a la derecha, un solo renglón`, m.cards.length > 0 && bad.length === 0,
        `${m.cards.length} tarjetas, ${bad.length} fuera de la regla · caja ${f(m.cards[0].box.w, 1)} px · título x ${f(m.cards[0].kids[0].x, 1)} · año borde der ${f(m.cards[0].kids[1].x + m.cards[0].kids[1].w, 1)}`);
      check("C2", `/work ${w} el año se imprime tal como está en Sanity`, yearsOk, `API: ${JSON.stringify(years)} · en pantalla: ${JSON.stringify(printed)}`);
    } else {
      check("C3", `/work ${w} el bloque mobile no existe de lg para arriba y el overlay de escritorio sigue`, m.display.every((d) => d === "none") && m.overlayDisplay.some((d) => d === "flex"),
        `bloque mobile display: ${[...new Set(m.display)].join(",")} · overlay display: ${[...new Set(m.overlayDisplay)].join(",")}`);
    }
    await page.close();
  }
}

/* ── R6/F5: volver arriba, estático y al final de la página ────────────── */
async function checkBackToTop(client, server) {
  const slug = (await allSlugs())[0];
  const WITH = ["/services", "/team", "/work", `/work/${slug}`];
  const WITHOUT = ["/", "/contact", "/fun-gallery", "/contact/success"];
  for (const w of [320, 390]) {
    for (const route of WITH) {
      const page = await openPage(client, { width: w, height: 800, locale: "en" });
      await page.goto(`${server.origin}${route}`);
      const g = await page.evaluate(`(() => {
        const b = document.querySelector("[data-back-to-top]");
        if (!b) return null;
        const r = (e) => e.getBoundingClientRect();
        const main = document.querySelector("[data-site-scope]"), footer = document.querySelector("footer");
        const bb = r(b), vw = innerWidth;
        return { position: getComputedStyle(b).position, parentPos: getComputedStyle(b.parentElement).position,
          w: bb.width, h: bb.height, top: bb.top + scrollY, bottom: bb.bottom + scrollY, right: bb.right,
          mainBottom: r(main).bottom + scrollY, footerTop: r(footer).top + scrollY, vw };
      })()`);
      if (!g) { check("B1", `${route} ${w} el botón existe`, false, "sin [data-back-to-top]"); await page.close(); continue; }
      check("B1", `${route} ${w} existe, estático y entre el contenido y el footer`,
        (g.position === "static" || g.position === "relative") && g.parentPos !== "fixed" && g.top >= g.mainBottom - 1 && g.bottom <= g.footerTop + 1 && g.right <= g.vw - 24 + 1,
        `position ${g.position} · contenido termina en ${f(g.mainBottom, 1)} < botón ${f(g.top, 1)}–${f(g.bottom, 1)} < footer ${f(g.footerTop, 1)} · borde derecho ${f(g.right, 1)} de ${g.vw}`);
      check("B2", `${route} ${w} área táctil ≥ 44`, g.w >= 44 && g.h >= 44, `${f(g.w, 1)} × ${f(g.h, 1)} px`);

      // Un toque real (Input.dispatchMouseEvent) desde el final de la página.
      await page.evaluate(`window.scrollTo(0, document.documentElement.scrollHeight)`);
      await sleep(400);
      const c = await page.evaluate(`(() => { const r = document.querySelector("[data-back-to-top]").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, y0: scrollY }; })()`);
      for (const type of ["mousePressed", "mouseReleased"]) {
        await page.send("Input.dispatchMouseEvent", { type, x: c.x, y: c.y, button: "left", clickCount: 1 });
      }
      let end = null;
      for (let i = 0; i < 60; i += 1) {
        await sleep(100);
        end = await page.evaluate(`({ y: scrollY, lenis: window.lenis ? window.lenis.animatedScroll : null })`);
        if (end.y === 0 && (end.lenis === null || end.lenis === 0)) break;
      }
      const lenisOk = end.lenis === null || end.lenis === 0;
      check("B3", `${route} ${w} el toque lleva a scrollY 0${end.lenis === null ? "" : " y animatedScroll 0"}`, end.y === 0 && lenisOk,
        `scrollY ${f(c.y0, 0)} → ${end.y}${end.lenis === null ? " (sin Lenis)" : ` · animatedScroll ${end.lenis}`}`);

      // Ningún link del footer queda tapado.
      const hit = await page.evaluate(`(async () => {
        const links = Array.from(document.querySelectorAll("footer a"));
        const out = [];
        for (const a of links) {
          let el = null;
          // El punto tiene que estar dentro del viewport para que elementFromPoint conteste:
          // se reintenta hasta que el scroll (y el layout que se asienta) lo dejen ahí.
          for (let k = 0; k < 6 && !el; k += 1) {
            a.scrollIntoView({ block: "center", behavior: "instant" });
            await new Promise((res) => setTimeout(res, 250));
            const r = a.getBoundingClientRect();
            el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          }
          out.push({ text: a.textContent.trim().slice(0, 20), ok: !!el && (el === a || a.contains(el)), hit: el ? el.tagName + "." + String(el.className).slice(0, 40) : null });
        }
        return out;
      })()`);
      check("B4", `${route} ${w} elementFromPoint sobre cada link del footer devuelve el link`, hit.length > 0 && hit.every((x) => x.ok),
        `${hit.filter((x) => x.ok).length}/${hit.length} links: ${hit.map((x) => x.ok ? x.text : `${x.text} ← tapado por ${x.hit}`).join(", ")}`);
      await page.close();
    }
  }
  for (const [route, w] of [...WITHOUT.map((r) => [r, 390]), ...WITH.flatMap((r) => [[r, 1024], [r, 1366]])]) {
    const page = await openPage(client, { width: w, height: 800, locale: "en" });
    await page.goto(`${server.origin}${route}`);
    const shown = await page.evaluate(`(() => { const b = document.querySelector("[data-back-to-top]"); return !!b && b.getClientRects().length > 0; })()`);
    check("B5", `${route} ${w} sin botón de volver arriba`, !shown, `visible: ${shown}`);
    await page.close();
  }
}

/* ── Corrida ────────────────────────────────────────────────────────── */
const detail = {};
const server = await startServer();
const client = await launchChrome();
try {
  if (!ONLY || ONLY.includes("work")) {
    for (const slug of ROUTES) {
      const data = await measureRoute(client, server, slug);
      detail[slug] = data;
      assertRoute(slug, data);
    }
  }
  if (!ONLY || ONLY.includes("dark")) await checkDarkMode(server);
  if (!ONLY || ONLY.includes("meta")) await checkMeta(client, server);
  if (!ONLY || ONLY.includes("copy")) await checkCopy(client, server);
  if (!ONLY || ONLY.includes("card")) await checkCard(client, server);
  if (!ONLY || ONLY.includes("btt")) await checkBackToTop(client, server);
} finally {
  await client.close();
  server.stop();
}
checkScope();

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} aserciones en verde, ${failed.length} en rojo`);
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify({ results, detail }, null, 1));
process.exit(failed.length ? 1 : 0);
