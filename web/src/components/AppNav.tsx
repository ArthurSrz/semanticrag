'use client'

/**
 * Navigation commune aux trois vues de l'outil : Graphe · Ma lecture · Confronter.
 *
 * Même place et même forme dans l'en-tête de l'explorateur et dans celui de l'atelier
 * d'ontologie ; la vue courante est soulignée. Les couleurs sont héritées du parent
 * (currentColor) : le composant sert tel quel sur le fond noir de l'explorateur et dans
 * les deux thèmes de l'atelier.
 */
export type AppView = 'graphe' | 'construire' | 'evaluer'

const VIEWS: Array<[AppView, string, string]> = [
  ['graphe', 'Graphe', '/'],
  ['construire', 'Ma lecture', '/ontologie'],
  ['evaluer', 'Confronter', '/ontologie?vue=confronter'],
]

export default function AppNav({ current, onNavigate, className = '' }: {
  current: AppView
  /** Dans l'atelier : passer de « Ma lecture » à « Confronter » sans recharger la page (ni perdre le brouillon). */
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

/**
 * Identité de l'outil (logo, titre, sous-titre) : le même bloc, aux mêmes tailles, dans l'en-tête de
 * l'explorateur et dans celui de l'atelier, pour que rien ne bouge quand on passe d'une vue à l'autre.
 */
export function AppBrand({ title, subtitle, titleClassName = 'text-srag-light', subtitleClassName = 'text-srag-light-muted hidden md:block', logoColor = '#E8D5B7' }: {
  title: string
  subtitle: string
  titleClassName?: string
  subtitleClassName?: string
  logoColor?: string
}) {
  return (
    <>
      {/* Nested hexagons logo - matches favicon */}
      <svg className="w-6 h-6 md:w-8 md:h-8 flex-shrink-0" viewBox="0 0 32 32" fill="none" aria-hidden>
        <polygon points="16,1 29,8.5 29,23.5 16,31 3,23.5 3,8.5" fill="none" stroke={logoColor} strokeWidth="1.5"/>
        <polygon points="16,5 25,10.5 25,21.5 16,27 7,21.5 7,10.5" fill="none" stroke={logoColor} strokeWidth="1.2"/>
        <polygon points="16,9 21,12.5 21,19.5 16,23 11,19.5 11,12.5" fill="none" stroke={logoColor} strokeWidth="1"/>
        <polygon points="16,12.5 18.5,14 18.5,18 16,19.5 13.5,18 13.5,14" fill={logoColor}/>
      </svg>
      <div className="flex-1 min-w-0">
        <h1 className={`text-sm sm:text-lg md:text-display-mobile lg:text-display tracking-wide font-semibold ${titleClassName}`}>
          {title}
        </h1>
        {/* Deux lignes reservees : la barre garde la meme hauteur quel que soit le sous-titre. */}
        <p className={`mt-1 text-xs md:text-sm md:min-h-[2.5rem] italic max-w-2xl ${subtitleClassName}`}>
          {subtitle}
        </p>
      </div>
    </>
  )
}
