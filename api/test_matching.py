"""Non-régression : rattachement des entités par nom exact (bug « personne D » affichée « personne B »).
Lancer : python api/test_matching.py
"""
import networkx as nx

from reconciliation_api import attach_isolated_to_document, enrich_nodes_with_graphml, enrich_relationships_with_graphml, name_key


def graph():
    G = nx.Graph()
    for n in ['"PERSONNE B"', '"PERSONNE D"', '"PERSONNE 1"', '"PERSONNE 10"', '"INSERM"']:
        G.add_node(n, entity_name=n, entity_type='"ACTEUR"', description=f'desc {n}', source_id='chunk-1')
    G.add_edge('"PERSONNE D"', '"INSERM"', description='travaille à', source_id='chunk-2', weight=1)
    return G


def test():
    G = graph()
    assert name_key('"Personne  d"') == 'PERSONNE D'

    nodes = enrich_nodes_with_graphml(G, ['PERSONNE D', 'PERSONNE 1', 'PERSONNE', 'AUTRE DOC'], book_id='e2')
    assert [n['name'] for n in nodes] == ['PERSONNE D', 'PERSONNE 1'], nodes
    assert nodes[0]['description'] == 'desc PERSONNE D'

    rels = enrich_relationships_with_graphml(G, [
        {'source': 'PERSONNE D', 'target': 'INSERM'},          # arête du document
        {'source': 'PERSONNE B', 'target': 'INSERM'},          # voisin Neo4j d'un autre entretien
        {'source': 'PERSONNE D', 'target': 'COMMUNAUTE 3', 'is_community_link': True},
    ], book_id='e2')
    assert [(r['source'], r['target']) for r in rels] == [('PERSONNE D', 'INSERM'), ('PERSONNE D', 'COMMUNAUTE 3')]
    assert rels[0]['graphml_source_chunks'] == 'chunk-2'

    # une entité citée sans relation est rattachée à son document, pas affichée orpheline ni masquée
    nodes = [{'id': 'PERSONNE D'}, {'id': 'INSERM'}, {'id': 'PERSONNE 1'}]
    rels = [{'source': 'PERSONNE D', 'target': 'INSERM'}]
    attach_isolated_to_document(nodes, rels, 'e2')
    assert nodes[-1]['id'] == 'DOC::e2' and rels[-1] == {**rels[-1], 'source': 'PERSONNE 1', 'target': 'DOC::e2'}
    assert len(rels) == 2


def test_hints():
    from nano_graphrag.ontology import Ontology, render_prompt
    onto = Ontology.from_dict({'version': '0', 'classes': [{'name': 'Acteur'}], 'relations': []})
    plain = render_prompt(onto, 'texte')
    hinted = render_prompt(onto, 'texte', hints='"X" est un Acteur')
    assert "Corrections de l'utilisateur" not in plain
    assert hinted.index('"X" est un Acteur') < hinted.index('-Donnees reelles-')




def test_predicate():
    from reconciliation_api import predicate_of
    assert predicate_of({'type': 'Le chercheur participe.', 'graphml_type': 'REALISE'}) == 'REALISE'
    assert predicate_of({'type': 'A_UNE_OPINION_SUR'}) == 'A_UNE_OPINION_SUR'
    assert predicate_of({'type': 'Une phrase de description.'}) == 'RELATED_TO'
    assert predicate_of({'type': 'porte_sur'}) == 'PORTE_SUR'
    assert predicate_of({'graphml_type': 'situé dans'}) == 'SITUE_DANS'


if __name__ == '__main__':
    test()
    test_hints()
    test_predicate()
    print('ok')
