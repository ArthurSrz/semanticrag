"""Construit site/debat/index.html a partir des evaluations enregistrees.

    python3 site/debat/build.py

Relit l'API publique (ontologies, questions, evaluations) : les reponses citees
sur la page sont exactement celles de l'API, jamais recopiees a la main. Seules
les notes de lecture (NOTES) sont redigees.
"""
import html
import json
import pathlib
import re
import urllib.request

API = "https://semanticrag.vercel.app/api/ontology"
READINGS = [
    ("A", "1.4", "La lecture de l'équipe", "Qui fait quoi, sur quoi, dans quels documents, et quand."),
    ("B", "1.5", "Acteur-réseau", "Qui rallie qui, à quelle cause, par quels écrits et par quels lieux de passage."),
    ("C", "1.6", "Prescrit / effectif", "Ce que la règle demande, ce qui se fait réellement, l'écart entre les deux et ses raisons."),
]
# Notes de lecture, redigees apres lecture du dernier passage de chaque version.
NOTES = {
    "q1": "Les trois lectures opposent l'institution au chercheur. A distingue trois niveaux (institution, laboratoire, individu). "
          "B insiste sur les écrits et les outils par lesquels l'institution agit (rapport, cellule, bilans carbone) et nomme la « sobriété des données ». "
          "C qualifie l'approche institutionnelle de « normative » et oppose démarche descendante et réflexivité du chercheur. Les écarts sont ici de cadrage, pas de fond.",
    "q2": "Aucune des trois lectures n'établit l'influence demandée : toutes disent que les données ne la montrent pas. "
          "A est la seule à organiser sa réponse par périodes (« il y a 10-15 ans », « aujourd'hui ») ; C date une pratique (« dix dernières années ») ; B ne date rien. "
          "L'angle mort attendu de B et C sur le « à partir de quand » ne se vérifie donc qu'en partie.",
    "q3": "C'est la question où les lectures divergent le plus. B nomme des lieux et des procédures de passage : les cliniciens, les archives, le comité éthique, le dépôt de projet, "
          "la formation comme « passerelle ». A fait des données de cohorte le pivot et de l'éthique une interface. "
          "C place le chercheur au centre et parle d'écart de propriété, sans citer le comité éthique ni les archives : l'angle mort attendu (pas de classe pour les lieux) se vérifie.",
    "q4": "C ouvre sur le contournement et nomme un « écart de propriété des données », avec ses justifications, puis classe les règles : détournées, appliquées, devancées. "
          "B conclut que les règles sont « globalement appliquées et même renforcées » et traite le détournement comme une « divergence perceptive ». "
          "A décrit surtout l'application et parle d'une « perception informelle ». La gradation suit ce que chaque ontologie permet de nommer.",
    "q5": "Les trois citent le même cas : le rapport de la promotion de cadres remis à la direction. A ajoute la remontée des besoins cliniques vers les outils. "
          "B ajoute un troisième canal : les erreurs de terrain qui ont conduit à l'obligation de formation. "
          "C suit un seul cas, mais jusqu'à sa mise en œuvre (cellule, unité pilote), sous forme de chaîne.",
}


def get(path):
    with urllib.request.urlopen(f"{API}{path}", timeout=60) as r:
        return json.load(r)


def md(text):
    """Markdown minimal des reponses : titres ###, gras, listes, paragraphes."""
    out, in_list = [], False
    for raw in html.escape(text or "").replace("$\\rightarrow$", "→").split("\n"):
        line = raw.strip()
        line = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", line)
        line = re.sub(r"`(.+?)`", r"\1", line)
        item = re.match(r"^(?:[*\-]|\d+\.)\s+(.*)", line)
        if in_list and not item:
            out.append("</ul>"); in_list = False
        if not line:
            continue
        if line.startswith("#"):
            out.append(f"<h5>{line.lstrip('# ')}</h5>")
        elif item:
            if not in_list:
                out.append("<ul>"); in_list = True
            out.append(f"<li>{item.group(1)}</li>")
        else:
            out.append(f"<p>{line}</p>")
    if in_list:
        out.append("</ul>")
    return "\n".join(out)


PALETTE = ["#fb6f7c", "#3dd6dc", "#6f6ff2", "#8eeea8", "#fdb035", "#fddc3a"]


def schema(onto):
    """Schema de l'ontologie en SVG : classes sur un cercle, une fleche par couple (source, cible)."""
    import math
    W, H, R, NR = 420, 330, 118, 30
    names = [c["name"] for c in onto["classes"]]
    pairs = {}
    for r in onto["relations"]:
        for a in r["domain"]:
            for b in r["range"]:
                pairs.setdefault((a, b), []).append(r["name"])
    # Une relation peut viser un terme qui n'est pas une classe (ex. Thesaurus) : on le montre en gris.
    extra = [n for ab in pairs for n in ab if n not in names]
    nodes = names + list(dict.fromkeys(extra))
    pos = {n: (W / 2 + R * math.cos(2 * math.pi * i / len(nodes) - math.pi / 2),
               H / 2 + R * math.sin(2 * math.pi * i / len(nodes) - math.pi / 2)) for i, n in enumerate(nodes)}
    e = html.escape
    out = [f'<svg viewBox="-10 -62 {W + 20} {H + 124}" role="img" aria-label="Schéma de l\'ontologie v{e(onto["version"])} : {len(names)} classes, {len(onto["relations"])} relations">',
           '<defs><marker id="arr" viewBox="0 -5 10 10" refX="9" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,-5L10,0L0,5" fill="#78716c"/></marker></defs>']
    for (a, b), labels in pairs.items():
        (x1, y1), (x2, y2) = pos[a], pos[b]
        if a == b:  # boucle vers l'exterieur du cercle
            ux, uy = (x1 - W / 2) / R, (y1 - H / 2) / R
            cx, cy = x1 + ux * (NR + 34), y1 + uy * (NR + 34)
            out.append(f'<path d="M{x1 - uy * 14:.0f},{y1 + ux * 14:.0f} Q{cx - uy * 40:.0f},{cy + ux * 40:.0f} {cx:.0f},{cy:.0f} T{x1 + uy * 14:.0f},{y1 - ux * 14:.0f}" class="edge"/>')
            lx, ly = cx + ux * 6, cy + uy * 6
        else:
            d = math.hypot(x2 - x1, y2 - y1)
            ux, uy = (x2 - x1) / d, (y2 - y1) / d
            # Courbure du meme cote pour (a,b) : le sens inverse (b,a) se retrouve de l'autre cote.
            mx, my = (x1 + x2) / 2 - uy * 26, (y1 + y2) / 2 + ux * 26
            sx, sy, tx, ty = x1 + ux * NR, y1 + uy * NR, x2 - ux * (NR + 3), y2 - uy * (NR + 3)
            out.append(f'<path d="M{sx:.0f},{sy:.0f} Q{mx:.0f},{my:.0f} {tx:.0f},{ty:.0f}" class="edge" marker-end="url(#arr)"/>')
            lx, ly = (sx + 2 * mx + tx) / 4, (sy + 2 * my + ty) / 4
        out.append(f'<text x="{lx:.0f}" y="{ly - 5 * (len(labels) - 1):.0f}" class="rel">' +
                   "".join(f'<tspan x="{lx:.0f}" dy="{0 if i == 0 else 10}">{e(l)}</tspan>' for i, l in enumerate(labels)) + "</text>")
    for i, n in enumerate(nodes):
        x, y = pos[n]
        fill = PALETTE[i % len(PALETTE)] if n in names else "#e7e5e4"
        out.append(f'<circle cx="{x:.0f}" cy="{y:.0f}" r="{NR}" fill="{fill}"/><text x="{x:.0f}" y="{y + 4:.0f}" class="cls">{e(n.replace("_", " "))}</text>')
    return "".join(out) + "</svg>"


def main():
    questions = get("/questions")
    questions = questions.get("questions", questions)
    data = {}
    for tag, v, _, _ in READINGS:
        runs = sorted((r for r in get(f"/{v}/evaluations")["runs"] if (r.get("questions") or {}).get("par_question")),
                      key=lambda r: r["evaluated_at"])
        data[tag] = {"onto": get(f"/{v}"), "runs": runs}
    e = html.escape
    mean = lambda xs: sum(xs) / len(xs) if xs else 0

    cards = "".join(f"""
      <article class="reading r{tag}">
        <p class="tag">{tag} · v{v}</p><h3>{e(title)}</h3><p class="lede">{e(lede)}</p>
        {schema(data[tag]['onto'])}
        <details class="voc"><summary>Relations en toutes lettres</summary>{e(', '.join(f"{r['name']} ({'/'.join(r['domain'])} → {'/'.join(r['range'])})" for r in data[tag]['onto']['relations']))}</details>
      </article>""" for tag, v, title, lede in READINGS)

    rows = ""
    for tag, v, title, _ in READINGS:
        rs = data[tag]["runs"]
        co2 = mean([(r.get("kgCO2eq") or 0) + (r["questions"].get("index_kgCO2eq") or 0) + (r["questions"].get("requetes_kgCO2eq") or 0) for r in rs]) * 1000
        rows += (f"<tr><th>{tag} · v{v}</th><td>{len(rs)}</td><td>{mean([r['entites'] for r in rs]):.1f}</td>"
                 f"<td>{mean([r['relations'] for r in rs]):.1f}</td><td>{mean([r.get('violations') or 0 for r in rs]):.1f}</td><td>{co2:.2f} g</td></tr>")

    blocks = ""
    for q in questions:
        cols = ""
        for tag, v, _, _ in READINGS:
            last = data[tag]["runs"][-1]
            a = next((x for x in last["questions"]["par_question"] if x["id"] == q["id"]), None)
            body = md(a.get("reponse")) if a and not a.get("erreur") else "<p class='none'>pas de réponse</p>"
            cols += f"<div class='answer r{tag}'><p class='tag'>{tag} · v{v} <span>passage du {last['evaluated_at'][:16].replace('T', ' à ')} UTC</span></p>{body}</div>"
        blocks += f"""
      <section class="question" id="{q['id']}">
        <h3><span>{q['id']}</span> {e(q['question'])}</h3>
        <p class="note">{e(NOTES.get(q['id'], ''))}</p>
        <details><summary>Lire les trois réponses</summary><div class="answers">{cols}</div></details>
      </section>"""

    first = data["A"]["runs"][0]
    page = TEMPLATE.format(cards=cards, rows=rows, blocks=blocks, modele=e(first["modele"]), document=e(first["document"]),
                           chunks=first["chunks"], nav="".join(f"<a href='#{q['id']}'>{q['id']}</a>" for q in questions))
    out = pathlib.Path(__file__).parent / "index.html"
    out.write_text(page, encoding="utf-8")
    print(f"{out} : {len(page) // 1024} Ko, {len(questions)} questions, passages {[len(data[t]['runs']) for t in 'ABC']}")


TEMPLATE = """<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Trois lectures d'un même entretien — SemanticRAG</title>
<style>
:root {{ --paper:#f6f2ea; --card:#fffdf8; --ink:#1c1917; --mute:#78716c; --rule:#d6d3d1; --a:#b45309; --b:#1d4ed8; --c:#15803d; }}
* {{ box-sizing:border-box; }}
body {{ margin:0; background:var(--paper); color:var(--ink); font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif; }}
main {{ max-width:1280px; margin:0 auto; padding:2rem 1.25rem 4rem; }}
h1,h2,h3,.tag,.lede {{ font-family:"Iowan Old Style","Palatino Linotype",Georgia,serif; font-weight:500; }}
.kicker {{ font-size:.75rem; letter-spacing:.18em; text-transform:uppercase; color:var(--mute); }}
h1 {{ font-size:clamp(2rem,5vw,3.4rem); line-height:1.05; margin:.4rem 0 .6rem; }}
header {{ border-bottom:2px solid var(--ink); padding-bottom:1.2rem; margin-bottom:2rem; }}
header p {{ max-width:60rem; }}
h2 {{ font-size:1.7rem; border-bottom:1px solid var(--rule); padding-bottom:.3rem; margin:2.8rem 0 1rem; }}
.grid {{ display:grid; gap:1rem; grid-template-columns:repeat(auto-fit,minmax(280px,1fr)); }}
.reading,.question,.limits {{ background:var(--card); border:1px solid var(--rule); padding:1.1rem 1.2rem; }}
.reading {{ border-top:4px solid; }} .rA {{ border-top-color:var(--a); }} .rB {{ border-top-color:var(--b); }} .rC {{ border-top-color:var(--c); }}
.tag {{ margin:0; font-size:1.05rem; font-style:italic; }} .rA .tag {{ color:var(--a); }} .rB .tag {{ color:var(--b); }} .rC .tag {{ color:var(--c); }}
.tag span {{ font:.72rem system-ui,sans-serif; color:var(--mute); font-style:normal; margin-left:.4rem; }}
.reading h3 {{ margin:.1rem 0 .3rem; font-size:1.5rem; }} .lede {{ margin:0 0 .7rem; font-size:1.1rem; }}
svg {{ width:100%; height:auto; display:block; }}
.edge {{ fill:none; stroke:#a8a29e; stroke-width:1.2; }}
.rel {{ font:9px system-ui,sans-serif; fill:#44403c; text-anchor:middle; paint-order:stroke; stroke:var(--card); stroke-width:3px; }}
.cls {{ font:600 10px system-ui,sans-serif; fill:#1c1917; text-anchor:middle; }}
.voc {{ font-size:.82rem; margin:.3rem 0; color:#44403c; overflow-wrap:anywhere; }}
table {{ border-collapse:collapse; width:100%; font-size:.92rem; }} .scroll {{ overflow-x:auto; }}
th,td {{ text-align:left; padding:.45rem .7rem; border-bottom:1px solid var(--rule); font-variant-numeric:tabular-nums; white-space:nowrap; }}
thead th {{ font-weight:500; color:var(--mute); }}
.question {{ margin-top:1rem; }} .question h3 {{ margin:0 0 .5rem; font-size:1.3rem; line-height:1.3; }}
.question h3 span {{ font-style:italic; color:var(--mute); margin-right:.4rem; }}
.note {{ margin:0 0 .7rem; max-width:62rem; }}
summary {{ cursor:pointer; font-size:.9rem; text-decoration:underline; }}
.answers {{ display:grid; gap:1.2rem; grid-template-columns:repeat(auto-fit,minmax(300px,1fr)); margin-top:.9rem; }}
.answer {{ border-top:3px solid; padding-top:.5rem; font-size:.88rem; min-width:0; }}
.answer h5 {{ margin:.9rem 0 .2rem; font-size:.92rem; }} .answer p {{ margin:.4rem 0; }} .answer ul {{ margin:.3rem 0; padding-left:1.1rem; }}
nav {{ display:flex; gap:.9rem; flex-wrap:wrap; font-size:.9rem; }} a {{ color:inherit; }}
figure {{ margin:0; }} img {{ width:100%; border:1px solid var(--rule); display:block; }} figcaption {{ font-size:.82rem; color:var(--mute); margin-top:.3rem; }}
.limits li {{ margin:.35rem 0; }} footer {{ margin-top:3rem; font-size:.82rem; color:var(--mute); }}
</style></head><body><main>
<header>
  <p class="kicker">Enssib · SemanticRAG · mise en débat</p>
  <h1>Trois lectures d'un même entretien</h1>
  <p>Une ontologie dit ce que l'extraction a le droit de voir dans un texte. Nous avons appliqué trois ontologies au même extrait d'entretien,
  posé les mêmes cinq questions de recherche à chacun des graphes obtenus, et mis les réponses côte à côte. L'objet n'est pas de désigner la bonne lecture,
  mais de rendre visible ce que chaque cadre fait voir et ce qu'il laisse dans l'ombre.</p>
  <p><strong>Protocole.</strong> Extrait : <code>{document}</code>, {chunks} passages de texte. Modèle : <code>{modele}</code> (Albert, Etalab).
  Chaque lecture est évaluée plusieurs fois ; les réponses affichées sont celles du dernier passage.</p>
  <nav><span>Questions :</span>{nav}<a href="#limites">limites</a></nav>
</header>

<h2>Les trois lectures</h2>
<div class="grid">{cards}</div>

<h2>Ce que chaque lecture extrait</h2>
<div class="scroll"><table>
<thead><tr><th>Lecture</th><th>Passages</th><th>Entités (moy.)</th><th>Relations (moy.)</th><th>Relations hors cadre (moy.)</th><th>CO₂ par passage</th></tr></thead>
<tbody>{rows}</tbody></table></div>
<p>« Hors cadre » : relations extraites qui ne respectent pas le domaine ou le codomaine déclaré dans l'ontologie.
La lecture C sort de son propre cadre à chaque passage : sa relation <code>prescrit</code> n'admet qu'une pratique pour cible, alors que le texte dit aussi qu'une norme s'impose à des personnes.</p>

<h2>Les mêmes questions, trois réponses</h2>{blocks}

<h2>Dans l'outil</h2>
<div class="grid">
  <figure><img src="captures/test-comparatif-ecarts.jpg" alt="Test comparatif des lectures C et B : tableau des écarts, entités nommées par les deux lectures et classées différemment, schémas côte à côte." loading="lazy"><figcaption>Test comparatif C / B : les mêmes entités du texte, classées autrement (une formation à l'éthique est une Norme pour l'une, un Point de passage pour l'autre).</figcaption></figure>
  <figure><img src="captures/test-comparatif-q4.jpg" alt="Graphes extraits par les lectures C et B, et leurs deux réponses à la question 4 côte à côte." loading="lazy"><figcaption>Les deux graphes extraits et les deux réponses à q4, côte à côte.</figcaption></figure>
</div>

<h2 id="limites">Limites</h2>
<ul class="limits">
  <li><strong>Un seul extrait.</strong> Trois passages d'un entretien sur les quatre disponibles ; rien ne dit que les écarts tiennent sur le reste du corpus.</li>
  <li><strong>Peu de passages.</strong> Le modèle ne rend jamais deux fois la même extraction. Les notes de lecture portent sur le dernier passage de chaque lecture ; seule la répétition des relations hors cadre de C a été vérifiée sur tous ses passages.</li>
  <li><strong>Pas de réponse de référence.</strong> Aucune réponse attendue n'a été rédigée : la comparaison est qualitative, sans score.</li>
  <li><strong>Notes de lecture.</strong> Elles sont une interprétation, rédigée avec l'aide d'un assistant IA, et se discutent comme le reste.</li>
  <li><strong>Deux lectures de circonstance.</strong> B et C ont été construites pour cet exercice, sans propriétés ni exemples ; A est le travail de l'équipe sur plusieurs séances.</li>
</ul>
<footer>Page générée par <code>site/debat/build.py</code> à partir de l'API publique de SemanticRAG. Les réponses sont reproduites telles que le modèle les a produites.</footer>
</main></body></html>
"""

if __name__ == "__main__":
    main()
