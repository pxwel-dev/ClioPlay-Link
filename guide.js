import { GUIDE_CHAPTERS, GUIDE_SOURCE } from "./guide-content.js";

const fold = value => String(value).normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
export function searchGuide(query, chapters = GUIDE_CHAPTERS) {
  const terms = fold(query).trim().split(/\s+/u).filter(Boolean);
  return chapters.filter(c => {
    const text = fold(`${c.title} ${c.body}`);
    return terms.every(term => text.includes(term));
  });
}

// Text-only Markdown subset: no HTML, executable links, or remote images.
const plain = s => s.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/`([^`]+)`/g, "$1");
function renderBody(parent, text) {
  const add = (tag, content, to = parent) => {
    const el = document.createElement(tag); el.textContent = plain(content); to.appendChild(el); return el;
  };
  const lines = text.split(/\r?\n/);
  let i = 0;
  while (i < lines.length) {
    const line = lines[i].trim();
    if (!line) { i++; continue; }
    if (line.startsWith("```")) {
      const code = []; i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) code.push(lines[i++]);
      add("pre", code.join("\n")); i++; continue;
    }
    if (/^#{1,6} /.test(line)) { add(line.startsWith("###") ? "h4" : "h3", line.replace(/^#+ /, "")); i++; continue; }
    if (line.startsWith("|") && lines[i+1]?.trim().startsWith("|")) {
      const wrap = add("div", ""); wrap.className = "guide-table";
      const table = document.createElement("table"); wrap.appendChild(table);
      const split = row => row.trim().replace(/^\||\|$/g, "").split("|").map(x => x.trim());
      const thead = document.createElement("thead"); table.appendChild(thead);
      const header = document.createElement("tr"); thead.appendChild(header);
      split(line).forEach(x => add("th", x, header).scope = "col"); i++;
      if (/^\|[\s:|-]+\|$/.test(lines[i]?.trim() || "")) i++;
      const tbody = document.createElement("tbody"); table.appendChild(tbody);
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        const row = document.createElement("tr"); tbody.appendChild(row); split(lines[i++]).forEach(x => add("td", x, row));
      }
      continue;
    }
    const bullet = /^([-*] |\d+\. )/;
    if (bullet.test(line)) {
      const list = document.createElement(/^\d/.test(line) ? "ol" : "ul"); parent.appendChild(list);
      while (i < lines.length && bullet.test(lines[i].trim())) {
        let content = lines[i++].trim().replace(bullet, "");
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !bullet.test(lines[i].trim())) content += " " + lines[i++].trim();
        add("li", content, list);
      }
      continue;
    }
    const para = [line]; i++;
    while (i < lines.length && lines[i].trim() && !/^(#|\||```)/.test(lines[i].trim()) && !bullet.test(lines[i].trim())) para.push(lines[i++].trim());
    add("p", para.join(" "));
  }
}

export function mountGuide({ search, clear, chapters, status, t }) {
  const nodes = new Map();
  function render() {
    const visible = searchGuide(search.value);
    const ids = new Set(visible.map(c => c.id));
    for (const [id, node] of nodes) node.hidden = !ids.has(id);
    status.textContent = visible.length ? `${t("guide_results", { n: visible.length })} · ${GUIDE_SOURCE}` : t("guide_no_results");
  }
  for (const c of GUIDE_CHAPTERS) {
    const details = document.createElement("details"); details.className = "guide-chapter"; details.id = `guide-${c.id}`;
    details.lang = "en"; details.dir = "ltr";
    const summary = document.createElement("summary"); summary.textContent = c.title; details.appendChild(summary);
    // Expand lazily to avoid constructing all the guide DOM at startup.
    details.addEventListener("toggle", () => {
      if (!details.open || details.querySelector(".guide-body")) return;
      const body = document.createElement("div"); body.className = "guide-body";
      renderBody(body, c.body);
      const source = document.createElement("a"); source.href = c.source; source.target = "_blank"; source.rel = "noopener noreferrer";
      source.textContent = "Source documentation (online)"; body.appendChild(source); details.appendChild(body);
    });
    chapters.appendChild(details); nodes.set(c.id, details);
  }
  search.addEventListener("input", render);
  clear.addEventListener("click", () => { search.value = ""; render(); search.focus(); });
  render();
  return { open(id) {
    const node = nodes.get(id); if (!node) return false;
    search.value = ""; render(); node.open = true;
    node.querySelector("summary").focus(); node.scrollIntoView({ block: "start" }); return true;
  }, refresh: render };
}
