#!/usr/bin/env python3
"""Smíðar síðurnar á öllum tungumálum úr tools/sida.html og i18n/<mál>.json.

    python3 tools/build.py            birt mál: index.html (enska) og <mál>/index.html
    python3 tools/build.py --drog     líka óbirt mál í _drog/<mál>/ (git hunsar möppuna)

Verkefnasíður (t.d. /1627/, /fr/1627/, /is/1627/) smíðast úr tools/verkefni.html og
i18n/<verkefni>/<mál>.json. Strengir aðalsíðunnar á sama máli fylla það sem verkefnið tilgreinir ekki
(glugginn, villurnar); mál sem aðalsíðan hefur ekki (franska) þarf að hafa alla strengina sjálft.

Mál fer í loftið þegar "birt" er true í skránni hans; það gerist aðeins eftir yfirlestur
einhvers sem hefur málið að móðurmáli. Óbirt mál sjást hvorki í málavalinu né í hreflang.

Eyjusíður (/azores/, /is/azores/ …) smíðast úr tools/eyja.html fyrir hverja eyju með samstarfsaðila
(status "home" í data/islands.json), á öllum birtum málum. Hafið vísar á þær ("Go ashore"). Fólkið á eyjunni
kemur úr gagnagrunni Island Comics (thjonn/, /v1/folk) og eyja.js setur það á síðuna; hér er það sem breytist
sjaldan: útlínan, breiddargráðan, texti eyjunnar, samstarfsaðilarnir og nágrannaeyjarnar.

sitemap.xml (vefkort fyrir leitarvélar, robots.txt vísar á það) telur upp allar birtu síðurnar og smíðast
hér úr sama lista, svo nýjar eyjur, mál og verkefnasíður fara sjálfkrafa inn. Drög fara aldrei inn.

Í textunum: {myndarsogur}, {arctic}, {email}, {ne} og {osm} verða tenglar, {link:Texti} opnar
innsendingargluggann. {n}, {home}, {name}, {address} o.s.frv. fyllir app.js inn í vafranum.
"""
import html
import json
import re
import sys
from pathlib import Path

ROT = Path(__file__).resolve().parent.parent
SLOD = "https://islandcomics.org"
NETFANG = "myndarsogur@gmail.com"
ROD = ["en", "is", "da", "fo", "kl", "ga", "pt", "es"]  # frá norðri til suðurs, enska fyrst
VERKEFNI = ["1627"]
VROD = ["en", "fr", "is"]  # röð málanna á verkefnasíðunum

TENGLAR = {
    "myndarsogur": ("https://myndarsogur.is/", "Myndarsögur"),
    "arctic": ("https://arcticcomics.org/", "The Arctic Comics Journal"),
    "ne": ("https://www.naturalearthdata.com/", "Natural Earth"),
    "osm": ("https://www.openstreetmap.org/copyright", "© OpenStreetMap contributors"),
}
# Mál heimafólks í heitum eyjanna (sama og LOCAL_LANG í app.js).
LOCAL_LANG = {"greenland": "kl", "iceland": "is", "faroe": "fo", "achill": "ga", "aran": "ga", "azores": "pt",
              "canary": "es", "sao-tome": "pt"}
# Þessi fylla app.js inn í vafranum; þau mega ekki standa eftir í HTML.
VAFRI = {"n", "home", "connected", "open", "name", "address"}


def rikur(texti):
    """Texti með tenglum: allt annað er HTML-varið."""
    ut = html.escape(texti, quote=False)

    def skipta(m):
        lykill = m.group(1)
        if lykill.startswith("link:"):
            return f'<a data-send-open href="mailto:{NETFANG}">{lykill[5:]}</a>'
        if lykill == "email":
            return f'<a href="mailto:{NETFANG}">{NETFANG}</a>'
        if lykill in TENGLAR:
            href, heiti = TENGLAR[lykill]
            return f'<a href="{href}">{html.escape(heiti)}</a>'
        raise SystemExit(f"Óþekkt {{{lykill}}} í texta: {texti!r}")

    return re.sub(r"\{([a-z]+(?::[^}]+)?)\}", skipta, ut)


def lesa():
    mal = {}
    for skra in sorted((ROT / "i18n").glob("*.json")):
        d = json.loads(skra.read_text(encoding="utf-8"))
        assert d["lang"] == skra.stem, skra
        mal[d["lang"]] = d
    en = mal["en"]
    for k, d in mal.items():
        vantar = set(en["t"]) - set(d["t"]) - {"write_island"}
        if vantar:
            raise SystemExit(f"{k}: vantar {sorted(vantar)}")
        if set(d["islands"]) != set(en["islands"]):
            raise SystemExit(f"{k}: eyjurnar passa ekki við ensku")
    return dict(sorted(mal.items(), key=lambda kv: ROD.index(kv[0]) if kv[0] in ROD else 99))


def smida(d, birt, drog):
    sidan = (ROT / "tools" / "sida.html").read_text(encoding="utf-8")
    t = d["t"]
    canonical = SLOD + d["path"]
    alternates = "\n".join(
        f'    <link rel="alternate" hreflang="{m["lang"]}" href="{SLOD}{m["path"]}" />' for m in birt
    ) + f'\n    <link rel="alternate" hreflang="x-default" href="{SLOD}/" />'
    if drog:
        alternates = '    <meta name="robots" content="noindex" />'
    # Drög sjá sjálf sig í málavalinu (til yfirlestrar); birtu síðurnar sjá aðeins birt mál.
    malaval = "\n".join(
        f'          <li><a href="{m["path"] if m.get("birt") else "/_drog/" + m["lang"] + "/"}" hreflang="{m["lang"]}" lang="{m["lang"]}"'
        + (' aria-current="page"' if m["lang"] == d["lang"] else "")
        + f'>{html.escape(m["name"])}</a></li>'
        for m in (birt + [d] if drog else birt)
    )
    switcher = (
        f'      <nav class="langs wrap" aria-label="{html.escape(t["lang_label"])}">\n'
        f'        <ul>\n{malaval}\n        </ul>\n      </nav>'
    )
    draft = f'    <p class="draft">{rikur(t["draft_note"])}</p>' if drog and "draft_note" in t else ""
    # Það sem app.js þarf: strengir og heiti eyjanna. </ er varið svo JSON loki ekki script-taginu.
    vafri = {"lang": d["lang"], "path": d["path"] if not drog else "/", "email": NETFANG, "t": t, "islands": d["islands"]}
    strings = json.dumps(vafri, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")

    def fylla(m):
        lykill = m.group(1)
        if lykill == "@lang":
            return d["lang"]
        if lykill == "@canonical":
            return canonical
        if lykill == "@alternates":
            return alternates
        if lykill == "@switcher":
            return switcher
        if lykill == "@draft":
            return draft
        if lykill == "@strings":
            return strings
        if lykill == "@project":
            return verkefnis_slod(d["lang"])
        if lykill in ("title", "description"):
            return html.escape(t[lykill], quote=True)
        return rikur(t[lykill])

    ut = re.sub(r"\{\{(@?[a-z0-9_]+)\}\}", fylla, sidan)
    eftir = set(re.findall(r"\{([a-z]+)\}", re.sub(r"<script.*?</script>", "", ut, flags=re.S))) & VAFRI
    if eftir:
        raise SystemExit(f"{d['lang']}: {sorted(eftir)} stendur eftir í HTML")
    return ut


def lesa_verkefni(v):
    sidur = []
    for skra in sorted((ROT / "i18n" / v).glob("*.json")):
        d = json.loads(skra.read_text(encoding="utf-8"))
        assert d["lang"] == skra.stem, skra
        sidur.append(d)
    return sorted(sidur, key=lambda d: VROD.index(d["lang"]) if d["lang"] in VROD else 99)


def verkefnis_slod(lang, v="1627"):
    """Hlekkurinn á verkefnið af aðalsíðunni: á sama máli ef síðan er til, annars sú enska."""
    sidur = {d["lang"]: d["path"] for d in lesa_verkefni(v)}
    return sidur.get(lang, sidur["en"])


def smida_verkefni(v, d, sidur, mal):
    sidan = (ROT / "tools" / "verkefni.html").read_text(encoding="utf-8")
    t = {**mal[d["lang"]]["t"], **d["t"]} if d["lang"] in mal else dict(d["t"])
    canonical = SLOD + d["path"]
    alternates = "\n".join(
        f'    <link rel="alternate" hreflang="{m["lang"]}" href="{SLOD}{m["path"]}" />' for m in sidur
    ) + f'\n    <link rel="alternate" hreflang="x-default" href="{SLOD}{sidur[0]["path"]}" />'
    malaval = "\n".join(
        f'          <li><a href="{m["path"]}" hreflang="{m["lang"]}" lang="{m["lang"]}"'
        + (' aria-current="page"' if m["lang"] == d["lang"] else "")
        + f'>{html.escape(m["name"])}</a></li>'
        for m in sidur
    )
    switcher = (
        f'      <nav class="langs wrap" aria-label="{html.escape(t["lang_label"])}">\n'
        f'        <ul>\n{malaval}\n        </ul>\n      </nav>'
    )
    def mal_slodar(href):
        """Á hvaða máli síðan á myndarsogur.is er: /en/ og /fr/ hafa sitt, allt annað er íslenska."""
        return next((m for m in ("en", "fr") if f"/{m}/" in href), "is")

    tenglar = "\n".join(
        f'              <li><a href="{html.escape(href, quote=True)}" hreflang="{mal_slodar(href)}">{html.escape(texti)}</a></li>'
        for texti, href in d["links"]
    )
    vafri = {"lang": d["lang"], "email": NETFANG, "t": t, "islands": {}}
    strings = json.dumps(vafri, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    fast = {"@lang": d["lang"], "@canonical": canonical, "@alternates": alternates, "@switcher": switcher,
            "@strings": strings, "@project": v, "@home": d["home"], "@accounts": html.escape(d["accounts"], quote=True),
            "@links": tenglar}

    def fylla(m):
        lykill = m.group(1)
        if lykill in fast:
            return fast[lykill]
        if lykill not in t:
            raise SystemExit(f"{v}/{d['lang']}: vantar {lykill}")
        if lykill in ("title", "description", "p_title"):
            return html.escape(t[lykill], quote=True)
        return rikur(t[lykill])

    return re.sub(r"\{\{(@?[a-z0-9_]+)\}\}", fylla, sidan)


# --- eyjusíðurnar ---------------------------------------------------------------------------------------------

def lesa_eyjur():
    eyjur = json.loads((ROT / "data" / "islands.json").read_text(encoding="utf-8"))
    utlinur = json.loads((ROT / "data" / "shapes.json").read_text(encoding="utf-8"))
    return eyjur, utlinur


def med_sidu(eyjur):
    """Eyjurnar sem fá síðu: þær sem hafa samstarfsaðila, í röð hafsins frá norðri."""
    return [e for e in eyjur if e["status"] == "home"]


def eyju_slod(d, eid):
    return f'{d["path"]}{eid}/'


def breidd(lat):
    n = round(abs(lat))
    return "0°" if n == 0 else f'{n}°{"N" if lat > 0 else "S"}'


def samstarf(e):
    p = e.get("partner") or []
    return p if isinstance(p, list) else [p]


def heiti_samstarfs(p, lang):
    return p["name"] if isinstance(p["name"], str) else p["name"].get(lang, p["name"]["en"])


def med_samstarfi(texti, e, lang, tenglar=True):
    """Texti eyjunnar: {partner}, {partner2} … og {partner:orð} verða hlekkir (eða bara heitin, tenglar=False)."""
    adilar = samstarf(e)
    texti = html.escape(texti, quote=False) if tenglar else texti

    def skipta(m):
        n = 0 if m.group(1) == "partner" else int(m.group(1)[7:]) - 1
        p = adilar[n]
        ord = m.group(2)
        if not tenglar:
            return ord or heiti_samstarfs(p, lang)
        return f'<a href="{html.escape(p["url"], quote=True)}" rel="noopener">{ord or html.escape(heiti_samstarfs(p, lang))}</a>'

    return re.sub(r"\{(partner\d*)(?::([^}]*))?\}", skipta, texti)


def tegund(p, t):
    return " · ".join(x for x in (t.get(f'kind_{p.get("kind")}'), p.get("place")) if x)


def smida_eyju(d, e, birt, eyjur, utlinur):
    sidan = (ROT / "tools" / "eyja.html").read_text(encoding="utf-8")
    t, lang, eid = d["t"], d["lang"], e["id"]
    ord_ = d["islands"][eid]
    nafn = ord_["name"]
    canonical = SLOD + eyju_slod(d, eid)
    alternates = "\n".join(
        f'    <link rel="alternate" hreflang="{m["lang"]}" href="{SLOD}{eyju_slod(m, eid)}" />' for m in birt
    ) + f'\n    <link rel="alternate" hreflang="x-default" href="{SLOD}/{eid}/" />'
    malaval = "\n".join(
        f'          <li><a href="{eyju_slod(m, eid)}" hreflang="{m["lang"]}" lang="{m["lang"]}"'
        + (' aria-current="page"' if m["lang"] == lang else "")
        + f'>{html.escape(m["name"])}</a></li>'
        for m in birt
    )
    switcher = (
        f'      <nav class="langs wrap" aria-label="{html.escape(t["lang_label"])}">\n'
        f'        <ul>\n{malaval}\n        </ul>\n      </nav>'
    )
    utlina = utlinur.get(eid)
    lögun = (
        f'<svg class="isle-hero__shape" viewBox="{utlina["viewBox"]}" aria-hidden="true" focusable="false">'
        f'<path d="{utlina["d"]}" vector-effect="non-scaling-stroke" /></svg>'
    ) if utlina else ""
    lat = breidd(utlina["centre"][1]) if utlina else ""
    heima = e.get("local")
    local = (
        f'            <p class="isle-hero__local" lang="{LOCAL_LANG.get(eid, "")}">{html.escape(heima)}</p>'
        if heima and heima.lower() != nafn.lower() else ""
    )
    note = ord_.get("note")
    lead = f'            <p class="isle-hero__lead">{med_samstarfi(note, e, lang)}</p>' if note else ""
    lysing = med_samstarfi(note, e, lang, tenglar=False) if note else t["description"]

    def spjald(p):
        return (
            f'          <li class="group">\n'
            f'            <h3><a href="{html.escape(p["url"], quote=True)}" rel="noopener">{html.escape(heiti_samstarfs(p, lang))}</a></h3>\n'
            f'            <p class="group__kind">{html.escape(tegund(p, t))}</p>\n'
            f'          </li>'
        )

    hopar = (
        f'      <section class="isle-section wrap" aria-labelledby="partners-title">\n'
        f'        <h2 id="partners-title">{html.escape(t["isle_partners"])}</h2>\n'
        f'        <ul class="groups">\n' + "\n".join(spjald(p) for p in samstarf(e)) + '\n        </ul>\n'
        f'      </section>'
    ) if samstarf(e) else ""

    # Nágrannarnir: eyjurnar með síðu næst fyrir norðan og sunnan. eyja.js bætir fólkinu þar framan við.
    sidur = med_sidu(eyjur)
    i = [x["id"] for x in sidur].index(eid)
    nagrannar = [x for x in (sidur[i - 1] if i > 0 else None, sidur[i + 1] if i + 1 < len(sidur) else None) if x]

    def nagranni(n):
        adilar = "\n".join(
            f'              <li class="near__card"><span class="near__name">{html.escape(heiti_samstarfs(p, lang))}</span>'
            f'<span class="near__role">{html.escape(tegund(p, t))}</span></li>'
            for p in samstarf(n)
        )
        return (
            f'          <div class="near__island">\n'
            f'            <h3>{html.escape(d["islands"][n["id"]]["name"])}</h3>\n'
            f'            <ul class="near__list" data-near="{n["id"]}">\n{adilar}\n            </ul>\n'
            f'            <a class="near__go" href="{eyju_slod(d, n["id"])}">{html.escape(t["isle_go"])}</a>\n'
            f'          </div>'
        )

    nagr = (
        f'      <section class="isle-section wrap" aria-labelledby="near-title">\n'
        f'        <h2 id="near-title">{html.escape(t["isle_near"])}</h2>\n'
        f'        <div class="near">\n' + "\n".join(nagranni(n) for n in nagrannar) + '\n        </div>\n'
        f'      </section>'
    ) if nagrannar else ""

    vafri = {"lang": lang, "path": d["path"], "email": NETFANG, "t": t, "islands": d["islands"]}
    strings = json.dumps(vafri, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    fast = {
        "@lang": lang, "@canonical": canonical, "@alternates": alternates, "@switcher": switcher, "@strings": strings,
        "@island": eid, "@name": html.escape(nafn), "@title": html.escape(f"{nafn} · Island Comics", quote=True),
        "@description": html.escape(lysing, quote=True), "@back": f'{d["path"]}#{eid}', "@shape": lögun,
        "@lat": lat, "@local": local, "@lead": lead, "@groups": hopar, "@near": nagr,
    }

    def fylla(m):
        lykill = m.group(1)
        if lykill in fast:
            return fast[lykill]
        if lykill not in t:
            raise SystemExit(f"eyja {eid}/{lang}: vantar {lykill}")
        return rikur(t[lykill])

    ut = re.sub(r"\{\{(@?[a-z0-9_]+)\}\}", fylla, sidan)
    eftir = set(re.findall(r"\{([a-z]+)\}", re.sub(r"<script.*?</script>", "", ut, flags=re.S))) & VAFRI
    if eftir:
        raise SystemExit(f"eyja {eid}/{lang}: {sorted(eftir)} stendur eftir í HTML")
    return ut


def vefkort(slodir):
    """Vefkort leitarvéla (Search Console, 31. des. 2026). hreflang er í síðunum sjálfum."""
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + "".join(f"<url><loc>{html.escape(SLOD + s)}</loc></url>\n" for s in slodir)
        + "</urlset>\n"
    )


def main():
    drog = "--drog" in sys.argv
    mal = lesa()
    birt = [d for d in mal.values() if d.get("birt")]
    slodir = [d["path"] for d in birt]
    for d in mal.values():
        if d.get("birt"):
            ut = ROT / d["path"].strip("/") / "index.html" if d["path"] != "/" else ROT / "index.html"
        elif drog:
            ut = ROT / "_drog" / d["lang"] / "index.html"
        else:
            continue
        ut.parent.mkdir(parents=True, exist_ok=True)
        ut.write_text(smida(d, birt, not d.get("birt")), encoding="utf-8")
        print(f"{d['lang']}: {ut.relative_to(ROT)}")
    eyjur, utlinur = lesa_eyjur()
    for d in birt:
        for e in med_sidu(eyjur):
            ut = ROT / d["path"].strip("/") / e["id"] / "index.html"
            ut.parent.mkdir(parents=True, exist_ok=True)
            ut.write_text(smida_eyju(d, e, birt, eyjur, utlinur), encoding="utf-8")
            slodir.append(eyju_slod(d, e["id"]))
        print(f"{d['lang']}: {len(med_sidu(eyjur))} eyjusíður")
    for v in VERKEFNI:
        sidur = lesa_verkefni(v)
        for d in sidur:
            ut = ROT / d["path"].strip("/") / "index.html"
            ut.parent.mkdir(parents=True, exist_ok=True)
            ut.write_text(smida_verkefni(v, d, sidur, mal), encoding="utf-8")
            print(f"{v}/{d['lang']}: {ut.relative_to(ROT)}")
            slodir.append(d["path"])
    (ROT / "sitemap.xml").write_text(vefkort(slodir), encoding="utf-8")
    print(f"sitemap.xml: {len(slodir)} síður")


if __name__ == "__main__":
    main()
