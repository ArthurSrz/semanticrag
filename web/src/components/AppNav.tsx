'use client'

/**
 * Navigation commune aux trois vues de l'outil : Graphe · Construire · Évaluer.
 *
 * Même place et même forme dans l'en-tête de l'explorateur et dans celui de l'atelier
 * d'ontologie ; la vue courante est soulignée. Les couleurs sont héritées du parent
 * (currentColor) : le composant sert tel quel sur le fond noir de l'explorateur et dans
 * les deux thèmes de l'atelier.
 */
export type AppView = 'graphe' | 'construire' | 'evaluer'

const VIEWS: Array<[AppView, string, string]> = [
  ['graphe', 'Graphe', '/'],
  ['construire', 'Construire', '/ontologie'],
  ['evaluer', 'Évaluer', '/ontologie?vue=evaluer'],
]

export default function AppNav({ current, onNavigate, className = '' }: {
  current: AppView
  /** Dans l'atelier : passer de Construire à Évaluer sans recharger la page (ni perdre le brouillon). */
  onNavigate?: (view: 'construire' | 'evaluer') => void
  className?: string
}) {
  return (
    <nav aria-label="Vues" data-tour="navigation" className={`flex shrink-0 items-center gap-4 text-sm ${className}`}>
      {VIEWS.map(([view, label, href]) => (
        <a key={view} href={href} aria-current={current === view ? 'page' : undefined}
          onClick={(e) => {
            // Ctrl/⌘ + clic garde le comportement du lien (nouvel onglet).
            if (!onNavigate || view === 'graphe' || e.metaKey || e.ctrlKey) return
            e.preventDefault()
            onNavigate(view)
          }}
          className={`border-b-2 py-1 ${current === view ? 'border-current font-semibold' : 'border-transparent opacity-60 hover:opacity-100'}`}>
          {label}
        </a>
      ))}
    </nav>
  )
}
