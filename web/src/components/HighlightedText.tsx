'use client'

import { useState, type ReactNode } from 'react'
import { findMentions } from '@/lib/utils/entityMatch'

interface EntityMatch {
  id: string
  type: string
  color: string
  score: number
  description?: string
}

interface HighlightedTextProps {
  text: string
  entities: EntityMatch[]
  className?: string
  onEntityClick?: (entity: EntityMatch) => void
  /** survol d'une entité (null en sortie) : sert à allumer le nœud dans le graphe */
  onEntityHover?: (entity: EntityMatch | null) => void
  showTooltip?: boolean
}

/**
 * Réponse du GraphRAG en markdown léger, avec les entités du graphe repérées dans le texte :
 * couleur de leur classe, type entre parenthèses à la première mention, survol et clic reliés au graphe.
 */
export default function HighlightedText({
  text,
  entities,
  className = '',
  onEntityClick,
  onEntityHover,
  showTooltip = true,
}: HighlightedTextProps) {
  const [hovered, setHovered] = useState<{ entity: EntityMatch; x: number; y: number } | null>(null)

  const names = entities.map(e => e.id)
  const typed = new Set<string>() // entités dont le type a déjà été affiché
  let key = 0

  const entitySpan = (label: string, entity: EntityMatch): ReactNode => {
    const firstMention = !typed.has(entity.id)
    typed.add(entity.id)
    return (
      <span
        key={key++}
        className="cursor-pointer border-b border-dotted rounded-sm px-0.5"
        style={{
          color: entity.color,
          borderBottomColor: entity.color,
          backgroundColor: `color-mix(in srgb, ${entity.color} 12%, transparent)`,
        }}
        onMouseEnter={e => {
          const r = e.currentTarget.getBoundingClientRect()
          if (showTooltip) setHovered({ entity, x: r.left + r.width / 2, y: r.top - 8 })
          onEntityHover?.(entity)
        }}
        onMouseLeave={() => {
          setHovered(null)
          onEntityHover?.(null)
        }}
        onClick={e => {
          e.preventDefault()
          e.stopPropagation()
          onEntityClick?.(entity)
        }}
      >
        {label}
        {firstMention && entity.type && (
          <span className="ml-1 text-[0.7em] font-normal opacity-75">({entity.type})</span>
        )}
      </span>
    )
  }

  /** Texte brut d'un segment, entités repérées. */
  const withEntities = (segment: string): ReactNode[] => {
    const out: ReactNode[] = []
    let last = 0
    for (const m of findMentions(segment, names)) {
      if (m.start > last) out.push(segment.slice(last, m.start))
      out.push(entitySpan(segment.slice(m.start, m.end), entities[m.index]))
      last = m.end
    }
    if (last < segment.length) out.push(segment.slice(last))
    return out
  }

  /** Gras d'abord, entités ensuite : une entité en **gras** reste repérée. */
  const inline = (line: string): ReactNode[] =>
    line.split(/(\*\*.+?\*\*)/g).flatMap((part): ReactNode[] =>
      part.startsWith('**') && part.endsWith('**') && part.length > 4
        ? [<strong key={key++} className="font-semibold text-srag-light">{withEntities(part.slice(2, -2))}</strong>]
        : withEntities(part),
    )

  const blocks = text.split('\n').map((raw, i) => {
    const line = raw.trim()
    const heading = line.match(/^(#{1,4})\s*(.+)$/)
    const bullet = line.match(/^[-*]\s+(.+)$/)
    const numbered = line.match(/^\d+\.\s+(.+)$/)

    if (heading) {
      const size = ['text-xl', 'text-lg', 'text-base', 'text-sm'][heading[1].length - 1]
      return <div key={i} className={`${size} font-semibold text-srag-light mt-3 mb-1`}>{inline(heading[2])}</div>
    }
    if (bullet) return <li key={i} className="ml-4 text-srag-light-muted">{inline(bullet[1])}</li>
    if (numbered) return <li key={i} className="ml-4 text-srag-light-muted list-decimal">{inline(numbered[1])}</li>
    if (line === '') return <br key={i} />
    return <p key={i} className="text-srag-light-muted mb-2">{inline(line)}</p>
  })

  return (
    <div className={`relative ${className}`}>
      <div className="text-sm leading-relaxed">{blocks}</div>

      {showTooltip && hovered && (
        <div
          className="fixed z-50 bg-srag-secondary border border-srag-border rounded-srag-md text-xs shadow-srag-lg p-3 w-[250px] max-h-36 overflow-y-auto pointer-events-none"
          style={{
            left: Math.max(10, Math.min(hovered.x - 125, window.innerWidth - 260)),
            top: hovered.y - 15,
            transform: 'translateY(-100%)',
          }}
        >
          <div className="text-srag-light font-medium mb-1 break-words">{hovered.entity.id}</div>
          <div className="flex items-center text-srag-light-muted mb-1">
            <span className="w-2.5 h-2.5 rounded-full mr-2" style={{ backgroundColor: hovered.entity.color }} />
            {hovered.entity.type}
          </div>
          {hovered.entity.description && (
            <div className="text-srag-muted leading-relaxed">{hovered.entity.description.split('<SEP>')[0]}</div>
          )}
          <div className="text-srag-muted mt-2">Cliquer pour ouvrir la fiche</div>
        </div>
      )}

      {entities.length > 0 && (
        <div className="mt-3 pt-2 border-t border-srag-border">
          <div className="text-xs text-srag-muted mb-2">Entités mobilisées :</div>
          <div className="flex flex-wrap gap-2">
            {entities.slice(0, 8).map(entity => (
              <button
                key={entity.id}
                className="flex items-center text-xs hover:bg-srag-dark-hover rounded-srag-sm px-2 py-1"
                onClick={() => onEntityClick?.(entity)}
                onMouseEnter={() => onEntityHover?.(entity)}
                onMouseLeave={() => onEntityHover?.(null)}
                title={`${entity.type} : ${entity.id}`}
              >
                <span className="w-2 h-2 rounded-full mr-1.5" style={{ backgroundColor: entity.color }} />
                <span style={{ color: entity.color }} className="font-medium">
                  {entity.id.length > 20 ? entity.id.substring(0, 20) + '…' : entity.id}
                </span>
              </button>
            ))}
            {entities.length > 8 && (
              <div className="text-xs text-srag-muted px-2 py-1">+{entities.length - 8} autres</div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
