/**
 * Couleur et libellé des entités citées dans une réponse : les mêmes que ceux des nœuds du graphe,
 * tirés du registre d'affichage de l'ontologie active (principe 5, interprétabilité de bout en bout).
 */
import { BORGES_REGISTRY, normalizeType, type DisplayRegistry } from '@/lib/ontology/registry'

interface EntityColorInfo {
  id: string
  /** libellé de la classe dans l'ontologie (Acteur, Activité, Document…) */
  type: string
  color: string
  score: number
  description?: string
}

const FALLBACK_COLOR = '#a8a8a8'

export class ColorService {
  enrichEntitiesWithColors(
    entities: Array<{ id: string; type: string; description?: string; score: number }>,
    registry: DisplayRegistry = BORGES_REGISTRY,
  ): EntityColorInfo[] {
    return entities.map(entity => {
      const label = registry.labels[normalizeType(entity.type)] ?? entity.type
      return {
        id: entity.id,
        type: label,
        color: registry.colors[label] ?? FALLBACK_COLOR,
        score: entity.score,
        description: entity.description,
      }
    })
  }
}

export const colorService = new ColorService()
export type { EntityColorInfo }
