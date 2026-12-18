// Island Comics: the Atlantic as one long sea, from Greenland down to the Falklands.
// The islands are drawn large (not to scale); the voyage between them inks itself in as you scroll.
const MAIL = "myndarsogur@gmail.com";

const STATUS = {
  home: "Partner on board",
  connected: "Connected",
  open: "Looking for a partner"
};

const LATITUDES = [60, 40, 20, 0, -20, -40];

const sea = document.querySelector("[data-sea]");
const stopsList = document.querySelector("[data-stops]");
const routes = document.querySelector("[data-routes]");
const readout = document.querySelector("[data-latitude]");
const narrow = window.matchMedia("(max-width: 760px)");
const still = window.matchMedia("(prefers-reduced-motion: reduce)");
const NS = "http://www.w3.org/2000/svg";

let islands = [];
let shapes = {};
let voyage = null;
let trail = null;
let length = 0;
let marks = [];

const mailto = (island) => {
  const subject = island ? `Island Comics: ${island.name}` : "Island Comics";
  const lines = [
    "Hi Myndarsögur,",
    "",
    island ? `I am writing from ${island.name}.` : "I would like to bring my island to Island Comics.",
    "",
    "My name:"
  ];
  if (!island) lines.push("My island:");
  lines.push("What I do with comics:", "A link to my work:", "", "");
  return `mailto:${MAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines.join("\r\n"))}`;
};

const el = (name, attrs = {}, parent) => {
  const node = document.createElementNS(NS, name);
  Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
  if (parent) parent.appendChild(node);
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
    const li = document.createElement("li");
    li.className = `stop stop--${island.x > 55 ? "left" : "right"} stop--m${island.xm > 50 ? "left" : "right"}`;
    li.dataset.status = island.status;
    li.dataset.id = island.id;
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

    const text = document.createElement("div");
    text.className = "stop__text";
    const name = document.createElement("h3");
    name.className = "stop__name";
    name.textContent = island.name;
    text.appendChild(name);
    if (island.local) {
      const local = document.createElement("p");
      local.className = "stop__local";
      local.lang = { greenland: "kl", iceland: "is", faroe: "fo", achill: "ga", aran: "ga", azores: "pt", canary: "es", "sao-tome": "pt" }[island.id] || "";
      local.textContent = island.local;
      text.appendChild(local);
    }
    const status = document.createElement("p");
    status.className = "stop__status";
    status.textContent = STATUS[island.status];
    text.appendChild(status);
    if (island.note) {
      const note = document.createElement("p");
      note.className = "stop__note";
      note.textContent = island.note;
      text.appendChild(note);
    }
    const mail = document.createElement("a");
    mail.className = "stop__mail";
    mail.href = mailto(island);
    mail.textContent = island.status === "home" ? "Write to us" : `Write to us about ${island.name}`;
    text.appendChild(mail);
    li.appendChild(text);

    stopsList.appendChild(li);
  });
};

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
    label.textContent = lat === 0 ? "Equator" : formatLat(lat);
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
  voyage = el("path", { class: "voyage", d }, routes);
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

const tally = () => {
  const count = (status) => islands.filter((island) => island.status === status).length;
  const parts = [
    [count("home"), "partner on board", "partners on board"],
    [count("connected"), "connected", "connected"],
    [count("open"), "looking for a partner", "looking for a partner"]
  ].filter(([n]) => n > 0).map(([n, one, many]) => `${n} ${n === 1 ? one : many}`);
  document.querySelector("[data-tally]").textContent = `${islands.length} islands so far: ${parts.join(", ")}.`;
};

document.querySelectorAll("[data-mail]").forEach((link) => (link.href = mailto(null)));

const frames = new Map();
const later = (fn) => {
  if (frames.has(fn)) cancelAnimationFrame(frames.get(fn));
  frames.set(fn, requestAnimationFrame(() => {
    frames.delete(fn);
    fn();
  }));
};

Promise.all([
  fetch("data/islands.json?v=5").then((r) => r.json()),
  fetch("data/shapes.json?v=4").then((r) => r.json())
]).then(([list, outlines]) => {
  islands = list;
  shapes = outlines;
  render();
  tally();
  watch();
  later(drawSea);
  window.addEventListener("scroll", () => later(onScroll), { passive: true });
  new ResizeObserver(() => later(drawSea)).observe(sea);
  narrow.addEventListener("change", () => later(drawSea));
  if (document.fonts) document.fonts.ready.then(() => later(drawSea));
}).catch(() => {
  document.querySelector("[data-tally]").textContent = "The islands could not be loaded. Please try again later.";
});
