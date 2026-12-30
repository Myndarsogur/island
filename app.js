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
let trail = null; // the dry ink
let fresh = null; // the ink near the nib, drawn again every frame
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

// --- room on the sea ----------------------------------------------------------------------------------------
// Each island keeps its place across the sea (x in islands.json); its depth (y) is where it would like to lie.
// Nothing may lie on anything else. The owner, 30 Dec 2026: the words ran onto the islands and even behind some.
// So an island moves down the sea, with its words, until its outline and its words are clear of every island and
// every word above it. Where there is room, nothing moves. The voyage then goes round the words (drawVoyage).

const ROOM_WORDS = 30; // sea between words and anything else
const ROOM_ISLANDS = 14; // sea between two outlines
const ROOM_VOYAGE = 14; // how far the voyage keeps from words
const ROOM_TOP = 24; // sea above the first island and its words

const rect = (l, t, r, b) => ({ l, t, r, b });
const moved = (b, x, y) => rect(b.l + x, b.t + y, b.r + x, b.b + y);
const grown = (b, n) => rect(b.l - n, b.t - n, b.r + n, b.b + n);
const meets = (a, b, room) => a.l < b.r + room && b.l < a.r + room && a.t < b.b + room && b.t < a.b + room;
const holds = (b, [x, y]) => x > b.l && x < b.r && y > b.t && y < b.b;

// The outline as drawn, around the middle of its box: the box is wider or taller than the island in it.
const outlineOf = (stop) => {
  const svg = stop.querySelector(".stop__shape");
  const style = getComputedStyle(svg);
  const [, , vw, vh] = svg.getAttribute("viewBox").split(/\s+/).map(Number);
  const k = Math.min(parseFloat(style.width) / vw, parseFloat(style.height) / vh);
  const b = svg.querySelector("path").getBBox();
  return rect((b.x - vw / 2) * k, (b.y - vh / 2) * k, (b.x + b.width - vw / 2) * k, (b.y + b.height - vh / 2) * k);
};

// The middle of an island's box, measured from origin, without the rise and the bob of its animation.
const middleOf = (stop, origin) => {
  const svg = stop.querySelector(".stop__shape");
  const r = svg.getBoundingClientRect();
  const m = new DOMMatrix(getComputedStyle(svg).transform);
  return [r.left + r.width / 2 - m.e - origin.left, r.top + r.height / 2 - m.f - origin.top];
};

// Where an island's words are, measured from origin: the lines as set, not the column they are set in.
const wordsOf = (stop, origin) => {
  let all = null;
  const add = (r) => {
    if (r.width < 1) return;
    const b = rect(r.left - origin.left, r.top - origin.top, r.right - origin.left, r.bottom - origin.top);
    all = all ? rect(Math.min(all.l, b.l), Math.min(all.t, b.t), Math.max(all.r, b.r), Math.max(all.b, b.b)) : b;
  };
  stop.querySelectorAll(".stop__text > :not([hidden])").forEach((part) => {
    const button = part.matches(".stop__mail") ? part : part.querySelector(".stop__open");
    if (button) return add(button.getBoundingClientRect());
    const range = document.createRange();
    range.selectNodeContents(part);
    [...range.getClientRects()].forEach(add);
  });
  // A little more below and to the right, for the underlines and the door's shadow.
  return all && rect(all.l - 2, all.t - 2, all.r + 4, all.b + 5);
};

// A name longer than its column (Grønhøvdaoyggjarnar on a phone) is set smaller, never broken or run onto the island.
const fitName = (stop) => {
  const name = stop.querySelector(".stop__name");
  name.style.removeProperty("font-size");
  if (name.scrollWidth <= name.clientWidth + 1) return;
  const size = parseFloat(getComputedStyle(name).fontSize);
  name.style.fontSize = `${Math.max(15, Math.floor((size * name.clientWidth) / name.scrollWidth))}px`;
};

// On a wide screen, down the sea from north to south: each island as deep as it likes, or deeper if something above
// is in the way. On a phone the islands already come one under another, so nothing needs to move.
const settle = () => {
  const stops = [...stopsList.querySelectorAll(".stop")];
  stops.forEach((stop) => ["--top", "--edge", "--words"].forEach((name) => stop.style.removeProperty(name)));
  if (narrow.matches) {
    stops.forEach(fitName);
    sea.style.removeProperty("--deep");
    return;
  }
  const page = document.documentElement.clientWidth;
  const seaLeft = sea.getBoundingClientRect().left;
  const placed = [];
  let floor = 0;
  stops.forEach((stop) => {
    const outline = outlineOf(stop);
    const x = stop.offsetLeft;
    // The words begin just past the outline as drawn, not past its box, and their column ends inside the page.
    const left = stop.classList.contains("stop--left");
    const edge = Math.max(0, left ? -outline.l : outline.r);
    stop.style.setProperty("--edge", `${edge.toFixed(1)}px`);
    const room = (left ? seaLeft + x - edge : page - seaLeft - x - edge) - 18 - 14;
    if (room < Math.min(250, page * 0.4)) stop.style.setProperty("--words", `${Math.max(150, Math.floor(room))}px`);
    fitName(stop);
    const mine = [{ b: outline, words: false }];
    const words = wordsOf(stop, stop.getBoundingClientRect());
    if (words) mine.push({ b: words, words: true });
    let y = Math.max(stop.offsetTop, floor);
    const lower = () => {
      for (const m of mine) if (y + m.b.t < ROOM_TOP) return ROOM_TOP - m.b.t;
      for (const other of placed) for (const m of mine) for (const o of other) {
        const room = m.words || o.words ? ROOM_WORDS : ROOM_ISLANDS;
        if (meets(moved(m.b, x, y), o.b, room)) return o.b.b + room - m.b.t;
      }
      return null;
    };
    for (let deeper = lower(); deeper !== null; deeper = lower()) y = Math.max(y + 1, deeper);
    stop.style.setProperty("--top", `${y.toFixed(1)}px`);
    placed.push(mine.map((m) => ({ b: moved(m.b, x, y), words: m.words })));
    floor = y;
  });
  const bottom = Math.max(...placed.flat().map((o) => o.b.b));
  sea.style.setProperty("--deep", `${Math.ceil(bottom + 56)}px`);
};

// The way from one island to the next round everything in its way: the shortest line from corner to corner of the
// words (and of the islands it does not call at), kept a little off them.
const corners = (b) => [[b.l, b.t], [b.r, b.t], [b.r, b.b], [b.l, b.b]];
const through = (p, q, b) => {
  // Does the line from p to q pass through the inside of b? (Along an edge or through a corner is clear.)
  const [l, t, r, bt] = [b.l + 0.5, b.t + 0.5, b.r - 0.5, b.b - 0.5];
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  let t0 = 0;
  let t1 = 1;
  for (const [k, n] of [[-dx, p[0] - l], [dx, r - p[0]], [-dy, p[1] - t], [dy, bt - p[1]]]) {
    if (k === 0) {
      if (n < 0) return false;
      continue;
    }
    const u = n / k;
    if (k < 0) t0 = Math.max(t0, u);
    else t1 = Math.min(t1, u);
    if (t0 >= t1) return false;
  }
  return true;
};
// side: how far left and right the voyage may go, so it never leaves the page. No way at all gives null.
const shortest = (from, to, blocks, side) => {
  const free = (c) => c[0] >= side[0] && c[0] <= side[1] && !blocks.some((b) => holds(b, c));
  const nodes = [from, to, ...blocks.flatMap(corners).filter(free)];
  const clear = (a, b) => !blocks.some((block) => through(nodes[a], nodes[b], block));
  const far = nodes.map(() => Infinity);
  const back = nodes.map(() => -1);
  const done = nodes.map(() => false);
  far[0] = 0;
  for (;;) {
    let at = -1;
    nodes.forEach((_, i) => { if (!done[i] && far[i] < Infinity && (at < 0 || far[i] < far[at])) at = i; });
    if (at < 0) return null;
    if (at === 1) break;
    done[at] = true;
    nodes.forEach((n, i) => {
      if (done[i]) return;
      const d = far[at] + Math.hypot(n[0] - nodes[at][0], n[1] - nodes[at][1]);
      if (d < far[i] && clear(at, i)) {
        far[i] = d;
        back[i] = at;
      }
    });
  }
  const way = [];
  for (let i = 1; i >= 0; i = back[i]) way.unshift(nodes[i]);
  return way;
};

// The voyage through every island, north to south, as one flowing line. The owner, 30 Dec 2026: „á alltaf að vera
// fallega aflíðandi“, and later the same night that it still moved „pínu skart“ and could be „mýkri … náttúrulegri“.
// So the line is a natural cubic spline, like a draughtsman's flexible ruler bent through pins: it goes through the
// middle of every island, and its bend changes smoothly all the way, never breaking into a corner. Where it would
// touch words, it gets pins beside them, placed where the line keeps clear with its widest bends (owner, 30 Dec 2026,
// of tight bends: „helst líka bara að forðast svona harðar sveigjur“), and the whole line is bent again. Where words
// leave little sea (on a phone) it keeps closer to them, and then it may pass over an island it does not call at.
const TRIES = [[ROOM_VOYAGE, true], [ROOM_VOYAGE / 2, true], [ROOM_VOYAGE / 2, false], [3, false]];
const WIDE = 90; // px across: a bend this wide is wide enough; only sharper bends count against a line
const WANDER = 26; // px: the most the hand swings the line to one side between two islands

// The smoothest line through the points: a natural cubic spline over the square root of the distance between them
// (centripetal), so it does not loop or overshoot where points come close. One [c1, c2] Bézier pair per stretch.
const spline = (pts) => {
  const n = pts.length;
  const t = [0];
  for (let i = 1; i < n; i += 1) t.push(t[i - 1] + Math.max(1e-3, Math.sqrt(Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))));
  const h = t.slice(1).map((v, i) => v - t[i]);
  const slopes = [0, 1].map((a) => {
    // The bend (second derivative) at every point, nothing at the two ends, by one sweep down and one back up.
    const bend = new Array(n).fill(0);
    const [diag, rhs] = [[], []];
    for (let i = 1; i < n - 1; i += 1) {
      diag.push(2 * (h[i - 1] + h[i]));
      rhs.push(6 * ((pts[i + 1][a] - pts[i][a]) / h[i] - (pts[i][a] - pts[i - 1][a]) / h[i - 1]));
    }
    for (let i = 1; i < diag.length; i += 1) {
      const w = h[i] / diag[i - 1];
      diag[i] -= w * h[i];
      rhs[i] -= w * rhs[i - 1];
    }
    for (let i = diag.length - 1; i >= 0; i -= 1) bend[i + 1] = (rhs[i] - h[i + 1] * (i + 1 < diag.length ? bend[i + 2] : 0)) / diag[i];
    return h.map((hi, i) => {
      const run = (pts[i + 1][a] - pts[i][a]) / hi;
      return [run - (hi * (2 * bend[i] + bend[i + 1])) / 6, run + (hi * (bend[i] + 2 * bend[i + 1])) / 6];
    });
  });
  return h.map((hi, i) => [
    [pts[i][0] + (slopes[0][i][0] * hi) / 3, pts[i][1] + (slopes[1][i][0] * hi) / 3],
    [pts[i + 1][0] - (slopes[0][i][1] * hi) / 3, pts[i + 1][1] - (slopes[1][i][1] * hi) / 3],
  ]);
};

// A point on the curve from p0 to p1 at s (0 to 1): where it is, its way (not of unit length) and how sharply it bends
// there (1 / radius).
const onCurve = (p0, [c1, c2], p1, s) => {
  const u = 1 - s;
  const q = [0, 1].map((a) => u * u * u * p0[a] + 3 * u * u * s * c1[a] + 3 * u * s * s * c2[a] + s * s * s * p1[a]);
  const v = [0, 1].map((a) => 3 * u * u * (c1[a] - p0[a]) + 6 * u * s * (c2[a] - c1[a]) + 3 * s * s * (p1[a] - c2[a]));
  const w = [0, 1].map((a) => 6 * u * (c2[a] - 2 * c1[a] + p0[a]) + 6 * s * (p1[a] - 2 * c2[a] + c1[a]));
  const size = Math.hypot(v[0], v[1]);
  return { q, v, bend: size > 1e-6 ? Math.abs(v[0] * w[1] - v[1] * w[0]) / size ** 3 : 0 };
};

// Does the curve from p0 to p1 touch any of the blocks?
const touches = (p0, [c1, c2], p1, blocks) => {
  for (let k = 1; k < 40; k += 1) {
    const [s, u] = [k / 40, 1 - k / 40];
    const x = u * u * u * p0[0] + 3 * u * u * s * c1[0] + 3 * u * s * s * c2[0] + s * s * s * p1[0];
    const y = u * u * u * p0[1] + 3 * u * u * s * c1[1] + 3 * u * s * s * c2[1] + s * s * s * p1[1];
    if (blocks.some((b) => x > b.l && x < b.r && y > b.t && y < b.b)) return true;
  }
  return false;
};

// The sea is drawn again when the fonts and the names of the people arrive, often with nothing moved: then the voyage
// is not worked out again. A voyage is its path (d), points along it (along), which the ink is drawn from, and the
// deepest it has been so far (depths), which the ink follows.
let lastVoyage = { key: "", voyage: null };
const drawVoyage = (points, words, outlines, side) => {
  const key = JSON.stringify([points, words, outlines, side], (_, v) => (typeof v === "number" ? Math.round(v) : v));
  if (key !== lastVoyage.key) lastVoyage = { key, voyage: findVoyage(points, words, outlines, side) };
  return lastVoyage.voyage;
};
const findVoyage = (points, words, outlines, side) => {
  const page = [rect(-1e5, -1e5, side[0], 1e5), rect(side[1], -1e5, 1e5, 1e5)];
  // Each leg finds its way round blocks with room about them; the line is then checked against half that room, so the
  // smooth rounding of a corner on the way is not taken for touching. Where words leave little sea (on a phone) the
  // room is smaller, and at last the line may pass over an island it does not call at.
  const legs = points.slice(0, -1).map((from, i) => {
    const to = points[i + 1];
    const top = Math.min(from[1], to[1]) - 600;
    const bottom = Math.max(from[1], to[1]) + 600;
    const clear = (b) => !holds(b, from) && !holds(b, to);
    const off = (n) => outlines.filter((_, k) => k !== i && k !== i + 1).map((b) => grown(b, n));
    // Words that come right up to an island's middle are kept off without the extra sea.
    const around = (n) => words.filter(Boolean).map((b) => (clear(grown(b, n)) ? grown(b, n) : b));
    let leg = null;
    for (const [room, roundIslands] of TRIES) {
      const blocks = [...around(room), ...(roundIslands ? off(6) : [])].filter(clear);
      const keep = [...around(room / 2), ...(roundIslands ? off(3) : [])].filter(clear);
      const way = shortest(from, to, blocks.filter((b) => b.b > top && b.t < bottom), side);
      leg = { blocks, keep: [...keep, ...page], way: way || [from, to], room };
      if (way) break;
    }
    return leg;
  });
  // A point beside a corner the shortest way turns at, out from the words by out, if that keeps it on the page and as
  // far from all other words as the way itself keeps; else the corner itself.
  const beside = (c, leg, out) => {
    const b = leg.blocks.find((k) => (c[0] === k.l || c[0] === k.r) && (c[1] === k.t || c[1] === k.b));
    if (!b) return c;
    for (const n of [out, out / 2]) {
      const q = [c[0] + (c[0] === b.l ? -n : n), c[1] + (c[1] === b.t ? -n : n)];
      if (q[0] > side[0] && q[0] < side[1] && !leg.blocks.some((k) => holds(k, q))) return q;
    }
    return c;
  };
  // A point beside the middle of the straight way between two islands, amount to one side.
  const swing = (i, amount) => {
    const [a, b] = [points[i], points[i + 1]];
    const chord = Math.max(1, Math.hypot(b[0] - a[0], b[1] - a[1]));
    return [(a[0] + b[0]) / 2 - ((b[1] - a[1]) / chord) * amount, (a[1] + b[1]) / 2 + ((b[0] - a[0]) / chord) * amount];
  };
  // A hand does not draw the same line twice: between some islands the line swings a little to one side, more or less,
  // the same at every visit (owner, 30 Dec 2026: „stundum aðeins neðar eða ofar svo það sé ekki svona vélrænt“). How
  // far, in px, and to which side; nothing between islands close together, and between some others.
  const chance = (n) => { const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); };
  const wanderOf = (i) => {
    const chord = Math.hypot(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]);
    if (chord < 140 || chance(i) < 0.3) return 0;
    return (chance(i + 50) < 0.5 ? -1 : 1) * Math.min(WANDER, chord * 0.07) * (0.5 + chance(i + 100) / 2);
  };
  // Under the heart of an island the line is hidden, and its bends there do not count; at the island's edge, where
  // the sea shows between its capes, they do.
  const hidden = outlines.map((b) => {
    const [w, h] = [b.r - b.l, b.b - b.t];
    return rect(b.l + w / 5, b.t + h / 5, b.r - w / 5, b.b - h / 5);
  });
  // Each leg has its pins. At first most legs have one, beside the middle of the straight way: it holds the leg in place
  // while other legs get theirs, since the spline would otherwise swing a whole free leg about with every change near
  // it. A leg that touches words gets pins chosen to keep it off them with the widest bends; one that nothing chosen
  // keeps clear falls back on pins along the shortest way round, more at every level: at its corners and halfway along
  // each stretch, then at every quarter … The more pins, the closer the line keeps to that way.
  const start = (i) => (wanderOf(i) ? [swing(i, wanderOf(i))] : []);
  const chosen = legs.map((_, i) => start(i));
  const level = legs.map(() => 0);
  const tried = legs.map(() => 0); // how many times the leg has chosen its pins
  const pinsOf = (i) => {
    const leg = legs[i];
    if (!level[i]) return chosen[i];
    const parts = 2 ** level[i];
    const pins = [];
    for (let k = 0; k < leg.way.length - 1; k += 1) {
      const [a, b] = [leg.way[k], leg.way[k + 1]];
      if (k > 0) pins.push(a);
      for (let m = 1; m < parts; m += 1) pins.push([a[0] + ((b[0] - a[0]) * m) / parts, a[1] + ((b[1] - a[1]) * m) / parts]);
    }
    return pins;
  };
  const chainOf = () => points.flatMap((p, i) => (i === points.length - 1 ? [{ p, leg: i }] : [p, ...pinsOf(i)].map((q) => ({ p: q, leg: i }))));
  let chain = [];
  let curves = [];
  const bend = () => {
    chain = chainOf();
    curves = spline(chain.map((node) => node.p));
  };
  const stretches = (from, to) => chain.slice(0, -1).map((node, k) => k).filter((k) => chain[k].leg >= from && chain[k].leg <= to);
  const touching = (k) => touches(chain[k].p, curves[k], chain[k + 1].p, legs[chain[k].leg].keep);
  // How deep a stretch goes into the words it should keep off, summed over its points: the same points touches looks
  // at, so a stretch that goes nowhere into them does not touch them either.
  const depthIn = (k) => {
    let into = 0;
    for (let m = 1; m < 40; m += 1) {
      const { q } = onCurve(chain[k].p, curves[k], chain[k + 1].p, m / 40);
      for (const b of legs[chain[k].leg].keep) {
        const deep = Math.min(q[0] - b.l, b.r - q[0], q[1] - b.t, b.b - q[1]);
        if (deep > 0) into += deep;
      }
    }
    return into;
  };
  // How much more sharply than WIDE a leg bends where it can be seen: the square of the excess, along its length, so
  // that every tight bend counts. At an island's edge a bend counts half, under its heart not at all.
  const edges = outlines.map((b) => grown(b, 6));
  const sharpness = (i) => {
    let sum = 0;
    for (const k of stretches(i, i)) {
      for (let m = 1; m < 16; m += 1) {
        const at = onCurve(chain[k].p, curves[k], chain[k + 1].p, m / 16);
        const over = at.bend - 1 / WIDE;
        if (over <= 0 || hidden.some((b) => holds(b, at.q))) continue;
        sum += (edges.some((b) => holds(b, at.q)) ? 0.5 : 1) * over * over * Math.hypot(at.v[0], at.v[1]);
      }
    }
    return (sum / 16) * 1e4;
  };
  // What a leg may have: no pins, its first pin, a swing to either side, or pins beside the corners of the shortest way
  // round the words, further out each time. The one chosen keeps the leg and its neighbours clear, with their tightest
  // bend as wide as it can be.
  const choose = (i, first) => {
    const leg = legs[i];
    // A pin may stand anywhere the line itself may go: off the words by half the room, as the line is checked (so one
    // can stand in a narrow gap between two blocks of words, on a phone), and on the page.
    const free = (q) => !leg.keep.some((b) => holds(b, q));
    const options = [chosen[i], start(i), [], ...[-64, -40, -20, 20, 40, 64].map((n) => [swing(i, n)]).filter(([q]) => free(q))];
    const corners = leg.way.slice(1, -1);
    if (corners.length) {
      [10, 24, 44, 70].forEach((out) => options.push(corners.map((c) => beside(c, leg, leg.room + out))));
      // With one more pin halfway on to the island at either end, so the line can begin to turn before the corner (at
      // 820 px it leaves a narrow gap between two blocks of words and must turn at once to the island below).
      const [from, to] = [points[i], points[i + 1]];
      const midway = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      [10, 24].forEach((out) => {
        const pins = corners.map((c) => beside(c, leg, leg.room + out));
        options.push([midway(from, pins[0]), ...pins], [...pins, midway(pins[pins.length - 1], to)]);
      });
      // Where the way slips between two blocks of words (on a phone, between one island's words and the next one's
      // name), one pin in the middle of the gap lets the line pass in one sweep, without an elbow at each corner.
      const middle = [0, 1].map((a) => corners.reduce((sum, c) => sum + c[a], 0) / corners.length);
      if (free(middle)) options.push([middle]);
      corners.slice(1).forEach((c, k) => {
        const half = [(c[0] + corners[k][0]) / 2, (c[1] + corners[k][1]) / 2];
        if (free(half)) options.push([...corners.slice(0, k).map((q) => beside(q, leg, leg.room + 10)), half, ...corners.slice(k + 2).map((q) => beside(q, leg, leg.room + 10))]);
      });
      options.push(corners.map((c) => [(c[0] + middle[0]) / 2, (c[1] + middle[1]) / 2]).filter(free));
    }
    // How far into the words the leg goes, then how much further its neighbours go than they did, then how sharply
    // the three bend: the less of each, the better, in that order. A leg must keep clear itself; a neighbour pushed onto
    // words chooses again when its turn comes.
    const near = [i - 1, i, i + 1].filter((n) => n >= 0 && n < legs.length);
    const others = () => near.filter((n) => n !== i).reduce((sum, n) => sum + stretches(n, n).reduce((s, k) => s + depthIn(k), 0), 0);
    const before = others();
    const cost = (pins) => {
      chosen[i] = pins;
      bend();
      const into = stretches(i, i).reduce((s, k) => s + depthIn(k), 0);
      const more = Math.max(0, others() - before - 0.01);
      return { into, value: (into ? 1e6 + into * 100 : 0) + (more ? 1e4 + more * 10 : 0) + near.reduce((sum, n) => sum + sharpness(n), 0) };
    };
    let best = null;
    for (const pins of options) {
      const option = { pins, ...cost(pins) };
      if (!best || option.value < best.value - 0.5) best = option;
    }
    // Then the pins are moved a little at a time, each way, while that does better, in ever smaller steps.
    for (let step = first; step >= 2 && best.pins.length; step /= 2) {
      for (let better = true, turns = 0; better && turns < 30; turns += 1) {
        better = false;
        for (let m = 0; m < best.pins.length * 4; m += 1) {
          const pins = best.pins.map((q) => [...q]);
          pins[m >> 2][(m >> 1) & 1] += m & 1 ? step : -step;
          const option = { pins, ...cost(pins) };
          if (option.value < best.value - 0.25) {
            best = option;
            better = true;
          }
        }
      }
    }
    chosen[i] = best.pins;
    bend();
    return !best.into;
  };
  // Last, a leg that never touched words lets go of its first pin, which pinned it to the straight way and could pull
  // a bowed leg straight, with an elbow at its end. Then it gets the hand's swing: beside the middle of the line as it
  // now bends there, so the swing only bows it a little more or less. Each change stays only where the line keeps
  // clear of the words and gets no bend sharper than it had; the swing, else half of it, else none, else the first pin.
  const wander = (i) => {
    if (level[i] || tried[i] || !chosen[i].length) return;
    const kept = chosen[i];
    const near = [i - 1, i, i + 1].filter((n) => n >= 0 && n < legs.length);
    const sharp = () => near.reduce((sum, n) => sum + sharpness(n), 0);
    const before = sharp();
    const fine = () => sharp() <= before + 0.05 && !stretches(near[0], near[near.length - 1]).some(touching);
    chosen[i] = [];
    bend();
    if (!fine()) {
      chosen[i] = kept;
      bend();
      return;
    }
    const [k] = stretches(i, i);
    const { q, v } = onCurve(chain[k].p, curves[k], chain[k + 1].p, 0.5);
    const size = Math.max(1e-6, Math.hypot(v[0], v[1]));
    for (const part of [1, 0.5]) {
      chosen[i] = [[q[0] - (v[1] / size) * wanderOf(i) * part, q[1] + (v[0] / size) * wanderOf(i) * part]];
      bend();
      if (fine()) return;
    }
    chosen[i] = [];
    bend();
  };
  // First keep off the words, then widen the tightest bends that are left, then make sure again. A leg that touches
  // words chooses its pins, and chooses again if a neighbour's pins later push it back onto them (on a phone, where it
  // slips through a narrow gap between words); only after three tries does it fall back on the shortest way round.
  const keepOff = () => {
    for (let round = 0; round < 60; round += 1) {
      const j = chain.slice(0, -1).findIndex((_, k) => touching(k));
      if (j < 0) return;
      const i = chain[j].leg;
      if (!level[i] && tried[i] < 3) {
        tried[i] += 1;
        if (choose(i, 16)) continue;
      }
      if (level[i] < 4) level[i] += 1;
      else legs[i].keep = []; // nothing helped: this leg may not keep clear (there is always a line)
      bend();
    }
  };
  bend();
  keepOff();
  legs.forEach((_, i) => {
    if (level[i] || tried[i] || sharpness(i) < 1) return;
    tried[i] += 1;
    choose(i, 8);
  });
  keepOff();
  // Pins chosen early were chosen beside legs that had not got theirs yet: the legs that still bend hard choose again,
  // the hardest first, now that their neighbours are settled.
  legs.map((_, i) => [sharpness(i), i]).filter(([hard, i]) => hard >= 1 && !level[i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => {
    if (sharpness(i) >= 1) choose(i, 8);
  });
  keepOff();
  legs.forEach((_, i) => wander(i));
  const pair = (p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
  const d = chain.slice(1).reduce((all, node, j) => `${all} C${pair(curves[j][0])} ${pair(curves[j][1])} ${pair(node.p)}`, `M${pair(chain[0].p)}`);
  // Points along the line every 3 px or so, each with its way (a unit vector) and how far the line has come. The ink is
  // drawn from them, and follows the deepest the line has been so far (depths).
  const along = [];
  chain.slice(1).forEach((node, j) => {
    const [p0, [c1, c2], p1] = [chain[j].p, curves[j], node.p];
    const rough = Math.hypot(c1[0] - p0[0], c1[1] - p0[1]) + Math.hypot(c2[0] - c1[0], c2[1] - c1[1]) + Math.hypot(p1[0] - c2[0], p1[1] - c2[1]);
    const n = Math.max(8, Math.ceil(rough / 3));
    for (let k = j ? 1 : 0; k <= n; k += 1) {
      const { q, v } = onCurve(p0, [c1, c2], p1, k / n);
      const before = along[along.length - 1];
      const size = Math.hypot(v[0], v[1]);
      const way = size > 1e-6 ? [v[0] / size, v[1] / size] : before ? [before[2], before[3]] : [0, 1];
      const gone = before ? before[4] + Math.hypot(q[0] - before[0], q[1] - before[1]) : 0;
      along.push([q[0], q[1], way[0], way[1], gone]);
    }
  });
  let deepest = -Infinity;
  const depths = along.map(([, y, , , gone]) => [gone, (deepest = Math.max(deepest, y))]);
  return { d, along, depths };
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
  settle();
  const box = sea.getBoundingClientRect();
  routes.setAttribute("viewBox", `0 0 ${box.width} ${box.height}`);
  routes.innerHTML = "";

  const stops = [...stopsList.querySelectorAll(".stop")];
  const points = stops.map((stop) => middleOf(stop, box));
  const words = stops.map((stop) => wordsOf(stop, box));

  let low = Infinity;
  marks = stops.map((stop, i) => {
    low = Math.min(low, latOf(islands.find((island) => island.id === stop.dataset.id)));
    return [points[i][1], low];
  });

  // Parallels across the sea, at their place among the islands. The name stands at the right edge, or at the left
  // where an island's words are in the way; with words on both sides the parallel goes without its name there.
  LATITUDES.forEach((lat) => {
    const y = yForLat(lat);
    if (y === null) return;
    el("line", { class: "parallel", x1: 0, x2: box.width, y1: y, y2: y }, routes);
    const label = el("text", { class: "parallel__label", x: box.width - 12, y: y - 8, "text-anchor": "end" }, routes);
    label.textContent = lat === 0 ? T.equator : formatLat(lat);
    const free = () => {
      const b = label.getBBox();
      return !words.some((w) => w && meets(rect(b.x, b.y, b.x + b.width, b.y + b.height), w, 6));
    };
    if (free()) return;
    label.setAttribute("x", 12);
    label.setAttribute("text-anchor", "start");
    if (!free()) label.remove();
  });

  // The voyage through every island, north to south, round the words: dotted ahead, inked behind.
  const outlines = stops.map((stop, i) => moved(outlineOf(stop), ...points[i]));
  const voyage = drawVoyage(points, words, outlines, [4 - box.left, document.documentElement.clientWidth - box.left - 4]);
  el("path", { class: "voyage", d: voyage.d }, routes);
  trail = el("path", { class: "trail" }, routes);
  fresh = el("path", { class: "trail" }, routes);
  penOf(voyage.along);
  depths = voyage.depths;
  evenOut(box.height);
  inked = null;
  onScroll();
};

// The ink follows the reader: its tip is where the voyage first goes deeper than the eye line, so it is always where
// the reader is, however wide the line swings. Where the line runs across the sea rather than down it, that would
// send the tip racing, so the ink is evened out over a screen of reading and the tip has a top
// speed: it sets off and comes to rest softly, and never darts (owner, 30 Dec 2026: the line moved „pínu skart eða
// ört“, and then „ég verð bara stressaður að sjá hana fara um“).
const EVEN = 0.5; // screen heights of reading on each side that the ink is evened out over
const SETTLE = 700; // ms for the tip to come most of the way, when it is not at its top speed
const TOP = 0.8; // the tip's top speed, in screen heights a second
const PUSH = 1; // how fast it gathers or loses speed, in screen heights a second, per second
const STEP = 4; // px of depth between the evened-out samples
let depths = [];
let evened = [];
let inked = null;
let aim = 0;
let speed = 0;
let gliding = 0;
let glidedAt = 0;

const inkFor = (depth) => {
  if (!depths.length || depth >= depths[depths.length - 1][1]) return length;
  if (depth < depths[0][1]) return 0;
  let [lo, hi] = [0, depths.length - 1];
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (depths[mid][1] > depth) hi = mid;
    else lo = mid;
  }
  const [[l0, y0], [l1, y1]] = [depths[lo], depths[hi]];
  return l0 + ((depth - y0) / (y1 - y0)) * (l1 - l0);
};
// The mean ink over the reading on either side of each depth. The stretch narrows at the top and bottom of the sea,
// so the ink is still nothing at the start and all of it at the end.
const evenOut = (height) => {
  const n = Math.max(1, Math.ceil(height / STEP));
  const sums = [0];
  for (let i = 0; i <= n; i += 1) sums.push(sums[i] + inkFor(Math.min(height, i * STEP)));
  const reach = Math.round((EVEN * window.innerHeight) / STEP);
  evened = [];
  for (let i = 0; i <= n; i += 1) {
    const r = Math.min(reach, i, n - i);
    evened.push((sums[i + r + 1] - sums[i - r]) / (2 * r + 1));
  }
};
const evenFor = (depth) => {
  if (!evened.length) return inkFor(depth);
  const at = Math.max(0, Math.min(evened.length - 1, depth / STEP));
  const i = Math.min(evened.length - 2, Math.floor(at));
  if (i < 0) return evened[0];
  return evened[i] + (at - i) * (evened[i + 1] - evened[i]);
};

// The ink is drawn as a pen line, not a stroke of even width: broad where the line goes across the pen's slanted nib
// and narrow where it goes along it, a little uneven, coming in and out thin at the two ends, and wet at the nib while
// the pen moves (owner, 30 Dec 2026: „meira eins og blek eins og það sé verið að teikna hana inn“). The ink is a shape,
// the two sides of the line: the dry ink is drawn again only when the nib has gone a stretch on, and the ink near the
// nib, which overlaps it a little, every frame. It grows broad and narrow only with the way the pen moves, never
// thinner just because the line bends (owner, 30 Dec 2026: „höldum minnkun og stækkun við náttúrulegri hreyfingu“).
const NIB = 0.52; // the slant of the nib, in radians (30° up to the right): lines down to the right are broadest
const THIN = 1.4; // px: the line along the nib
const BROAD = 2.8; // px more for the line across the nib
const ENDS = 40; // px over which the line comes in and goes out thin
const WET = 16; // px of fresh ink behind the nib, broader while the pen moves
const POOL = 0.45; // how much broader the ink is at the nib
const DRY = 350; // ms for the ink at the nib to dry when the pen stops
const STRETCH = 48; // px the nib goes on before the dry ink is drawn again
let pen = []; // per point: x, y, the way across (unit), width, how far along
let forth = []; // the one side of the line, point by point, as path text
let back = []; // the other side, from the end back to the start
let wet = 0;
let dryTo = -1; // the last point of the dry ink

// Smooth noise between 0 and 1, the same for the same g, so the line is uneven but never flickers.
const grain = (g) => {
  const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  const i = Math.floor(g);
  const f = g - i;
  const s = f * f * (3 - 2 * f);
  return hash(i) * (1 - s) + hash(i + 1) * s;
};
const at = (x, y) => `${x.toFixed(1)} ${y.toFixed(1)}`;
const penOf = (along) => {
  length = along.length ? along[along.length - 1][4] : 0;
  pen = along.map(([x, y, tx, ty, gone]) => {
    const across = Math.abs(tx * Math.sin(NIB) + ty * Math.cos(NIB));
    const uneven = 1 + 0.24 * (grain(gone / 47) - 0.5) + 0.1 * (grain(gone / 6 + 99) - 0.5);
    const end = Math.min(1, Math.min(gone, length - gone) / ENDS);
    return [x, y, -ty, tx, (THIN + BROAD * across) * uneven * (0.45 + 0.55 * end * (2 - end)), gone];
  });
  forth = pen.map(([x, y, nx, ny, w]) => at(x + (nx * w) / 2, y + (ny * w) / 2));
  back = pen.map(([x, y, nx, ny, w]) => at(x - (nx * w) / 2, y - (ny * w) / 2)).reverse();
  dryTo = -1;
};
// The first point at least g along the line.
const penAt = (g) => {
  let [lo, hi] = [0, pen.length - 1];
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (pen[mid][5] < g) lo = mid + 1;
    else hi = mid;
  }
  return lo;
};
const paint = () => {
  const n = pen.length;
  if (n < 2 || inked <= 0) {
    trail.setAttribute("d", "");
    fresh.setAttribute("d", "");
    dryTo = -1;
    return;
  }
  const tip = Math.min(inked, length);
  const i = Math.max(1, penAt(tip));
  const [a, b] = [pen[i - 1], pen[i]];
  const k = b[5] > a[5] ? Math.max(0, Math.min(1, (tip - a[5]) / (b[5] - a[5]))) : 1;
  const nib = a.map((v, m) => v + (b[m] - v) * k);
  const r0 = (pen[0][4] / 2).toFixed(1);
  const dry = Math.min(i - 1, penAt(Math.floor((tip - WET) / STRETCH) * STRETCH));
  if (dry !== dryTo) {
    dryTo = dry;
    trail.setAttribute("d", dry < 2 ? "" : `M${forth.slice(0, dry + 1).join(" L")} L${back.slice(n - 1 - dry).join(" L")} A${r0} ${r0} 0 0 0 ${forth[0]}Z`);
  }
  const from = dry < 2 ? 0 : dry - 1;
  const width = (p) => p[4] * (1 + POOL * wet * Math.max(0, 1 - (tip - p[5]) / WET) ** 2);
  const side = (p, s) => at(p[0] + (s * p[2] * width(p)) / 2, p[1] + (s * p[3] * width(p)) / 2);
  const near = [...pen.slice(from, i), nib];
  const there = near.map((p) => side(p, 1));
  const home = near.map((p) => side(p, -1)).reverse();
  const r = (width(nib) / 2).toFixed(1);
  const start = from ? "" : ` A${r0} ${r0} 0 0 0 ${there[0]}`;
  fresh.setAttribute("d", `M${there.join(" L")} A${r} ${r} 0 0 0 ${home[0]} L${home.join(" L")}${start}Z`);
};
const glide = (now) => {
  const dt = Math.min(0.1, Math.max(0, now - glidedAt) / 1000);
  glidedAt = now;
  const screen = window.innerHeight;
  const gap = aim - inked;
  const far = Math.abs(gap);
  const want = Math.sign(gap) * Math.min(TOP * screen, far / (SETTLE / 1000), Math.sqrt(2 * PUSH * screen * far));
  const most = PUSH * screen * dt;
  speed += Math.max(-most, Math.min(most, want - speed));
  const next = inked + speed * dt;
  if (far < 0.5 || (aim - next) * gap <= 0) {
    inked = aim;
    speed = 0;
  } else inked = next;
  wet += ((Math.abs(speed) > 20 ? 1 : 0) - wet) * (1 - Math.exp((-dt * 1000) / DRY));
  if (inked === aim && wet < 0.02) wet = 0;
  paint();
  gliding = inked === aim && !wet ? 0 : requestAnimationFrame(glide);
};

const onScroll = () => {
  if (!trail) return;
  const box = sea.getBoundingClientRect();
  const eye = window.innerHeight * 0.55;
  const depth = Math.max(0, Math.min(box.height, eye - box.top));
  aim = still.matches ? length : evenFor(depth);
  if (inked === null || still.matches) {
    inked = aim;
    speed = 0;
    wet = 0;
    paint();
  } else if (!gliding && inked !== aim) {
    glidedAt = performance.now();
    gliding = requestAnimationFrame(glide);
  }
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
  fetch("/data/shapes.json?v=7").then((r) => r.json())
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
