#!/usr/bin/env python3
"""Apparie le manifeste Ecoscience (xlsx) aux fichiers du dossier Corpus/.

Le manifeste ne porte pas de colonne "nom de fichier" : on reconstruit le lien
par similarite entre le titre du document (et le basename de son URL) et le nom
de fichier, puis on ecrit un CSV qui sert de manifeste d'ingestion.

Usage:
    python3 match_manifest.py [--seuil 0.55] [--out manifest_mapping.csv]
"""
import argparse
import csv
import hashlib
import os
import re
import sys
import unicodedata
from difflib import SequenceMatcher
from pathlib import Path

import openpyxl

DATA = Path(__file__).resolve().parent.parent / "data"
MANIFEST = DATA / "Ecoscience_Corpus - version 14_09_2026.xlsx"
OVERRIDES = DATA / "manifest_overrides.csv"
CORPUS = DATA / "Corpus"
SHEET = "Corpus - description"
# Sous-dossier du corpus qui contient le manifeste lui-meme, pas des documents.
EXCLUDE_DIRS = {"Tableau indexation"}

# Colonnes du manifeste, dans l'ordre du fichier.
COLS = {
    "institution": 0, "individu": 1, "date": 2, "titre": 3, "statut": 4,
    "nature": 5, "origine": 6, "mots_cles": 7, "resume": 8, "lien": 9,
    "lien_resana": 10, "contexte": 11, "reference": 12, "date_ajout": 13,
    "indexation": 14, "cite_dans": 15,
}


def nfc(path):
    """Chemin normalise en NFC, pour comparer un nom de fichier macOS (NFD)
    a un chemin saisi dans la table d'arbitrages (NFC)."""
    return unicodedata.normalize("NFC", str(path))


def norm(s):
    """Minuscules sans accents ni ponctuation, pour comparer titres et noms de fichiers."""
    s = unicodedata.normalize("NFKD", str(s or "")).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()


def similarity(titre, urlstem, fname):
    """Meilleur score entre ratio de sequence (titre, url) et recouvrement de mots."""
    scores = [SequenceMatcher(None, titre, fname).ratio()]
    if urlstem:
        scores.append(SequenceMatcher(None, urlstem, fname).ratio())
    tw, fw = set(titre.split()), set(fname.split())
    if tw and fw:
        # Jaccard legerement sur-pondere : un titre long tronque dans le nom de
        # fichier partage peu de caracteres mais beaucoup de mots.
        scores.append(len(tw & fw) / len(tw | fw) * 1.15)
    return min(max(scores), 1.0)


def collect_files():
    files = []
    for p in sorted(CORPUS.rglob("*")):
        if not p.is_file() or p.name == ".DS_Store":
            continue
        if any(d in p.parts for d in EXCLUDE_DIRS):
            continue
        files.append(p)
    return files


def load_overrides():
    """Arbitrages manuels : ligne_xlsx -> (fichier|'', confiance, commentaire).

    Un fichier vide signifie « aucun fichier dans le corpus » (statut absent).
    """
    if not OVERRIDES.exists():
        return {}
    out = {}
    with open(OVERRIDES, encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            out[int(row["ligne_xlsx"])] = (
                row["fichier"].strip(), row["confiance"].strip(), row["commentaire"].strip())
    return out


def md5(path):
    h = hashlib.md5()
    with open(path, "rb") as fh:
        for block in iter(lambda: fh.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--seuil", type=float, default=0.55,
                    help="score minimal pour un appariement automatique")
    ap.add_argument("--out", default=str(DATA / "manifest_mapping.csv"))
    args = ap.parse_args()

    if not MANIFEST.exists():
        sys.exit(f"manifeste introuvable : {MANIFEST}")

    wb = openpyxl.load_workbook(MANIFEST, data_only=True)
    rows = [r for r in wb[SHEET].iter_rows(values_only=True)][1:]
    rows = [r for r in rows if any(r)]

    files = collect_files()
    # Doublons exacts : on garde le premier exemplaire, les suivants sont des alias.
    by_hash = {}
    canonical, aliases = [], {}
    # alias -> exemplaire retenu, pour qu'un arbitrage manuel designant une
    # copie ne laisse pas l'exemplaire canonique compte comme orphelin.
    # Clef en NFC : macOS stocke les noms de fichiers en NFD, alors qu'un
    # chemin saisi a la main arrive en NFC. Les deux s'ouvrent, mais ne sont
    # pas egaux au sens de Path.
    to_canonical = {}
    for p in files:
        h = md5(p)
        if h in by_hash:
            aliases.setdefault(by_hash[h], []).append(p)
            to_canonical[nfc(p)] = by_hash[h]
        else:
            by_hash[h] = p
            canonical.append(p)
            to_canonical[nfc(p)] = p

    fnorm = [(p, norm(p.stem)) for p in canonical]
    overrides = load_overrides()
    used = {}
    out_rows = []

    for i, r in enumerate(rows, start=2):
        titre = norm(r[COLS["titre"]])
        url = str(r[COLS["lien"]] or "")
        urlstem = norm(Path(url.split("?")[0]).stem) if url else ""
        best_score, best_file = 0.0, None
        for p, fn in fnorm:
            s = similarity(titre, urlstem, fn)
            if s > best_score:
                best_score, best_file = s, p
        statut = "auto" if best_score >= args.seuil else "manuel"
        fichier = str(best_file.relative_to(CORPUS)) if (best_file and statut == "auto") else ""
        confiance = "auto" if statut == "auto" else ""
        commentaire = ""

        # L'arbitrage manuel prime toujours sur le score.
        if i in overrides:
            ov_file, confiance, commentaire = overrides[i]
            if ov_file:
                ov_path = CORPUS / ov_file
                if not ov_path.exists():
                    sys.exit(f"override ligne {i} : fichier introuvable -> {ov_file}")
                best_file = to_canonical.get(nfc(ov_path), ov_path)
                fichier, statut = str(best_file.relative_to(CORPUS)), "resolu"
            else:
                fichier, statut, best_file = "", "absent", None

        if best_file is not None and statut in ("auto", "resolu"):
            used.setdefault(best_file, []).append(i)
        out_rows.append({
            "ligne_xlsx": i,
            "statut": statut,
            "score": f"{best_score:.2f}",
            "confiance": confiance,
            "commentaire": commentaire,
            "fichier": fichier,
            "titre": str(r[COLS["titre"]] or ""),
            "institution": str(r[COLS["institution"]] or ""),
            "date": str(r[COLS["date"]] or "")[:10],
            "nature": str(r[COLS["nature"]] or ""),
            "origine": str(r[COLS["origine"]] or ""),
            "statut_doc": str(r[COLS["statut"]] or ""),
            "mots_cles": str(r[COLS["mots_cles"]] or ""),
            "indexation": str(r[COLS["indexation"]] or ""),
            "lien": url,
            "alias": "",
        })

    # Fichiers canoniques qu'aucune ligne du manifeste ne reclame.
    for p in canonical:
        if p in used:
            continue
        out_rows.append({
            "ligne_xlsx": "", "statut": "orphelin", "score": "",
            "confiance": "", "commentaire": "",
            "fichier": str(p.relative_to(CORPUS)), "titre": "", "institution": "",
            "date": "", "nature": "", "origine": "", "statut_doc": "",
            "mots_cles": "", "indexation": "", "lien": "",
            "alias": "",
        })

    # Report des doublons sur la ligne qui porte le fichier canonique.
    for row in out_rows:
        if not row["fichier"]:
            continue
        p = CORPUS / row["fichier"]
        if p in aliases:
            row["alias"] = " | ".join(str(a.relative_to(CORPUS)) for a in aliases[p])

    fields = ["ligne_xlsx", "statut", "score", "confiance", "commentaire",
              "fichier", "titre", "institution",
              "date", "nature", "origine", "statut_doc", "mots_cles",
              "indexation", "lien", "alias"]
    with open(args.out, "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=fields)
        w.writeheader()
        w.writerows(out_rows)

    n_auto = sum(1 for r in out_rows if r["statut"] == "auto")
    n_res = sum(1 for r in out_rows if r["statut"] == "resolu")
    n_abs = sum(1 for r in out_rows if r["statut"] == "absent")
    n_man = sum(1 for r in out_rows if r["statut"] == "manuel")
    n_orph = sum(1 for r in out_rows if r["statut"] == "orphelin")
    n_inc = sum(1 for r in out_rows if r["confiance"] == "incertaine")
    n_dup = sum(len(v) for v in aliases.values())
    collisions = {f: l for f, l in used.items() if len(l) > 1}

    print(f"manifeste : {len(rows)} lignes")
    print(f"fichiers  : {len(files)} ({len(canonical)} uniques, {n_dup} doublons exacts)")
    print(f"  auto      : {n_auto}")
    print(f"  resolu    : {n_res}  (dont {n_inc} a confirmer avec l'Enssib)")
    print(f"  absent    : {n_abs}  (ligne sans fichier dans le corpus)")
    print(f"  a traiter : {n_man}")
    print(f"  orphelin  : {n_orph}")
    if collisions:
        print(f"  /!\\ {len(collisions)} fichier(s) reclame(s) par plusieurs lignes :")
        for f, l in collisions.items():
            print(f"      {f.relative_to(CORPUS)} <- lignes {l}")
    print(f"ecrit : {args.out}")


if __name__ == "__main__":
    main()
