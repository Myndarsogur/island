// Island Comics: the Atlantic as one long sea, from Greenland down to Islas Malvinas.
// The islands are drawn large (not to scale); the voyage between them inks itself in as you scroll.
// Words come from the page itself (tools/build.py puts each language's strings in #strings).
// "Bring your island" opens our own window: name, email, island, what they want to do, and their work
// as files and/or a link. It goes to the islandcomics Worker (thjonn/) and on to Stjórnborð.
// An island with a partner has its own page (/azores/, /is/azores/ …, built by tools/build.py) with the people
// who make comics there; on the sea it gets a door ("Go ashore") and the names of its people.
const S = JSON.parse(document.getElementById("strings").textContent);
const T = S.t;
const WORKER = "https://islandcomics.myndarsogur.workers.dev";

const LATITUDES = [60, 40, 20, 0, -20, -40];
const LOCAL_LANG = { greenland: "kl", iceland: "is", faroe: "fo", achill: "ga", aran: "ga", azores: "pt", canary: "es", "sao-tome": "pt" };

const sea = document.querySelector("[data-sea]");
const stopsList = document.querySelector("[data-stops]");
const routes = document.querySelector("[data-routes]");
const readout = document.querySelector("[data-latitude]");
const narrow = window.matchMedia("(max-width: 760px)");
const still = window.matchMedia("(prefers-reduced-motion: reduce)");
const NS = "http://www.w3.org/2000/svg";

let islands = [];
let shapes = {};
let trail = null;
let length = 0;
let marks = [];

// "{name}" style fill-ins. Values may be text or nodes (a mailto link inside an error, for example).
// A value may also be a function of the words after a colon, so a link can take the case its sentence needs:
// "hjá {partner:Myndarsögum}" links the word Myndarsögum; a plain "{partner}" gets the partner's own name.
const fill = (text, values = {}) => {
  const parts = text.split(/\{(\w+)(?::([^}]*))?\}/);
  const out = [];
  for (let i = 0; i < parts.length; i += 3) {
    out.push(parts[i]);
    if (i + 1 >= parts.length) break;
    const [key, words] = [parts[i + 1], parts[i + 2]];
    const value = values[key];
    if (value === undefined) out.push(words === undefined ? `{${key}}` : `{${key}:${words}}`);
    else out.push(typeof value === "function" ? value(words) : value);
  }
  return out;
};
const fillText = (text, values) => fill(text, values).join("");

const word = (id) => S.islands[id] || {};
// A partner's name is one string, or {en, is, …} when the name differs between languages.
const partnerName = (p) => (typeof p.name === "string" ? p.name : p.name[S.lang] || p.name.en);
const partnersOf = (island) => [].concat(island.partner || []);
const nameOf = (island) => word(island.id).name || island.id;

const el = (name, attrs = {}, parent) => {
  const node = document.createElementNS(NS, name);
  Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
  if (parent) parent.appendChild(node);
  return node;
};
const html = (name, attrs = {}, ...children) => {
  const node = document.createElement(name);
  Object.entries(attrs).forEach(([k, v]) => {
    if (k === "text") node.textContent = v;
    else node.setAttribute(k, v);
  });
  node.append(...children);
  return node;
};

const latOf = (island) => shapes[island.id]?.centre?.[1] ?? 0;

const formatLat = (lat) => {
  const n = Math.round(Math.abs(lat));
  if (n === 0) return "0°";
  return `${n}°${lat > 0 ? "N" : "S"}`;
};

// --- the islands --------------------------------------------------------------------------------------------

const render = () => {
  stopsList.innerHTML = "";
  const rows = Math.max(...islands.map((island) => island.y)) + 1.1;
  sea.style.setProperty("--rows", rows);

  islands.forEach((island) => {
    const words = word(island.id);
    const name = nameOf(island);
    const li = document.createElement("li");
    li.className = `stop stop--${island.x > 55 ? "left" : "right"} stop--m${island.xm > 50 ? "left" : "right"}`;
    li.dataset.status = island.status;
    li.dataset.id = island.id;
    li.id = island.id;
    li.style.setProperty("--y", island.y);
    li.style.setProperty("--x", island.x);
    li.style.setProperty("--xm", island.xm);
    li.style.setProperty("--s", island.size);
    li.style.setProperty("--bob", `${(island.y * 1.7) % 4}s`);

    const shape = shapes[island.id];
    if (shape) {
      const svg = el("svg", { class: "stop__shape", viewBox: shape.viewBox, "aria-hidden": "true", focusable: "false" });
      el("path", { d: shape.d, "vector-effect": "non-scaling-stroke" }, svg);
      li.appendChild(svg);
    }

    const text = html("div", { class: "stop__text" }, html("h3", { class: "stop__name", text: name }));
    // The islanders' own name, unless it is the name this page already uses.
    if (island.local && island.local.toLocaleLowerCase() !== name.toLocaleLowerCase()) {
      text.append(html("p", { class: "stop__local", lang: LOCAL_LANG[island.id] || "", text: island.local }));
    }
    text.append(html("p", { class: "stop__status", text: T[island.status] }));
    // An island can have many partners: "partner" is one {name, url} or a list of them. The note links the first
    // where it says {partner}, the second at {partner2} and so on, or {partner:words} where the sentence needs
    // another form of the name (Icelandic "hjá {partner:Myndarsögum}").
    const links = {};
    partnersOf(island).forEach((p, i) => {
      links[i ? `partner${i + 1}` : "partner"] = (wording) => html("a", { href: p.url, rel: "noopener", text: wording || partnerName(p) });
    });
    if (words.note) text.append(html("p", { class: "stop__note" }, ...fill(words.note, links)));
    // The door to the island's own page. The names of its people come in later, from the database (drawPeople).
    if (island.status === "home") {
      const ashore = `${S.path || "/"}${island.id}/`;
      text.append(html("p", { class: "stop__people", "data-people-of": island.id, hidden: "" }));
      text.append(html("p", { class: "stop__door" }, html("a", { class: "stop__open", href: ashore, text: T.isle_go })));
      li.querySelector(".stop__shape")?.addEventListener("click", () => { location.href = ashore; });
    }
    // Only Iceland, the home of the project, has the general button; every other island has its own.
    const general = island.id === "iceland";
    const label = !general && T.write_island ? fillText(T.write_island, { name: words.about || name }) : T.write_home;
    const write = html("button", { class: "stop__mail", type: "button", text: label });
    write.addEventListener("click", () => openSend(general ? "" : name));
    text.append(write);
    li.appendChild(text);

    stopsList.appendChild(li);
  });
};

// The people on each island, from the Island Comics database: their names by the island's door.
const drawPeople = () => fetch(`${WORKER}/v1/folk`).then((r) => (r.ok ? r.json() : { folk: [] })).then(({ folk }) => {
  const list = new Intl.ListFormat(S.lang, { type: "conjunction" });
  stopsList.querySelectorAll("[data-people-of]").forEach((line) => {
    const names = folk.filter((p) => p.eyja === line.dataset.peopleOf).map((p) => p.nafn);
    line.textContent = names.length ? list.format(names) : "";
    line.hidden = !names.length;
  });
  later(drawSea);
}).catch(() => {});

// --- the sea: latitude lines, the voyage, the readout -------------------------------------------------------

// Latitude to depth in the sea, following the islands (the sea is not to scale either).
// marks: [pixels from the top of the sea, latitude], always going south.
const yForLat = (lat) => {
  for (let i = 1; i < marks.length; i += 1) {
    const [y0, l0] = marks[i - 1];
    const [y1, l1] = marks[i];
    if (lat <= l0 && lat >= l1 && l0 !== l1) return y0 + ((l0 - lat) / (l0 - l1)) * (y1 - y0);
  }
  return null;
};

const latForY = (y) => {
  if (!marks.length) return 0;
  if (y <= marks[0][0]) return marks[0][1];
  for (let i = 1; i < marks.length; i += 1) {
    const [y0, l0] = marks[i - 1];
    const [y1, l1] = marks[i];
    if (y <= y1) return y1 === y0 ? l1 : l0 + ((y - y0) / (y1 - y0)) * (l1 - l0);
  }
  return marks[marks.length - 1][1];
};

const drawSea = () => {
  const box = sea.getBoundingClientRect();
  routes.setAttribute("viewBox", `0 0 ${box.width} ${box.height}`);
  routes.innerHTML = "";

  const stops = [...stopsList.querySelectorAll(".stop")];
  const points = stops.map((stop) => {
    const r = stop.querySelector(".stop__shape").getBoundingClientRect();
    return [r.left - box.left + r.width / 2, r.top - box.top + r.height / 2];
  });

  let low = Infinity;
  marks = stops.map((stop, i) => {
    low = Math.min(low, latOf(islands.find((island) => island.id === stop.dataset.id)));
    return [points[i][1], low];
  });

  // Parallels across the sea, at their place among the islands.
  LATITUDES.forEach((lat) => {
    const y = yForLat(lat);
    if (y === null) return;
    el("line", { class: "parallel", x1: 0, x2: box.width, y1: y, y2: y }, routes);
    const label = el("text", { class: "parallel__label", x: box.width - 12, y: y - 8, "text-anchor": "end" }, routes);
    label.textContent = lat === 0 ? T.equator : formatLat(lat);
  });

  // The voyage through every island, north to south: dotted ahead, inked behind.
  let d = `M${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0].toFixed(1)} ${c1[1].toFixed(1)} ${c2[0].toFixed(1)} ${c2[1].toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  el("path", { class: "voyage", d }, routes);
  trail = el("path", { class: "trail", d }, routes);
  length = trail.getTotalLength();
  trail.style.strokeDasharray = `${length}`;
  onScroll();
};

const onScroll = () => {
  if (!trail) return;
  const box = sea.getBoundingClientRect();
  const eye = window.innerHeight * 0.55;
  const depth = Math.max(0, Math.min(box.height, eye - box.top));
  const progress = still.matches ? 1 : depth / box.height;
  trail.style.strokeDashoffset = `${(length * (1 - progress)).toFixed(1)}`;
  readout.textContent = formatLat(latForY(depth));
  readout.classList.toggle("is-visible", box.top < eye && box.bottom > eye);
};

// Islands ink themselves onto the page as they come into view.
const watch = () => {
  if (!("IntersectionObserver" in window) || still.matches) {
    stopsList.querySelectorAll(".stop").forEach((stop) => stop.classList.add("is-seen"));
    return;
  }
  const seen = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-seen");
        seen.unobserve(entry.target);
      }
    });
  }, { rootMargin: "0px 0px -12% 0px" });
  stopsList.querySelectorAll(".stop").forEach((stop) => seen.observe(stop));
};

// A status no island has yet (say, Connected: 0) is left out of the tally and the legend.
const tally = () => {
  const count = (status) => islands.filter((island) => island.status === status).length;
  let line = T.tally;
  ["home", "connected", "open"].forEach((status) => {
    const empty = count(status) === 0;
    if (empty) line = line.replace(new RegExp(`\\s*[^.\\s][^.]*\\{${status}\\}[^.]*\\.`), "");
    const key = document.querySelector(`[data-legend="${status}"]`);
    if (key) key.hidden = empty;
  });
  document.querySelector("[data-tally]").textContent = fillText(line, {
    n: String(islands.length), home: String(count("home")), connected: String(count("connected")), open: String(count("open"))
  }).trim();
};

// --- the window: all our partners ---------------------------------------------------------------------------
// Every partner of every island, island by island down the sea, each with a link, what they are and where.
// We look for at least one partner on each island, and the more the better.

const partnersWindow = document.querySelector("[data-partners]");
const drawPartners = () => {
  const list = partnersWindow && partnersWindow.querySelector("[data-partner-list]");
  if (!list) return;
  list.replaceChildren(...islands.filter((island) => partnersOf(island).length).map((island) => html("section", { class: "partners__island" },
    html("h3", { text: nameOf(island) }),
    html("ul", { class: "partners__list" }, ...partnersOf(island).map((p) => html("li", {},
      html("a", { href: p.url, rel: "noopener", text: partnerName(p) }),
      html("span", { class: "partners__kind", text: [T[`kind_${p.kind}`], p.place].filter(Boolean).join(" · ") })
    )))
  )));
};
document.querySelectorAll("[data-partners-open]").forEach((button) => button.addEventListener("click", () => partnersWindow.showModal()));
document.querySelectorAll("[data-partners-close]").forEach((button) => button.addEventListener("click", () => partnersWindow.close()));
partnersWindow?.addEventListener("click", (event) => { if (event.target === partnersWindow) partnersWindow.close(); });

// --- the window: bring your island --------------------------------------------------------------------------

const MB = 1024 * 1024;
const MOST_FILE = 90 * MB;
const MOST_ALL = 300 * MB;
const MOST_FILES = 8;
const TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/tiff", "image/heic", "application/pdf"];
const BY_END = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", tif: "image/tiff", tiff: "image/tiff", heic: "image/heic", heif: "image/heic", pdf: "application/pdf" };
const ERRORS = { "of-stor": "err_big", tegund: "err_type", "of-margar-skrar": "err_count", "of-oft": "err_often" };

const dialog = document.querySelector("[data-send]");
const form = document.querySelector("[data-send-form]");
const filesInput = document.querySelector("[data-files-input]");
const filesList = document.querySelector("[data-files]");
const errorBox = document.querySelector("[data-send-error]");
const sendButton = document.querySelector("[data-send-button]");
const progress = document.querySelector("[data-send-progress]");
const done = document.querySelector("[data-send-done]");
let chosen = [];
let busy = false;

const typeOf = (file) => {
  const t = (file.type || "").toLowerCase();
  if (t === "image/heif") return "image/heic";
  if (TYPES.includes(t)) return t;
  return BY_END[file.name.split(".").pop().toLowerCase()] || null;
};
const size = (bytes) => (bytes >= MB ? `${(bytes / MB).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
const mailLink = () => html("a", { href: `mailto:${S.email}`, text: S.email });

const showError = (key) => {
  errorBox.replaceChildren(...fill(T[key] || T.err_send, { email: mailLink() }));
  errorBox.hidden = false;
};
const hideError = () => {
  errorBox.hidden = true;
  errorBox.replaceChildren();
};

const drawFiles = () => {
  filesList.replaceChildren(...chosen.map((item, i) => {
    const remove = html("button", { type: "button", class: "files__remove", text: T.f_remove });
    remove.setAttribute("aria-label", `${T.f_remove}: ${item.file.name}`);
    remove.addEventListener("click", () => {
      chosen.splice(i, 1);
      drawFiles();
      filesInput.focus();
    });
    return html("li", {}, html("span", { class: "files__name", text: item.file.name }), html("span", { class: "files__size", text: size(item.file.size) }), remove);
  }));
};

filesInput.addEventListener("change", () => {
  hideError();
  for (const file of filesInput.files) {
    const type = typeOf(file);
    const total = chosen.reduce((sum, item) => sum + item.file.size, 0) + file.size;
    if (!type) showError("err_type");
    else if (chosen.length >= MOST_FILES) showError("err_count");
    else if (file.size > MOST_FILE || total > MOST_ALL) showError("err_big");
    else if (file.size > 0) chosen.push({ file, type });
  }
  filesInput.value = "";
  drawFiles();
});

const reset = () => {
  form.reset();
  chosen = [];
  drawFiles();
  hideError();
  done.hidden = true;
  form.hidden = false;
};

const islandList = document.querySelector("[data-island-list]");
const openSend = (island = "") => {
  if (!done.hidden) reset();
  if (!islandList.children.length) {
    islandList.append(...Object.values(S.islands).map((w) => html("option", { value: w.name })));
  }
  if (island) form.elements.eyja.value = island;
  dialog.showModal();
  const first = [...form.querySelectorAll("input[required], textarea[required]")].find((f) => !f.value.trim());
  (first || form.elements.hvad).focus();
};

// On an island's own page the window already knows the island.
const ISLAND = document.body.dataset.islandName || "";
document.querySelectorAll("[data-send-open]").forEach((link) => {
  link.addEventListener("click", (event) => {
    event.preventDefault();
    if (partnersWindow?.open) partnersWindow.close();
    openSend(ISLAND);
  });
});

// A project page (e.g. /1627/) has no sea, only the window. Its messages are marked with the project
// in the island field, so Stjórnborð shows "1627 · Algiers" instead of a bare place.
const PROJECT = document.body.dataset.project || "";
document.querySelectorAll("[data-send-close]").forEach((button) => button.addEventListener("click", () => dialog.close()));

// One file at a time, straight to storage, so large PDFs go through and the bar can follow them.
const upload = (id, key, n, item, onProgress) => new Promise((resolve, reject) => {
  const request = new XMLHttpRequest();
  request.open("PUT", `${WORKER}/v1/innsending/${id}/skra/${n}`);
  request.setRequestHeader("Authorization", `Upphal ${key}`);
  request.setRequestHeader("Content-Type", item.type);
  request.upload.addEventListener("progress", (event) => onProgress(event.loaded));
  request.addEventListener("load", () => (request.status < 300 ? resolve() : reject(new Error(String(request.status)))));
  request.addEventListener("error", () => reject(new Error("net")));
  request.send(item.file);
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (busy) return;
  hideError();
  const field = (name) => form.elements[name].value;
  const body = {
    nafn: field("nafn"), netfang: field("netfang"), hvad: field("hvad"),
    eyja: PROJECT ? `${PROJECT} · ${field("eyja").trim()}`.replace(/ · $/, "") : field("eyja"),
    hlekkur: field("hlekkur"), vefsida: field("vefsida"), tungumal: S.lang,
    skrar: chosen.map((item) => ({ nafn: item.file.name, tegund: item.type, staerd: item.file.size }))
  };
  busy = true;
  sendButton.disabled = true;
  progress.value = 0;
  progress.hidden = !chosen.length;
  try {
    const answer = await fetch(`${WORKER}/v1/innsending`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
    });
    const sent = await answer.json().catch(() => ({}));
    if (!answer.ok) {
      if (sent.villa === "ogilt" && sent.reitur === "hlekkur") {
        showError("err_link");
        form.elements.hlekkur.focus();
      } else showError(ERRORS[sent.villa] || "err_send");
      return;
    }
    let missing = false;
    if (sent.lykill) {
      const total = chosen.reduce((sum, item) => sum + item.file.size, 0);
      let before = 0;
      for (const [n, item] of chosen.entries()) {
        try {
          await upload(sent.id, sent.lykill, n, item, (loaded) => (progress.value = (before + loaded) / total));
        } catch {
          missing = true;
        }
        before += item.file.size;
      }
      const end = await fetch(`${WORKER}/v1/innsending/${sent.id}/lok`, { method: "POST", headers: { Authorization: `Upphal ${sent.lykill}` } })
        .then((r) => r.json()).catch(() => ({ ok: false }));
      if (!end.ok) missing = true;
    }
    form.hidden = true;
    done.hidden = false;
    done.querySelector("[data-send-thanks]").textContent = fillText(T.thanks_p, { address: body.netfang.trim() });
    const partial = done.querySelector("[data-send-partial]");
    partial.textContent = missing ? T.err_partial : "";
    partial.hidden = !missing;
    done.querySelector("h2").focus();
  } catch {
    showError("err_send");
  } finally {
    busy = false;
    sendButton.disabled = false;
    progress.hidden = true;
  }
});

// --- start --------------------------------------------------------------------------------------------------

const frames = new Map();
const later = (fn) => {
  if (frames.has(fn)) cancelAnimationFrame(frames.get(fn));
  frames.set(fn, requestAnimationFrame(() => {
    frames.delete(fn);
    fn();
  }));
};

if (sea) Promise.all([
  fetch("/data/islands.json?v=11").then((r) => r.json()),
  fetch("/data/shapes.json?v=5").then((r) => r.json())
]).then(([list, outlines]) => {
  islands = list;
  shapes = outlines;
  render();
  tally();
  drawPartners();
  watch();
  later(drawSea);
  drawPeople();
  // Back from an island's page (/#azores): to that island, once the sea is drawn.
  const back = location.hash.length > 1 && document.getElementById(decodeURIComponent(location.hash.slice(1)));
  if (back && back.classList.contains("stop")) requestAnimationFrame(() => requestAnimationFrame(() => back.scrollIntoView({ block: "center" })));
  window.addEventListener("scroll", () => later(onScroll), { passive: true });
  new ResizeObserver(() => later(drawSea)).observe(sea);
  narrow.addEventListener("change", () => later(drawSea));
  if (document.fonts) document.fonts.ready.then(() => later(drawSea));
}).catch(() => {
  document.querySelector("[data-tally]").textContent = T.load_error;
});
