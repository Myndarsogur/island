// An island's own page: the people who make comics there, their own words and their work.
// The page itself (tools/build.py, tools/eyja.html) has the island, its partners and its neighbours; the people
// come from the Island Comics database (thjonn/, GET /v1/folk), so a new person shows up without a new build.
// Each introduction is the author's own words; the reader sees it in the page's language, with the original
// one click away. Runs after app.js and uses its S, T, WORKER, html and fillText.
const ISLE = document.body.dataset.island;
const peopleList = document.querySelector("[data-people]");
const openCard = document.querySelector("[data-people-open]");
const sheet = document.querySelector("[data-sheet]");
const sheetName = sheet.querySelector("[data-sheet-name]");
const sheetBody = sheet.querySelector("[data-sheet-body]");

// Text in the page's language, else English, else whatever there is.
const inLang = (texts) => (texts && (texts[S.lang] ?? texts.en ?? Object.values(texts)[0])) || "";
// The language an introduction is shown in: the reader's, else English, else the one the author wrote it in.
const shownLang = (p) => [S.lang, "en", p.frummal].find((lang) => p.kynning[lang]);
const languageName = (code) => {
  try {
    return new Intl.DisplayNames([S.lang, "en"], { type: "language" }).of(code) || code;
  } catch {
    return code;
  }
};
const roleLine = (p) => [...p.hlutverk.map((role) => T[`role_${role}`] || role), p.stadur].filter(Boolean).join(" · ");
const picture = (m, attrs = {}) => html("img", {
  src: WORKER + m.slod, alt: inLang(m.lysing), decoding: "async",
  ...(m.breidd && m.haed ? { width: m.breidd, height: m.haed } : {}), ...attrs
});

// --- the people ---------------------------------------------------------------------------------------------
// The work is the face of the card, large. Someone with no pictures here yet has their own words as the face.

const card = (p) => {
  const lang = shownLang(p);
  const words = p.kynning[lang];
  const open = html("button", { class: "person__open", type: "button", "aria-haspopup": "dialog" });
  open.append(p.mynd ? picture(p.mynd, { class: "person__work" }) : html("span", { class: "person__quote", lang }, html("q", { text: words })));
  const body = html("span", { class: "person__body" },
    html("span", { class: "person__name", text: p.nafn }),
    html("span", { class: "person__role", text: roleLine(p) }));
  if (p.mynd) body.append(html("span", { class: "person__words", lang, text: words }));
  body.append(html("span", { class: "person__more", text: T.isle_more }));
  open.append(body);
  open.addEventListener("click", () => show(p));
  return html("li", { class: "person" }, open);
};

// A work: its title as it is called (a link, if it has one), and a line about it in the reader's language.
const work = (v) => {
  const title = v.titill ? html("b", {}, v.slod ? html("a", { href: v.slod, rel: "noopener", text: v.titill }) : v.titill) : null;
  const about = inLang(v.lysing);
  const caption = [title, about && html("span", { text: about })].filter(Boolean);
  if (v.mynd) return html("li", {}, html("figure", {}, picture(v.mynd, { loading: "lazy" }), html("figcaption", {}, ...caption)));
  return html("li", { class: "works__text" }, ...caption);
};

// The author's sheet: their words, the original a click away, their links and their work, one under another.
const show = (p) => {
  const lang = shownLang(p);
  sheetName.textContent = p.nafn;
  const words = html("p", { class: "sheet__words", lang, text: p.kynning[lang] });
  const parts = [html("p", { class: "sheet__role", text: roleLine(p) }), words];
  if (lang !== p.frummal && p.kynning[p.frummal]) {
    let original = false;
    const toggle = html("button", { class: "sheet__toggle", type: "button", text: T.isle_original });
    toggle.addEventListener("click", () => {
      original = !original;
      const now = original ? p.frummal : lang;
      words.lang = now;
      words.textContent = p.kynning[now];
      toggle.textContent = original ? T.isle_translation : T.isle_original;
    });
    parts.push(html("p", { class: "sheet__lang" }, html("span", { text: fillText(T.isle_lang, { lang: languageName(p.frummal) }) }), toggle));
  }
  if (p.tenglar.length) {
    parts.push(html("ul", { class: "sheet__links" }, ...p.tenglar.map((l) => html("li", {}, html("a", { href: l.slod, rel: "noopener", text: l.heiti })))));
  }
  if (p.verk.length) parts.push(html("ul", { class: "works" }, ...p.verk.map(work)));
  sheetBody.replaceChildren(...parts);
  sheet.showModal();
  sheet.scrollTop = 0;
  // The address of the sheet, so a link can open it (/azores/#ana-silva).
  history.replaceState(null, "", `#${p.id}`);
};

const hide = () => sheet.close();
sheet.querySelector("[data-sheet-close]").addEventListener("click", hide);
sheet.addEventListener("click", (event) => { if (event.target === sheet) hide(); });
sheet.addEventListener("close", () => history.replaceState(null, "", location.pathname + location.search));

// Neighbours across the sea: their people first, then their partners (already on the page).
const drawNeighbours = (folk) => {
  document.querySelectorAll("[data-near]").forEach((list) => {
    const here = folk.filter((p) => p.eyja === list.dataset.near);
    list.prepend(...here.map((p) => html("li", { class: "near__card" },
      html("span", { class: "near__name", text: p.nafn }),
      html("span", { class: "near__role", text: roleLine(p) }))));
  });
};

fetch(`${WORKER}/v1/folk`).then((r) => {
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}).then(({ folk }) => {
  const here = folk.filter((p) => p.eyja === ISLE);
  here.forEach((p) => peopleList.insertBefore(card(p), openCard));
  drawNeighbours(folk);
  const wanted = decodeURIComponent(location.hash.slice(1));
  const asked = here.find((p) => p.id === wanted);
  if (asked) show(asked);
}).catch(() => {
  document.querySelector("[data-people-error]").hidden = false;
});
