# web/ : interface Next.js

```bash
npm ci && cp .env.example .env.local
npm run dev        # http://localhost:3000 ; éditeur d'ontologie sur /ontologie
```

- `src/app/page.tsx` → `components/CorpusExplorer.tsx` : graphe 3D (`GraphVisualization3DForce.tsx`), requêtes
  (`QueryInterface.tsx`), provenance jusqu'au chunk (`TextChunkModal.tsx`).
- `src/app/ontologie/` → `components/OntologyEditor.tsx` (+ `ExtractionPreview.tsx`, `OntologyMini.tsx`,
  `GraphVisualizationD3.tsx`), modèle et validation dans `src/lib/ontology/schema.ts`, palette dérivée de
  l'ontologie active dans `src/lib/ontology/registry.ts`.
- `src/app/api/*` : proxys vers l'API ; la clé admin reste côté serveur (`src/lib/ontology/storage.ts`).

Les jetons de thème s'appellent `srag-*` (`tailwind.config.js`, `globals.css`).
