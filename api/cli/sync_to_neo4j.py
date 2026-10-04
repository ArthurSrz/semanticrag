#!/usr/bin/env python3
"""
Neo4j Sync CLI - Upload processed book data to Neo4j.

This CLI tool syncs book data from the local nano-graphRAG output
to the Neo4j database.

Usage:
    python -m cli.sync_to_neo4j --book-dir /path/to/book_data/book_name

    # With book metadata
    python -m cli.sync_to_neo4j --book-dir /path/to/book_data/book_name --title "Book Title" --author "Author"

Constitution Compliance:
- Principle II: Books are core entities - creates BOOK node as hub
- Principle III: No orphan nodes - links all entities to book
- Principle V: Inter-book exploration - links to existing entities
"""

import argparse
import asyncio
import json
import re
import os
import sys
from pathlib import Path
from typing import Dict, Any, List, Optional

# Add parent directory to path for imports
sys.path.insert(0, str(Path(__file__).parent.parent))

import networkx as nx
from services.neo4j_client import Neo4jClient


BOOK_DATA_DIR = "/Users/arthursarazin/Documents/nano-graphrag/book_data"


class Neo4jSyncService:
    """Service to sync local GraphRAG data to Neo4j."""

    def __init__(self):
        self.client = Neo4jClient()

    async def verify_connection(self) -> bool:
        """Verify Neo4j connection."""
        return await self.client.verify_connection()

    async def close(self):
        """Close connection."""
        await self.client.close()

    async def sync_book(
        self,
        book_dir: str,
        title: str,
        author: str,
        genre: Optional[str] = None,
        relation_vocabulary: Optional[set] = None,
        entity_namespace: Optional[str] = None,
        extra_properties: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        """
        Sync a processed book to Neo4j.

        Args:
            book_dir: Path to the book's processed data directory
            title: Book title
            author: Book author
            genre: Optional genre
            relation_vocabulary: labels de relation autorises (cf.
                load_relation_vocabulary) ; None accepte tous les predicats
            entity_namespace: prefixe les identifiants d'entites pour isoler
                ce corpus des autres corpus de la meme instance Neo4j
            extra_properties: proprietes scalaires supplementaires posees sur
                le noeud BOOK (metadonnees du manifeste, trace d'extraction)

        Returns:
            Dict with sync statistics
        """
        book_path = Path(book_dir)

        # Validate directory exists
        if not book_path.exists():
            raise ValueError(f"Book directory not found: {book_dir}")

        # Load GraphML
        graphml_path = book_path / "graph_chunk_entity_relation.graphml"
        if not graphml_path.exists():
            raise ValueError(f"GraphML file not found: {graphml_path}")

        print(f"\n📚 Syncing book to Neo4j: {title}")
        print(f"   Directory: {book_dir}")

        # Load the graph
        print("   Loading GraphML...")
        G = nx.read_graphml(str(graphml_path))

        # Generate book ID from title and extract short book_dir name
        book_id = f"LIVRE_{title}"
        # Extract short directory name (last segment of path) per data-model.md
        short_book_dir = book_path.name

        # Stats
        stats = {
            'book_id': book_id,
            'nodes_processed': 0,
            'edges_processed': 0,
            'communities_synced': 0,
            'chunks_synced': 0,
            'errors': []
        }

        async with self.client.driver.session() as session:
            # Step 1: Create BOOK node with filesystem_id for MDM
            print("   Creating BOOK node...")
            await session.run(
                """
                MERGE (b:BOOK {id: $book_id})
                SET b.title = $title,
                    b.author = $author,
                    b.genre = $genre,
                    b.book_dir = $book_dir,
                    b.filesystem_id = $filesystem_id,
                    b.synced_at = datetime()
                SET b += $extra
                """,
                book_id=book_id,
                title=title,
                author=author,
                genre=genre,
                book_dir=short_book_dir,
                filesystem_id=short_book_dir,
                # Metadonnees de corpus (nature, origine, date, institution,
                # version d'ontologie, modele, empreinte carbone...). Scalaires
                # seulement : Neo4j refuse les proprietes imbriquees.
                extra=extra_properties or {}
            )

            # Step 2: Create Entity nodes
            print(f"   Creating {G.number_of_nodes()} entity nodes...")
            for node_id, node_data in G.nodes(data=True):
                try:
                    # Clean node ID (remove quotes)
                    clean_id = node_id.strip('"')
                    entity_type = node_data.get('entity_type', 'UNKNOWN').strip('"')
                    description = node_data.get('description', '')
                    source_chunks = node_data.get('source_id', '')  # This contains chunk IDs from GraphML
                    clusters = node_data.get('clusters', '')

                    # Per data-model.md: no book_id property, use CONTAINS_ENTITY relationship
                    # book_dir uses short directory name (portable)
                    # IMPORTANT: 'name' property is required for display in the UI
                    await session.run(
                        """
                        MERGE (e:Entity {id: $entity_id})
                        SET e.name = $entity_name,
                            e.corpus = $corpus,
                            e.entity_type = $entity_type,
                            e.description = $description,
                            e.source_id = $source_chunks,
                            e.clusters = $clusters,
                            e.book_dir = $book_dir
                        WITH e
                        MATCH (b:BOOK {id: $book_id})
                        MERGE (b)-[:CONTAINS_ENTITY]->(e)
                        """,
                        entity_id=namespaced(clean_id, entity_namespace),
                        entity_name=clean_id,  # name = libelle affiche, sans prefixe de corpus
                        entity_type=entity_type,
                        corpus=entity_namespace or genre or '',
                        description=description,
                        book_id=book_id,
                        source_chunks=source_chunks,
                        clusters=clusters,
                        book_dir=short_book_dir
                    )
                    stats['nodes_processed'] += 1
                except Exception as e:
                    stats['errors'].append(f"Node {node_id}: {str(e)}")

            # Step 3: Create relationships
            print(f"   Creating {G.number_of_edges()} relationships...")
            for source, target, edge_data in G.edges(data=True):
                try:
                    clean_source = source.strip('"')
                    clean_target = target.strip('"')
                    weight = float(edge_data.get('weight', 1.0))
                    description = edge_data.get('description', '')
                    source_chunks = edge_data.get('source_id', '')  # Chunk IDs from GraphML
                    relation_type = edge_data.get('relation_type', '')

                    # Un graphe extrait sous ontologie porte un predicat typé
                    # (cf. nano_graphrag/ontology.py) ; il devient le label de
                    # l'arete. Sans ontologie, on retombe sur RELATED_TO et le
                    # graphe reste identique a l'existant.
                    label = relation_label(relation_type, relation_vocabulary)

                    # Per data-model.md: relationship uses book_dir (short name), not book_id
                    # Un label Neo4j ne peut pas etre parametre : il est
                    # interpole, donc assaini en amont par relation_label().
                    await session.run(
                        f"""
                        MATCH (s:Entity {{id: $source}})
                        MATCH (t:Entity {{id: $target}})
                        MERGE (s)-[r:{label}]->(t)
                        SET r.weight = $weight,
                            r.description = $description,
                            r.relation_type = $relation_type,
                            r.source_id = $source_chunks,
                            r.book_dir = $book_dir
                        """,
                        source=namespaced(clean_source, entity_namespace),
                        target=namespaced(clean_target, entity_namespace),
                        weight=weight,
                        description=description,
                        relation_type=relation_type,
                        book_dir=short_book_dir,
                        source_chunks=source_chunks
                    )
                    stats.setdefault('edge_labels', {})
                    stats['edge_labels'][label] = stats['edge_labels'].get(label, 0) + 1
                    stats['edges_processed'] += 1
                except Exception as e:
                    stats['errors'].append(f"Edge {source}->{target}: {str(e)}")

            # Step 4: Sync community reports
            community_file = book_path / "kv_store_community_reports.json"
            if community_file.exists():
                print("   Syncing community reports...")
                with open(community_file) as f:
                    communities = json.load(f)

                for comm_id, comm_data in communities.items():
                    try:
                        # comm_data is typically a string with the report
                        report_text = comm_data if isinstance(comm_data, str) else json.dumps(comm_data)

                        await session.run(
                            """
                            MERGE (c:Community {id: $comm_id, book_id: $book_id})
                            SET c.report = $report,
                                c.source_id = $book_id
                            WITH c
                            MATCH (b:BOOK {id: $book_id})
                            MERGE (b)-[:HAS_COMMUNITY]->(c)
                            """,
                            comm_id=comm_id,
                            book_id=book_id,
                            report=report_text[:5000]  # Truncate long reports
                        )
                        stats['communities_synced'] += 1
                    except Exception as e:
                        stats['errors'].append(f"Community {comm_id}: {str(e)}")

            # Step 5: Index text chunks (MDM - no content, just mapping to book)
            # Content stays in filesystem, Neo4j is the index
            chunks_file = book_path / "kv_store_text_chunks.json"
            if chunks_file.exists():
                print("   Indexing text chunks (MDM)...")
                with open(chunks_file) as f:
                    chunks = json.load(f)

                # Batch index for performance
                chunk_ids = list(chunks.keys())
                batch_size = 500
                for i in range(0, len(chunk_ids), batch_size):
                    batch = chunk_ids[i:i + batch_size]
                    try:
                        await session.run(
                            """
                            UNWIND $chunk_ids as chunk_id
                            MERGE (ch:Chunk {id: chunk_id})
                            SET ch.book_filesystem_id = $filesystem_id,
                                ch.indexed_at = datetime()
                            REMOVE ch.content
                            WITH ch
                            MATCH (b:BOOK {filesystem_id: $filesystem_id})
                            MERGE (b)-[:HAS_CHUNK]->(ch)
                            """,
                            chunk_ids=batch,
                            filesystem_id=short_book_dir
                        )
                        stats['chunks_synced'] += len(batch)
                    except Exception as e:
                        stats['errors'].append(f"Chunk batch {i}: {str(e)}")

            # Step 5.5: Create Entity→Chunk relationships based on source_id
            print("   Creating Entity→Chunk relationships...")
            entity_chunk_result = await session.run(
                """
                MATCH (e:Entity)
                WHERE e.book_dir = $book_dir AND e.source_id IS NOT NULL AND e.source_id <> ''
                WITH e, split(e.source_id, '<SEP>') as chunk_ids
                UNWIND chunk_ids as chunk_id_raw
                WITH e, trim(chunk_id_raw) as chunk_id
                WHERE chunk_id <> ''
                MATCH (c:Chunk {id: chunk_id})
                MERGE (e)-[r:EXTRACTED_FROM]->(c)
                SET r.created_at = datetime()
                RETURN count(r) as relationships_created
                """,
                book_dir=short_book_dir
            )
            record = await entity_chunk_result.single()
            stats['entity_chunk_links'] = record['relationships_created'] if record else 0

            # Step 6: Create inter-book links (using book_dir per data-model.md)
            # Rapprochement sur `name` (le libelle) et non `id`, qui porte
            # desormais le prefixe de corpus ; borne au meme corpus pour ne pas
            # relier les entites Enssib a celles du corpus litteraire.
            print("   Creating inter-book entity links...")
            inter_book_result = await session.run(
                """
                MATCH (new_entity:Entity {book_dir: $book_dir})
                MATCH (existing:Entity)
                WHERE existing.book_dir <> $book_dir
                AND toLower(new_entity.name) = toLower(existing.name)
                AND ($corpus IS NULL OR existing.corpus = $corpus)
                MERGE (new_entity)-[r:SAME_AS]->(existing)
                SET r.inter_book = true,
                    r.created_at = datetime()
                RETURN count(r) as link_count
                """,
                book_dir=short_book_dir,
                corpus=entity_namespace
            )
            record = await inter_book_result.single()
            stats['inter_book_links'] = record['link_count'] if record else 0

        return stats



# Label par defaut d'un graphe extrait sans ontologie.
DEFAULT_RELATION_LABEL = "RELATED_TO"
_LABEL_RE = re.compile(r"[^A-Z0-9_]")


def relation_label(relation_type: str, allowed: Optional[set] = None) -> str:
    """Transforme un predicat d'ontologie en label Neo4j sur.

    Un label ne peut pas etre passe en parametre Cypher : il est interpole
    dans la requete. Cette fonction est donc la frontiere d'assainissement -
    tout caractere hors [A-Z0-9_] est elimine.

    `allowed` restreint au vocabulaire de l'ontologie active : un predicat
    invente par le modele retombe sur RELATED_TO plutot que de creer un label
    parasite. Le predicat brut reste lisible dans la propriete relation_type.
    """
    if not relation_type:
        return DEFAULT_RELATION_LABEL
    import unicodedata
    # « situé_dans_le_temps » doit donner SITUE_DANS_LE_TEMPS, pas SITU_DANS_LE_TEMPS.
    ascii_type = unicodedata.normalize("NFKD", relation_type).encode("ascii", "ignore").decode()
    label = _LABEL_RE.sub("_", ascii_type.strip().upper()).strip("_")
    label = re.sub(r"_+", "_", label)
    if not label or label[0].isdigit():
        return DEFAULT_RELATION_LABEL
    if allowed is not None and label not in allowed:
        return DEFAULT_RELATION_LABEL
    return label


def namespaced(entity_id: str, corpus: Optional[str]) -> str:
    """Prefixe un identifiant d'entite par son corpus.

    Sans prefixe, `MERGE (e:Entity {id})` fusionne les homonymes de deux
    corpus heberges dans la meme instance Neo4j : l'entite DONNEES d'un
    entretien Enssib et celle d'un roman deviennent le meme noeud, et
    `book_dir` est ecrase par la derniere synchronisation. Le filtre `genre`
    ne protege que l'affichage, pas le graphe.

    Le prefixe est opt-in pour ne pas renumeroter les corpus deja en base.
    """
    return f"{corpus}::{entity_id}" if corpus else entity_id


def load_extra_properties(metadata_path: Optional[str]) -> Dict[str, Any]:
    """Aplatit un metadata.json en proprietes scalaires pour le noeud BOOK.

    On ne garde que ce qui qualifie le document (manifeste) et ce qui trace
    l'extraction (ontologie, modele, carbone). Le detail du graphe est deja
    dans Neo4j, inutile de le dupliquer.
    """
    if not metadata_path:
        return {}
    m = json.loads(Path(metadata_path).read_text(encoding="utf-8"))
    extra: Dict[str, Any] = {}
    for k in ("type", "titre", "institution", "date", "nature", "origine",
              "source", "ligne_manifeste", "n_chars", "modele", "duree_s"):
        if m.get(k) not in (None, ""):
            extra[k] = m[k]
    onto = m.get("ontologie") or {}
    if onto.get("version"):
        extra["ontologie_version"] = str(onto["version"])
    carbone = m.get("carbone") or {}
    if carbone:
        extra["kgCO2eq"] = sum(v.get("kgCO2eq", 0.0) for v in carbone.values())
        extra["kWh"] = sum(v.get("kWh", 0.0) for v in carbone.values())
        extra["llm_requests"] = sum(v.get("requests", 0) for v in carbone.values())
    return extra


def load_relation_vocabulary(ontology_path: Optional[str]) -> Optional[set]:
    """Labels autorises, derives des relations declarees par l'ontologie."""
    if not ontology_path:
        return None
    data = json.loads(Path(ontology_path).read_text(encoding="utf-8"))
    vocab = set()
    for rel in data.get("relations", []):
        for name in (rel.get("name"), rel.get("inverse")):
            if name:
                vocab.add(relation_label(name))
    return vocab or None


async def sync_book_to_neo4j(
    book_dir: str,
    title: str,
    author: str,
    genre: Optional[str] = None,
    ontology: Optional[str] = None,
    entity_namespace: Optional[str] = None,
    metadata: Optional[str] = None
) -> Dict[str, Any]:
    """Main sync function."""
    service = Neo4jSyncService()

    try:
        # Verify connection
        print("\n🔌 Connecting to Neo4j...")
        if not await service.verify_connection():
            raise ConnectionError("Could not connect to Neo4j. Check NEO4J_URI, NEO4J_USER, NEO4J_PASSWORD env vars.")

        print("   Connected!")

        # Sync
        relation_vocabulary = load_relation_vocabulary(ontology)
        if relation_vocabulary:
            print(f"   Ontologie : {len(relation_vocabulary)} predicats autorises")
        if entity_namespace:
            print(f"   Corpus isole : entites prefixees '{entity_namespace}::'")
        extra = load_extra_properties(metadata)
        if extra:
            print(f"   Metadonnees : {len(extra)} proprietes sur le noeud BOOK")
        # Titre et auteur peuvent venir du metadata.json : un titre avec une
        # apostrophe ou une parenthese ne survit pas a un shell distant.
        if not title and extra.get("titre"):
            title = extra["titre"]
        if not author:
            author = extra.get("institution") or ("Enssib - entretien" if extra.get("type") == "entretien" else "Enssib")
        if not title:
            raise ValueError("--title requis (ou un metadata.json portant 'titre')")
        stats = await service.sync_book(
            book_dir, title, author, genre, relation_vocabulary, entity_namespace, extra
        )

        return stats

    finally:
        await service.close()


def create_parser() -> argparse.ArgumentParser:
    """Create argument parser."""
    parser = argparse.ArgumentParser(
        description='Sync processed book data to Neo4j',
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
Examples:
  # Sync a specific book directory
  python -m cli.sync_to_neo4j --book-dir /path/to/la_maison_vide_laurent_mauvignier --title "La Maison Vide" --author "Laurent Mauvignier"

  # List available books to sync
  python -m cli.sync_to_neo4j --list

Environment:
  NEO4J_URI        Neo4j connection URI (default: bolt://localhost:7687)
  NEO4J_USER       Neo4j username (default: neo4j)
  NEO4J_PASSWORD   Neo4j password (required)
        """
    )

    parser.add_argument('--book-dir', '-d', help='Path to processed book directory')
    parser.add_argument('--title', '-t', help='Book title')
    parser.add_argument('--author', '-a', help='Author name')
    parser.add_argument('--genre', '-g', help='Literary genre (optional)')
    parser.add_argument('--namespace-entities', '-n', metavar='CORPUS',
                        help="Prefixe les identifiants d'entites par ce corpus et borne "
                             "les liens SAME_AS au meme corpus. Indispensable des que "
                             "plusieurs corpus partagent une instance Neo4j.")
    parser.add_argument('--metadata', '-m',
                        help="metadata.json produit par l'ingestion : ses champs scalaires "
                             "sont poses sur le noeud BOOK (nature, origine, date, carbone...)")
    parser.add_argument('--ontology', '-o',
                        help="Chemin d'une ontologie JSON : restreint les labels de relation "
                             "a son vocabulaire (sinon tous les predicats extraits sont acceptes)")
    parser.add_argument('--list', '-l', action='store_true', help='List available books in book_data directory')

    return parser


def list_available_books():
    """List books available for syncing."""
    book_data = Path(BOOK_DATA_DIR)

    if not book_data.exists():
        print(f"❌ Book data directory not found: {BOOK_DATA_DIR}")
        return

    print(f"\n📂 Available books in {BOOK_DATA_DIR}:")
    print(f"{'='*60}")

    for d in sorted(book_data.iterdir()):
        if d.is_dir():
            graphml = d / "graph_chunk_entity_relation.graphml"
            if graphml.exists():
                # Count entities
                try:
                    G = nx.read_graphml(str(graphml))
                    print(f"   📖 {d.name}")
                    print(f"      Entities: {G.number_of_nodes()}, Relations: {G.number_of_edges()}")
                except:
                    print(f"   📖 {d.name} (error reading GraphML)")
            else:
                print(f"   ⚠️  {d.name} (no GraphML file)")


def main():
    """Main entry point."""
    parser = create_parser()
    args = parser.parse_args()

    if args.list:
        list_available_books()
        return

    # Validate arguments
    if not args.book_dir:
        parser.error("--book-dir is required")
    if not args.title and not args.metadata:
        parser.error("--title is required (or --metadata)")
    if not args.author and not args.metadata:
        parser.error("--author is required (or --metadata)")

    # Run sync
    stats = asyncio.run(sync_book_to_neo4j(
        book_dir=args.book_dir,
        title=args.title,
        author=args.author,
        genre=args.genre,
        ontology=args.ontology,
        entity_namespace=args.namespace_entities,
        metadata=args.metadata
    ))

    # Print results
    print(f"\n{'='*60}")
    print(f"✅ Sync completed!")
    print(f"   Book ID: {stats['book_id']}")
    print(f"   Entities synced: {stats['nodes_processed']}")
    print(f"   Relationships synced: {stats['edges_processed']}")
    print(f"   Communities synced: {stats['communities_synced']}")
    print(f"   Chunks synced: {stats['chunks_synced']}")
    print(f"   Entity→Chunk links: {stats.get('entity_chunk_links', 0)}")
    print(f"   Inter-book links: {stats.get('inter_book_links', 0)}")

    if stats['errors']:
        print(f"\n⚠️  Errors ({len(stats['errors'])}):")
        for err in stats['errors'][:5]:
            print(f"      - {err}")
        if len(stats['errors']) > 5:
            print(f"      ... and {len(stats['errors']) - 5} more")

    print(f"{'='*60}")


if __name__ == '__main__':
    main()
