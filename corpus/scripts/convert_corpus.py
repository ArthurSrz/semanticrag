#!/usr/bin/env python3
"""Normalise le corpus Enssib en .txt UTF-8 pour l'ingestion nano-graphrag.

Le pipeline (`services/book_ingestion_service.py::_read_book_file`) n'accepte
que .txt/.pdf/.epub : un .docx y part en UnicodeDecodeError. On convertit donc
en amont plutot que de patcher le pipeline.

L'extraction PDF du pipeline concatene `page.get_text()` sans nettoyage. Sur des
rapports institutionnels pagines, en-tetes, pieds de page et cesures polluent les
chunks ; on les retire ici.

Usage:
    python3 convert_corpus.py                # sous-ensemble "Indexation: Complet" + entretiens
    python3 convert_corpus.py --all          # tout ce qui est appparie
    python3 convert_corpus.py --entretiens-only
"""
import argparse
import csv
import re
import sys
import unicodedata
from collections import Counter
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data"
CORPUS = DATA / "Corpus"
ENTRETIENS = DATA / "entretiens"
MAPPING = DATA / "manifest_mapping.csv"
OUT = DATA / "corpus_txt"

# Une ligne repetee sur au moins cette fraction des pages est un en-tete/pied.
REPEAT_RATIO = 0.5
MIN_PAGES_FOR_REPEAT = 4

# En-deca, le fichier est une coquille (un .docx ne contenant qu'une URL, par
# exemple). L'ingerer produirait un noeud Document sans entites rattachees,
# c'est-a-dire un orphelin - interdit par le principe #1.
MIN_CHARS = 1000


def slug(s):
    s = unicodedata.normalize("NFKD", str(s)).encode("ascii", "ignore").decode()
    s = re.sub(r"[^A-Za-z0-9]+", "_", s).strip("_").lower()
    return re.sub(r"_+", "_", s)[:90]


def strip_running_heads(pages):
    """Retire les lignes qui se repetent d'une page a l'autre (en-tetes, pieds, folios)."""
    if len(pages) < MIN_PAGES_FOR_REPEAT:
        return pages
    counts = Counter()
    for p in pages:
        lines = [l.strip() for l in p.splitlines() if l.strip()]
        # Seules les bordures de page portent les en-tetes/pieds.
        for l in set(lines[:3] + lines[-3:]):
            counts[l] += 1
    threshold = max(2, int(len(pages) * REPEAT_RATIO))
    banned = {l for l, c in counts.items()
              if c >= threshold and len(l) < 120 and not l.endswith(('.', ':', '!', '?'))}
    out = []
    for p in pages:
        kept = [l for l in p.splitlines() if l.strip() not in banned]
        out.append("\n".join(kept))
    return out


def clean(text):
    """Recolle les cesures de fin de ligne, retire les folios isoles, normalise les blancs."""
    text = text.replace("\r\n", "\n").replace("\xa0", " ")
    # Cesure : "respon-\nsabilite" -> "responsabilite"
    text = re.sub(r"(\w)-\n(\w)", r"\1\2", text)
    # Lignes de sommaire a points de conduite : "Titre ....... 13".
    # Elles n'apportent aucune semantique et saturent les chunks.
    text = re.sub(r"^.*\.{6,}\s*\d*\s*$", "", text, flags=re.MULTILINE)
    text = re.sub(r"\.{4,}", " ", text)
    # Numero de page seul sur sa ligne (itere : deux folios consecutifs se
    # chevauchent sur le meme \n et echappent a une passe unique).
    for _ in range(3):
        text = re.sub(r"\n\s*\d{1,4}\s*\n", "\n", text)
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def from_pdf(path):
    import fitz
    with fitz.open(path) as doc:
        pages = [p.get_text() for p in doc]
    n_chars = sum(len(p) for p in pages)
    if n_chars < 200 * max(1, len(pages)) / 10:
        print(f"    /!\\ peu de texte ({n_chars} car. sur {len(pages)} p.) - OCR probablement requis")
    return clean("\n\n".join(strip_running_heads(pages)))


def from_docx(path):
    import docx
    d = docx.Document(str(path))
    parts = [p.text for p in d.paragraphs]
    for t in d.tables:
        for row in t.rows:
            parts.append(" | ".join(c.text.strip() for c in row.cells))
    return clean("\n".join(parts))


def from_odt(path):
    try:
        from odf import teletype, text as odftext
        from odf.opendocument import load
    except ImportError:
        print("    /!\\ odfpy absent (pip install odfpy) - fichier ignore")
        return None
    doc = load(str(path))
    return clean("\n".join(teletype.extractText(p)
                           for p in doc.getElementsByType(odftext.P)))


READERS = {".pdf": from_pdf, ".docx": from_docx, ".odt": from_odt, ".txt":
           lambda p: clean(p.read_text(encoding="utf-8", errors="replace"))}


def convert(src, dest):
    """Retourne (ok, n_chars, retenu). `retenu` est False pour une coquille."""
    reader = READERS.get(src.suffix.lower())
    if reader is None:
        print(f"    /!\\ format non gere : {src.suffix}")
        return False, 0, False
    try:
        text = reader(src)
    except Exception as exc:
        print(f"    /!\\ echec : {exc}")
        return False, 0, False
    if not text:
        return False, 0, False
    dest.write_text(text, encoding="utf-8")
    retenu = len(text) >= MIN_CHARS
    suffix = "" if retenu else "   <-- COQUILLE, exclue de l'ingestion"
    print(f"    -> {dest.name}  ({len(text):,} car.){suffix}")
    return True, len(text), retenu


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--all", action="store_true",
                    help="convertir tout le corpus apparie, pas seulement 'Indexation: Complet'")
    ap.add_argument("--entretiens-only", action="store_true")
    args = ap.parse_args()

    OUT.mkdir(exist_ok=True)
    (OUT / "documents").mkdir(exist_ok=True)
    (OUT / "entretiens").mkdir(exist_ok=True)

    n_ok = n_ko = 0
    produced = []

    if not args.entretiens_only:
        if not MAPPING.exists():
            sys.exit(f"{MAPPING} absent - lancer match_manifest.py d'abord")
        rows = [r for r in csv.DictReader(open(MAPPING, encoding="utf-8"))
                if r["fichier"] and r["statut"] in ("auto", "resolu")]
        if not args.all:
            rows = [r for r in rows if r["indexation"].strip() == "Complet"]
        print(f"documents : {len(rows)}")
        for r in rows:
            src = CORPUS / r["fichier"]
            dest = OUT / "documents" / f"L{r['ligne_xlsx']}_{slug(r['titre'] or src.stem)}.txt"
            print(f"  L{r['ligne_xlsx']}: {src.name[:62]}")
            ok, n, retenu = convert(src, dest)
            n_ok, n_ko = (n_ok + 1, n_ko) if ok else (n_ok, n_ko + 1)
            if ok:
                produced.append({
                    "txt": str(dest.relative_to(OUT)), "type": "document",
                    "ligne_xlsx": r["ligne_xlsx"], "titre": r["titre"],
                    "institution": r["institution"], "date": r["date"],
                    "nature": r["nature"], "origine": r["origine"],
                    "source": r["fichier"], "n_chars": n,
                    "retenu": "oui" if retenu else "non",
                })

    ents = sorted(p for p in ENTRETIENS.glob("*")
                  if p.is_file() and p.suffix.lower() in READERS)
    print(f"\nentretiens : {len(ents)}")
    for src in ents:
        dest = OUT / "entretiens" / f"{slug(src.stem)}.txt"
        print(f"  {src.name}")
        ok, n, retenu = convert(src, dest)
        n_ok, n_ko = (n_ok + 1, n_ko) if ok else (n_ok, n_ko + 1)
        if ok:
            produced.append({
                "txt": str(dest.relative_to(OUT)), "type": "entretien",
                "ligne_xlsx": "", "titre": src.stem, "institution": "",
                "date": "", "nature": "Transcription d'un entretien",
                "origine": "", "source": str(src.relative_to(DATA)),
                "n_chars": n, "retenu": "oui" if retenu else "non",
            })

    fields = ["txt", "type", "ligne_xlsx", "titre", "institution", "date",
              "nature", "origine", "source", "n_chars", "retenu"]
    with open(OUT / "ingestion_manifest.csv", "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=fields)
        w.writeheader()
        w.writerows(produced)

    n_ret = sum(1 for r in produced if r["retenu"] == "oui")
    print(f"\nconvertis : {n_ok}   echecs : {n_ko}")
    print(f"retenus pour ingestion : {n_ret} / {len(produced)}"
          f"   ({sum(r['n_chars'] for r in produced if r['retenu'] == 'oui'):,} car.)")
    print(f"sortie    : {OUT}")
    print(f"manifeste : {OUT / 'ingestion_manifest.csv'}")


if __name__ == "__main__":
    main()
