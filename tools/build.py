#!/usr/bin/env python3
"""Smíðar síðurnar á öllum tungumálum úr tools/sida.html og i18n/<mál>.json.

    python3 tools/build.py            birt mál: index.html (enska) og <mál>/index.html
    python3 tools/build.py --drog     líka óbirt mál í _drog/<mál>/ (git hunsar möppuna)

Mál fer í loftið þegar "birt" er true í skránni hans; það gerist aðeins eftir yfirlestur
einhvers sem hefur málið að móðurmáli. Óbirt mál sjást hvorki í málavalinu né í hreflang.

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

TENGLAR = {
    "myndarsogur": ("https://myndarsogur.is/", "Myndarsögur"),
    "arctic": ("https://arcticcomics.org/", "The Arctic Comics Journal"),
    "ne": ("https://www.naturalearthdata.com/", "Natural Earth"),
    "osm": ("https://www.openstreetmap.org/copyright", "© OpenStreetMap contributors"),
}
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
    vafri = {"lang": d["lang"], "email": NETFANG, "t": t, "islands": d["islands"]}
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
        if lykill in ("title", "description"):
            return html.escape(t[lykill], quote=True)
        return rikur(t[lykill])

    ut = re.sub(r"\{\{(@?[a-z0-9_]+)\}\}", fylla, sidan)
    eftir = set(re.findall(r"\{([a-z]+)\}", re.sub(r"<script.*?</script>", "", ut, flags=re.S))) & VAFRI
    if eftir:
        raise SystemExit(f"{d['lang']}: {sorted(eftir)} stendur eftir í HTML")
    return ut


def main():
    drog = "--drog" in sys.argv
    mal = lesa()
    birt = [d for d in mal.values() if d.get("birt")]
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


if __name__ == "__main__":
    main()
