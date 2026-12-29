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

// Media is restricted to local recordings. Markdown remains text-only.
const walkthroughs = [
  ["Driving and map browsing", "tabs", "Browse dashboard tabs", "Move through Nearby categories and Phone lists."],
  ["Widgets", "now-playing", "Now Playing", "A long title and artist scroll independently."],
  ["MAP, trips and Bluetooth", "prompt", "Choose a map point", "Explore keeps the map visible above the route actions."],
  ["Road guidance", "motorway", "Lane and camera guidance", "A camera alert temporarily replaces a motorway sign."],
  ["Sync with the car", "Sync", "Scan the car display", "Link requests each frame of the QR transfer."],
  ["Startup screen", "startup-cabins", "Five startups, five dashboards", "Scenic, Clio, Megane, Laguna and Factory instruments fade into matching Night dashboards."],
  ["Dashboard", "dashboard-layout", "Choose a map layout", "Move the map to the right and select Wide in Dashboard settings."],
  ["GPS and Weather widgets", "gps-weather", "GPS and hourly forecast", "Scroll through GPS readings and check the next six hours."],
  ["Map colours", "personalisation", "Day and Night on the map", "Laguna Silver and Clio Orange with the dashboard open."],
  ["Hands-free calling with an external microphone", "hands-free", "Dial from the dashboard", "Choose a favourite or a recent caller."],
  ["Message alerts and contacts", "status-notifications", "Source and volume feedback", "Short updates share the corner opposite the clock."]
];
function walkthrough(file, title, alt) {
  const demo = document.createElement("details");
  const summary = document.createElement("summary");
  summary.textContent = title;
  demo.appendChild(summary);
  const image = document.createElement("img");
  image.alt = alt;
  image.width = 480;
  image.height = 272;
  image.style.maxWidth = "100%";
  image.style.height = "auto";
  demo.addEventListener("toggle", () => {
    if (demo.open) {
      image.src = "./demo/" + file + ".gif";
      demo.appendChild(image);
    } else {
      image.remove();
      image.removeAttribute("src");
    }
  });
  return demo;
}

export function mountGuide({ search, clear, chapters, t }) {
  const edition = document.createElement("p");
  edition.className = "guide-note";
  edition.textContent = GUIDE_SOURCE;
  chapters.appendChild(edition);
  const nodes = new Map();
  const empty = document.createElement("p");
  empty.className = "guide-note";
  empty.hidden = true;
  chapters.appendChild(empty);
  function render() {
    const visible = searchGuide(search.value);
    const ids = new Set(visible.map(c => c.id));
    for (const [id, node] of nodes) node.hidden = !ids.has(id);
    empty.textContent = visible.length ? "" : t("guide_no_results");
    empty.hidden = visible.length > 0;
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
      if (c.id === "updates") body.querySelector("h3").after(walkthrough(
        "bluetooth-update", "Watch Link update the Carminat (15 seconds)",
        "Link sends the changes from v5.3.4. Carminat asks for OK before installing v6.0.1."
      ));
      const headings = Array.from(body.querySelectorAll("h3, h4"));
      for (const [heading, ...clip] of walkthroughs) {
        headings.find(h => h.textContent === heading)?.after(walkthrough(...clip));
      }
      const source = document.createElement("a"); source.href = c.source; source.target = "_blank"; source.rel = "noopener noreferrer";
      source.textContent = "Source documentation (online)"; body.appendChild(source); details.appendChild(body);
    });
    chapters.appendChild(details); nodes.set(c.id, details);
  }
  search.addEventListener("input", render);
  clear.addEventListener("click", () => { search.value = ""; render(); search.focus(); });
  render();
  return { refresh: render };
}
