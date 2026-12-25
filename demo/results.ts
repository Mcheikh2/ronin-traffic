/**
 * Results page: replace each chart image with the SVG itself, so the charts use the page's
 * bundled Fira fonts (an SVG shown through <img> cannot load fonts). The <img> stays as the
 * fallback when scripts are off or a fetch fails. The SVGs come from the same origin and are
 * written by experiments/lib/svg.ts; they carry no scripts.
 */

async function inline(img: HTMLImageElement): Promise<void> {
  const src = img.getAttribute("src") ?? "";
  if (!src.startsWith("/results/") || !src.endsWith(".svg")) return;
  const response = await fetch(src, { credentials: "same-origin" });
  if (!response.ok) return;
  const text = await response.text();
  const doc = new DOMParser().parseFromString(text, "image/svg+xml");
  const svg = doc.documentElement;
  if (svg.nodeName !== "svg" || doc.getElementsByTagName("parsererror").length > 0) return;
  // Defence in depth: the files are ours, but never let a chart carry script or event handlers.
  for (const el of Array.from(svg.querySelectorAll("script, foreignObject"))) el.remove();
  for (const el of [svg, ...Array.from(svg.querySelectorAll("*"))]) {
    for (const attr of Array.from(el.attributes)) {
      if (attr.name.toLowerCase().startsWith("on")) el.removeAttribute(attr.name);
    }
  }
  const node = document.importNode(svg, true);
  node.setAttribute("class", "chart");
  img.replaceWith(node);
}

for (const img of Array.from(document.querySelectorAll<HTMLImageElement>("figure img"))) {
  void inline(img).catch(() => {
    /* keep the <img> fallback */
  });
}
