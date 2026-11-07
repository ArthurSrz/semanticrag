'use client'

interface Book { id: string; name: string }

/**
 * Sous-corpus : un ou plusieurs documents interrogés ensemble.
 * Un seul document coché = requête simple ; plusieurs = une réponse par document.
 */
export default function DocumentPicker({
  books,
  checked,
  onChange,
  disabled,
  className = '',
}: {
  books: Book[]
  checked: string[]
  onChange: (ids: string[]) => void
  disabled?: boolean
  className?: string
}) {
  const label =
    checked.length === 0 ? 'Aucun document'
    : checked.length === 1 ? (books.find(b => b.id === checked[0])?.name ?? checked[0])
    : checked.length === books.length ? `Tout le catalogue (${books.length})`
    : `${checked.length} documents`

  // L'ordre des cases est celui du catalogue ; le premier coché sert de document principal.
  const toggle = (id: string) => {
    const next = checked.includes(id) ? checked.filter(c => c !== id) : [...checked, id]
    if (next.length) onChange(books.map(b => b.id).filter(b => next.includes(b)))
  }

  return (
    <details className={`relative ${disabled ? 'pointer-events-none opacity-50' : ''} ${className}`} data-tour="documents"
      ref={el => {
        if (!el) return
        if (disabled) el.open = false
        // se referme au clic à l'extérieur et avec Échap
        const close = (e: Event) => {
          if (e instanceof KeyboardEvent ? e.key === 'Escape' : !el.contains(e.target as Node)) el.open = false
        }
        document.addEventListener('mousedown', close)
        document.addEventListener('keydown', close)
        return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close) }
      }}>
      <summary className="srag-input cursor-pointer list-none truncate pr-6" title="Choisir les documents interrogés">
        {label}
        <span className="absolute right-2 top-1/2 -translate-y-1/2 text-srag-muted">▾</span>
      </summary>
      <div className="absolute z-40 mt-1 w-72 max-h-80 overflow-y-auto srag-panel p-2 shadow-srag-lg">
        <div className="flex gap-2 border-b border-srag-border pb-2 mb-2 text-xs">
          <button type="button" className="srag-btn-ghost px-2 py-1" onClick={() => onChange(books.map(b => b.id))}>
            Tout cocher
          </button>
          <button type="button" className="srag-btn-ghost px-2 py-1" onClick={() => books[0] && onChange([checked[0] ?? books[0].id])}>
            Un seul
          </button>
        </div>
        {books.map(book => (
          <label key={book.id} className="flex items-center gap-2 px-1 py-1 text-sm text-srag-light-muted hover:text-srag-light cursor-pointer">
            <input type="checkbox" checked={checked.includes(book.id)} onChange={() => toggle(book.id)} />
            <span className="truncate">{book.name}</span>
          </label>
        ))}
      </div>
    </details>
  )
}
