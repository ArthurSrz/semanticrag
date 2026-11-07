// Non-régression du repérage des entités dans les réponses. Lancer : node scripts/check-entity-match.mjs
import assert from 'node:assert/strict'
import { findMentions } from '../src/lib/utils/entityMatch.ts'

const names = ['PERSONNE B', 'PERSONNE D', 'PERSONNE 1', 'PERSONNE 10', 'ACTIVITE DE RECHERCHE', "L'INSERM"]
const hits = (text) => findMentions(text, names).map(m => [text.slice(m.start, m.end), names[m.index]])

// « personne » seul ne désigne personne ; Personne D en gras est bien Personne D
assert.deepEqual(hits('La personne interrogée est **Personne D**.'), [['Personne D', 'PERSONNE D']])
// pas de chevauchement 1 / 10, accents et casse ignorés, apostrophe et parenthèse comme bornes
assert.deepEqual(hits('(Personne 10) et Personne 1, activité de recherche'), [
  ['Personne 10', 'PERSONNE 10'], ['Personne 1', 'PERSONNE 1'], ['activité de recherche', 'ACTIVITE DE RECHERCHE'],
])
assert.deepEqual(hits("selon l'Inserm"), [["l'Inserm", "L'INSERM"]])
assert.deepEqual(hits('PERSONNE_D'), [['PERSONNE_D', 'PERSONNE D']])
console.log('ok')
