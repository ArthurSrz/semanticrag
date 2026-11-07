'use client'

import { DisplayRegistry, normalizeType } from '@/lib/ontology/registry'
import { fold } from '@/lib/utils/entityMatch'
import { downloadBlob, stamp } from '@/lib/utils/download'

/** Même entité : noms égaux à la casse, aux accents et aux guillemets près (jamais par sous-chaîne). */
// Clé de nom mise en cache : les accesseurs de couleur l'appellent pour chaque nœud × entité.
const keyCache = new Map<string, string>()
const nameKey = (v: unknown) => {
  const raw = String(v ?? '')
  let k = keyCache.get(raw)
  if (k === undefined) {
    k = fold(raw).replace(/["']/g, '').replace(/[_\s]+/g, ' ').trim()
    keyCache.set(raw, k)
  }
  return k
}
const sameName = (a: unknown, b: unknown) => nameKey(a) !== '' && nameKey(a) === nameKey(b)

import { useEffect, useRef, useState } from 'react'

import { isStructural, predicateColor, predicateLabel, predicateOf } from '@/lib/ontology/triples'

/** Classes de l'ontologie disposées en secteurs ; les documents restent au centre. */
const AUX_LABELS = new Set(['Documents', 'Livres', 'Communautés', 'Extraits'])
const SECTOR_RADIUS = 650
import TextChunkModal from './TextChunkModal'

interface Node {
  id: string
  docs?: number
  isDoc?: boolean
  depth?: number
  hub?: boolean
  label?: string
  type?: string
  degree?: number
  centrality_score?: number
  name?: string
  color?: string
}

interface Link {
  id?: string
  source: string | number
  target: string | number
  type?: string
  relation?: string
  // GraphML enriched metadata
  graphml_weight?: number
  graphml_description?: string
  graphml_source_chunks?: string
  graphml_order?: number
  has_graphml_metadata?: boolean
}

interface ReconciliationData {
  nodes: Array<{
    id: string
    labels: string[]
    properties: Record<string, any>
    degree: number
    centrality_score: number
  }>
  relationships: Array<{
    id: string
    type: string
    source: string
    target: string
    properties: Record<string, any>
  }>
}

interface DebugEntity {
  id: string
  name: string
  type: string
  rank: number
  score: number
}

interface DebugCommunity {
  id: string
  title: string
  relevance: number
}

interface DebugRelationship {
  source: string
  target: string
  description: string
}

interface DebugInfo {
  processing_phases: {
    entity_selection: {
      entities: DebugEntity[]
      duration_ms: number
      phase: string
    }
    community_analysis: {
      communities: DebugCommunity[]
      duration_ms: number
      phase: string
    }
    relationship_mapping: {
      relationships: DebugRelationship[]
      duration_ms: number
      phase: string
    }
  }
  animation_timeline: Array<{
    phase: string
    duration: number
    description: string
    entity_count?: number
    community_count?: number
    relationship_count?: number
  }>
}

interface GraphVisualization3DForceProps {
  reconciliationData?: ReconciliationData | null
  searchPath?: any
  debugInfo?: DebugInfo | null
  onNodeVisibilityChange?: (nodeIds: string[]) => void
  onNodeClick?: (nodeId: string, nodeLabel: string, bookId?: string) => void
  /** Palette et libelles derives de l'ontologie active ; palette par defaut sinon. */
  registry?: DisplayRegistry
  isProcessing?: boolean
  currentProcessingPhase?: string | null
  sidePanelOpen?: boolean
  /** Entité à allumer dans le graphe (survol d'une mention dans la réponse) ; `fly` y amène la caméra. */
  focusEntity?: { name: string; fly?: boolean } | null
  /** Mise en avant d'un sous-ensemble : relations (par id) ou classes ; le reste est estompé, jamais masqué. */
  filter?: { relIds?: Set<string>; classes?: Set<string> } | null
  /** Disposition : secteurs par classe (défaut), force libre, ou radiale depuis les documents. */
  layout?: 'classe' | 'libre' | 'radial'
  /** Taille des nœuds : degré, ou nombre de documents où l'entité apparaît. */
  sizeBy?: 'degre' | 'documents'
}

export default function GraphVisualization3DForce({
  reconciliationData,
  searchPath,
  debugInfo,
  onNodeVisibilityChange,
  onNodeClick,
  isProcessing,
  currentProcessingPhase,
  sidePanelOpen = false,
  registry,
  focusEntity = null,
  filter = null,
  layout = 'classe',
  sizeBy = 'degre',
}: GraphVisualization3DForceProps) {
  const layoutRef = useRef(layout)
  const sizeByRef = useRef(sizeBy)
  const containerRef = useRef<HTMLDivElement>(null)
  const graphRef = useRef<any>(null)
  const registryRef = useRef<DisplayRegistry | undefined>(registry)
  registryRef.current = registry
  const labelsGroupRef = useRef<any>(null) // étiquettes de secteur (classes) dans la scène
  const fitPendingRef = useRef(false) // recadrer quand la simulation se pose après un chargement
  const mousePosRef = useRef({ x: 0, y: 0 })  // Ref to avoid stale closure in click handler
  const [isLoading, setIsLoading] = useState(true)
  const [isGraphReady, setIsGraphReady] = useState(false)
  const [hoveredLink, setHoveredLink] = useState<Link | null>(null)
  const [pinnedLink, setPinnedLink] = useState<Link | null>(null)
  const [pinnedLinkPos, setPinnedLinkPos] = useState({ x: 0, y: 0 })
  const [mousePos, setMousePos] = useState({ x: 0, y: 0 })

  // Legend expand state for mobile
  const [isLegendExpanded, setIsLegendExpanded] = useState(false)

  // TextChunkModal state
  const [isChunkModalOpen, setIsChunkModalOpen] = useState(false)
  const [chunkModalData, setChunkModalData] = useState<{
    chunkText: string
    bookId?: string
    chunkId?: string
    relationshipInfo?: {
      sourceNode: string
      targetNode: string
      relationType: string
    }
  } | null>(null)

  // Color mapping for different node types
  const typeColors: Record<string, string> = {
    'Personnes': '#ff4757',
    'Lieux': '#00d2d3',
    'Événements': '#5352ed',
    'Concepts': '#7bed9f',
    'Organisations': '#ffa502',
    'Livres': '#ffd700',        // Bright gold - shiniest color
    'Communautés': '#ff69b4',   // Pink for communities
    'BOOK': '#ffd700',          // Bright gold - shiniest color
    'PERSON': '#ff4757',
    'GEO': '#00d2d3',
    'LOCATION': '#00d2d3',
    'EVENT': '#5352ed',
    'CONCEPT': '#7bed9f',
    'ORGANIZATION': '#ffa502',
    'Community': '#ff69b4',
    'default': '#dfe4ea'
  }

  // Map entity_type from Neo4j to French display labels for legend matching
  const entityTypeToFrench: Record<string, string> = {
    'PERSON': 'Personnes',
    'GEO': 'Lieux',
    'LOCATION': 'Lieux',
    'EVENT': 'Événements',
    'CONCEPT': 'Concepts',
    'ORGANIZATION': 'Organisations',
    'Book': 'Livres',
    'Community': 'Communautés',
    // Handle malformed entity_type values (with quotes or pipes from Neo4j)
    '("PERSON': 'Personnes',
    '|"PERSON': 'Personnes',
    '("GEO': 'Lieux',
    '|"GEO': 'Lieux',
    '("EVENT': 'Événements',
    '|"EVENT': 'Événements',
    '|EVENT': 'Événements',
    '("CONCEPT': 'Concepts',
    '|"CONCEPT': 'Concepts',
    '|CONCEPT': 'Concepts',
  }

  // Get the entity type from node data, prioritizing entity_type property
  const getEntityType = (node: ReconciliationData['nodes'][0]): string => {
    // Registre derive de l'ontologie : il fait foi quand il est fourni.
    if (registry) {
      if (node.properties?.entity_type) {
        const key = normalizeType(node.properties.entity_type)
        if (registry.labels[key]) return registry.labels[key]
      }
      if (node.labels?.includes('BOOK') || node.labels?.includes('Book') || String(node.id).startsWith('LIVRE_')) {
        return registry.labels.BOOK
      }
      if (node.labels?.includes('Community')) return registry.labels.COMMUNITY
      if (node.labels?.includes('Chunk') && registry.labels.CHUNK) return registry.labels.CHUNK
    }
    // First try entity_type property (most reliable for actual type)
    if (node.properties?.entity_type) {
      const rawType = node.properties.entity_type.toString().trim()
      const mapped = entityTypeToFrench[rawType]
      if (mapped) return mapped
      // If not mapped, return as-is (might be directly usable)
      return rawType
    }
    // Check if it's a Book node by labels or ID pattern
    if (node.labels?.includes('Book') || node.labels?.includes('BOOK') ||
        String(node.id).startsWith('LIVRE_')) {
      return 'Livres'
    }
    // Check for Community
    if (node.labels?.includes('Community')) {
      return 'Communautés'
    }
    // Then try the second label (first is usually "Entity")
    if (node.labels && node.labels.length > 1) {
      const secondLabel = node.labels[1]
      const mapped = entityTypeToFrench[secondLabel]
      if (mapped) return mapped
      return secondLabel
    }
    // Fall back to first label or default
    const firstLabel = node.labels?.[0] || 'default'
    return entityTypeToFrench[firstLabel] || firstLabel
  }

  // Get color for node based on its entity type
  const getNodeColor = (node: ReconciliationData['nodes'][0]): string => {
    const entityType = getEntityType(node)
    return registry?.colors[entityType] || typeColors[entityType] || typeColors.default
  }

  // Handle source navigation to open TextChunkModal
  const handleSourceNavigation = (sourceChunks: string, bookId?: string, relationshipInfo?: { sourceNode: string, targetNode: string, relationType: string }) => {
    console.log('🔗 Opening TextChunkModal with source chunks:', {
      sourceChunks: sourceChunks.substring(0, 100) + '...',
      bookId,
      relationshipInfo
    })

    setChunkModalData({
      chunkText: sourceChunks,
      bookId: bookId || 'unknown',
      chunkId: undefined, // We don't have chunk_id in this context
      relationshipInfo
    })
    setIsChunkModalOpen(true)
  }

  // Initialize 3D Force Graph
  useEffect(() => {
    const initGraph = async () => {
      console.log('🚀 Starting 3D Graph initialization...')
      if (!containerRef.current) {
        console.error('❌ Container ref not available for 3D graph')
        return
      }

      console.log('✅ Container ref available:', containerRef.current)

      try {
        console.log('🎨 Creating new ForceGraph3D instance...')
        // Dynamic import for client-side only
        const ForceGraph3D = (await import('3d-force-graph')).default
        // Initialize the graph with design principles
        const graph = new ForceGraph3D(containerRef.current)

        // Configure graph data and background
        graph.graphData({ nodes: [], links: [] })
        graph.backgroundColor('#000000')
        graph.showNavInfo(true)
        graph.onEngineStop(() => {
          if (!fitPendingRef.current) return
          fitPendingRef.current = false
          graph.zoomToFit(600, 60)
        })

        // Configure node appearance
        graph.nodeAutoColorBy('group')
        graph.nodeRelSize(9)
        graph.nodeResolution(8)
        graph.nodeVal((node: any) => node.val || 1)
        graph.nodeColor((node: any) => node.color || '#dfe4ea')
        graph.nodeLabel((node: any) => `${node.name || node.id}${node.group ? ` (${node.group})` : ''}`)
        // Les entités centrales de chaque classe sont nommées en permanence ; les autres au survol.
        const THREE = await import('three')
        graph.nodeThreeObjectExtend(true)
        graph.nodeThreeObject(((node: any) => {
          if (!node.hub) return false
          const canvas = document.createElement('canvas')
          canvas.width = 512; canvas.height = 64
          const ctx = canvas.getContext('2d')!
          ctx.font = '600 30px system-ui, sans-serif'
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
          ctx.fillStyle = '#ffffff'
          const text = String(node.name || node.id)
          ctx.fillText(text.length > 26 ? text.slice(0, 25) + '…' : text, 256, 32)
          const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false }))
          sprite.scale.set(300, 38, 1)
          sprite.position.set(0, -(16 + 11 * Math.cbrt(node.val || 1)), 0)
          return sprite
        }) as any)

        // Configure link appearance
        // Un prédicat = une couleur ; la flèche donne le sens (domaine → codomaine).
        graph.linkColor((link: any) => predicateColor(link.type))
        graph.linkWidth(1.2)
        graph.linkOpacity(0.55)
        graph.linkDirectionalArrowLength(5)
        graph.linkDirectionalArrowRelPos(1)
        graph.linkDirectionalArrowColor((link: any) => predicateColor(link.type))
        graph.linkLabel((link: any) => isStructural(link.type) ? 'extrait de ce document' : predicateLabel(predicateOf(link.type)))

        // Configure interactions
        graph.enablePointerInteraction(true)
        graph.onLinkHover((link: any) => {
          console.log('🎯 Link hover detected!', link)
          setHoveredLink(link || null)
        })

        // Configure link click handler for pinning tooltip
        graph.onLinkClick((link: any) => {
          console.log('📌 Link clicked!', link, 'at position:', mousePosRef.current)
          if (link) {
            // Helper to get source/target id regardless of whether it's an object or string
            const getNodeId = (node: any) => typeof node === 'object' ? node?.id : node

            // Toggle pin: if same link clicked, unpin; otherwise pin new link
            setPinnedLink(prev => {
              if (prev) {
                // Compare by source+target since links may not have id property
                const prevSource = getNodeId(prev.source)
                const prevTarget = getNodeId(prev.target)
                const linkSource = getNodeId(link.source)
                const linkTarget = getNodeId(link.target)
                if (prevSource === linkSource && prevTarget === linkTarget) {
                  return null  // Unpin if same link
                }
              }
              return link  // Pin new link
            })
            // Use mousePosRef to avoid stale closure - it always has current position
            const pos = mousePosRef.current
            setPinnedLinkPos({ x: pos.x || 200, y: pos.y || 200 })
          }
        })

        // Configure node click handler for chunk traceability
        graph.onNodeClick((node: any) => {
          if (onNodeClick && node) {
            console.log('🎯 Node clicked for chunk traceability:', node)
            const nodeLabel = node.name || node.label || node.id
            const bookId = node.bookId || node.book_id
            onNodeClick(node.id, nodeLabel, bookId)
          }
        })

        // Principe #4: Proper spacing between nodes for visibility of relationships
        // Configure forces to create book-centered topology: Books → Hubs → Sub-hubs → Periphery
        const chargeForce = graph.d3Force('charge')
        if (chargeForce) {
          chargeForce.strength((node: any) => {
            // Books have moderate repulsion but stay central
            const isBook = node.group === 'Livres' || node.group === 'BOOK' || String(node.id).startsWith('LIVRE_')
            if (isBook) return -200  // Books moderate repulsion for better balance

            // High-degree nodes (hubs) have stronger repulsion for good spreading
            const degree = node.val || 1
            if (degree > 10) return -400  // Hubs moderate separation to reduce spiral effect
            if (degree > 5) return -500  // Sub-hubs moderate separation

            // Regular nodes have moderate repulsion for natural distribution
            return -600  // Balanced repulsion to avoid excessive spiral effect
          })
        }

        const linkForce = graph.d3Force('link')
        if (linkForce) {
          linkForce
            .distance((link: any) => {
              // Balanced distances for good visibility without excessive spiral effect
              const sourceIsBook = link.source.group === 'Livres' || link.source.group === 'BOOK' || String(link.source.id).startsWith('LIVRE_')
              const targetIsBook = link.target.group === 'Livres' || link.target.group === 'BOOK' || String(link.target.id).startsWith('LIVRE_')

              if (sourceIsBook || targetIsBook) return 400  // Books to first-hop: balanced distance

              // Hub-to-hub connections: moderate spacing for good structure
              const sourceDegree = link.source.val || 1
              const targetDegree = link.target.val || 1
              if (sourceDegree > 10 && targetDegree > 10) return 500  // Hub networks well spread
              if (sourceDegree > 5 && targetDegree > 5) return 450    // Sub-hub networks

              // Regular connections: good distance for multi-hop visibility
              return 550  // Extended range without spiral artifacts
            })
            .strength(0.7)  // Stronger links to maintain structural cohesion and reduce spiral
        }

        // Add center force to keep books gravitating toward center
        const d3 = await import('d3-force')
        graph.d3Force('center', d3.forceCenter(0, 0).strength(0.1))

        // Principe 2 et 3 : documents au centre, chaque classe de l'ontologie dans son secteur.
        // La structure ontologique devient lisible : les arêtes entre secteurs sont les prédicats instanciés.
        const d33 = await import('d3-force-3d')
        const anchor = (node: any) => {
          const legend = registryRef.current?.legend ?? []
          const classes = legend.map((l) => l.label).filter((l) => !AUX_LABELS.has(l))
          if (AUX_LABELS.has(node.group) || String(node.id).startsWith('LIVRE_') || String(node.id).startsWith('DOC::')) return { x: 0, y: 0 }
          const i = classes.indexOf(node.group)
          const n = Math.max(classes.length, 1)
          const angle = (i < 0 ? n : i) * (2 * Math.PI / n) - Math.PI / 2
          const r = i < 0 ? SECTOR_RADIUS * 1.4 : SECTOR_RADIUS
          return { x: Math.cos(angle) * r, y: Math.sin(angle) * r }
        }
        // Les forces lisent la disposition courante : changer de disposition ne fait que les réchauffer.
        const sector = () => (layoutRef.current === 'classe' ? 0.12 : 0)
        graph.d3Force('sectorX', d33.forceX((node: any) => anchor(node).x).strength(sector))
        graph.d3Force('sectorY', d33.forceY((node: any) => anchor(node).y).strength(sector))
        graph.d3Force('flat', d33.forceZ(0).strength(0.2))
        graph.d3Force('radial', d33.forceRadial((node: any) => 230 * (node.depth ?? 3), 0, 0)
          .strength(() => (layoutRef.current === 'radial' ? 0.3 : 0)))

        console.log('✅ ForceGraph3D instance created successfully')
        graphRef.current = graph
        if (containerRef.current && 'ResizeObserver' in window) {
          new ResizeObserver(([entry]) => {
            const { width, height } = entry.contentRect
            if (width && height) { graph.width(width); graph.height(height) }
          }).observe(containerRef.current)
        }
        setIsLoading(false)
        setIsGraphReady(true)

        console.log('🎨 3D Force Graph initialized successfully and ready for data')
      } catch (error) {
        console.error('❌ Error initializing 3D Force Graph:', error)
        setIsLoading(false)
      }
    }

    initGraph()
  }, [])

  // Étiquette de chaque secteur (nom de la classe) posée dans la scène, au-delà des nœuds.
  const placeSectorLabels = async () => {
    const graph = graphRef.current
    if (!graph) return
    const THREE = await import('three')
    if (labelsGroupRef.current) graph.scene().remove(labelsGroupRef.current)
    const group = new THREE.Group()
    const legend = registryRef.current?.legend ?? []
    const classes = legend.filter((l) => !AUX_LABELS.has(l.label))
    classes.forEach((c, i) => {
      const angle = i * (2 * Math.PI / classes.length) - Math.PI / 2
      const canvas = document.createElement('canvas')
      canvas.width = 512; canvas.height = 128
      const ctx = canvas.getContext('2d')!
      ctx.font = '600 56px system-ui, sans-serif'
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
      ctx.fillStyle = c.color
      ctx.fillText(c.label.toUpperCase(), 256, 64)
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false }))
      const r = SECTOR_RADIUS * 1.55
      sprite.position.set(Math.cos(angle) * r, Math.sin(angle) * r, 0)
      sprite.scale.set(360, 90, 1)
      group.add(sprite)
    })
    labelsGroupRef.current = group
    graph.scene().add(group)
  }

  // Dynamically add nodes and links progressively
  const addNodesProgressively = (nodes: Node[], links: Link[], onComplete?: () => void) => {
    if (!graphRef.current) return

    let currentNodeIndex = 0
    let processedLinkIndex = 0
    const addedNodeIds = new Set<string>()

    // Create a Set of valid node IDs for quick lookup
    const validNodeIds = new Set(nodes.map(n => String(n.id)))

    // Filter and validate all links once at the beginning
    const validLinks = links.filter(link => {
      if (!link || !link.source || !link.target) return false

      const sourceId = String(typeof link.source === 'string' ? link.source : link.source.toString())
      const targetId = String(typeof link.target === 'string' ? link.target : link.target.toString())

      // Check if both source and target nodes exist in our nodes array
      const sourceExists = validNodeIds.has(sourceId)
      const targetExists = validNodeIds.has(targetId)

      if (!sourceExists || !targetExists) {
        console.warn(`⚠️ Second filter: Filtering out link: ${sourceId} -> ${targetId} (source exists: ${sourceExists}, target exists: ${targetExists})`)
        return false
      }
      return true
    })

    console.log(`📊 Total nodes: ${nodes.length}, Valid links: ${validLinks.length}/${links.length}`)
    console.log(`🔍 Sample valid links:`, validLinks.slice(0, 3).map(l => `${l.source} -> ${l.target}`))

    // Start with fresh data to ensure we only show the selected nodes
    let progressiveNodes: Node[] = []

    const addBatch = () => {
      // Add nodes in batches of 8-12
      const nodeBatchSize = Math.min(10, nodes.length - currentNodeIndex)
      if (nodeBatchSize > 0) {
        const newNodes = nodes.slice(currentNodeIndex, currentNodeIndex + nodeBatchSize)

        // Track which nodes we've added
        newNodes.forEach(node => addedNodeIds.add(node.id))

        // Add to our progressive array instead of current graph data
        progressiveNodes = [...progressiveNodes, ...newNodes]

        try {
          graphRef.current.graphData({
            nodes: progressiveNodes,
            links: [] // No links until all nodes are added
          })
        } catch (error) {
          console.error('Error adding nodes to graph:', error)
        }

        currentNodeIndex += nodeBatchSize
        console.log(`➕ Added ${nodeBatchSize} nodes (${currentNodeIndex}/${nodes.length})`)
      }

      // Add links in batches only after ALL nodes are added
      if (currentNodeIndex >= nodes.length && processedLinkIndex < validLinks.length) {
        // Find links that can be added (both nodes exist in our added nodes)
        const availableLinks = validLinks.slice(processedLinkIndex).filter(link => {
          const sourceId = typeof link.source === 'string' ? link.source : link.source.toString()
          const targetId = typeof link.target === 'string' ? link.target : link.target.toString()
          return addedNodeIds.has(sourceId) && addedNodeIds.has(targetId)
        })

        const linkBatchSize = Math.min(15, availableLinks.length)
        if (linkBatchSize > 0) {
          const newLinks = availableLinks.slice(0, linkBatchSize)

          // Get current links from the progressive state
          const currentGraphData = graphRef.current.graphData()
          const currentLinks = currentGraphData.links || []

          try {
            graphRef.current.graphData({
              nodes: progressiveNodes,
              links: [...currentLinks, ...newLinks]
            })
          } catch (error) {
            console.error('Error adding links to graph:', error)
            // If there's an error, try to continue with the next batch
            return
          }

          processedLinkIndex += linkBatchSize
          console.log(`🔗 Added ${linkBatchSize} valid links (${processedLinkIndex}/${validLinks.length})`)
        }
      }

      // Continue until all nodes are added, then process links
      const shouldContinue = currentNodeIndex < nodes.length ||
                           (currentNodeIndex >= nodes.length && processedLinkIndex < Math.min(validLinks.length, 200))

      if (shouldContinue) {
        setTimeout(addBatch, 250) // Add next batch after 250ms
      } else {
        console.log(`✅ Graph construction complete: ${nodes.length} nodes, ${processedLinkIndex} links added`)
        if (onComplete) onComplete()
      }
    }

    addBatch()
  }

  // Load graph when reconciliation data is available
  useEffect(() => {
    console.log('🔄 Data loading effect triggered')
    console.log('📊 reconciliationData:', !!reconciliationData, reconciliationData ? `${reconciliationData.nodes.length} nodes, ${reconciliationData.relationships.length} relationships` : 'null')
    console.log('🎨 graphRef.current:', !!graphRef.current)
    console.log('✅ isGraphReady:', isGraphReady)

    if (!reconciliationData || !graphRef.current || !isGraphReady) {
      console.log('⏸️ Skipping data load - missing reconciliationData, graphRef, or graph not ready')
      return
    }

    // List of problematic node IDs to exclude
    const problematicNodeIds = [
      '4:d3905797-be64-4806-a783-4a9cdb24a462:13532'
    ]

    // Connected Subgraph First approach: Relations first → Connected nodes only
    // This ensures NO orphan nodes (respects design constraint #1)

    // First, create all possible links and identify connected nodes
    // Seules les relations de l'ontologie sont dessinées : les liens techniques du pipeline
    // (document → entité, extrait, communauté) n'en font pas partie et n'apparaissent pas.
    const allValidLinks = reconciliationData.relationships
      .filter(rel => {
        if (!rel || !rel.source || !rel.target) return false
        return !isStructural(rel.type)
      })
      .map(rel => ({
        id: `${rel.id ?? `${rel.source}->${rel.target}`}#${predicateOf(rel.type)}`,
        source: String(rel.source),
        target: String(rel.target),
        type: rel.type || 'RELATED',
        value: 1
      }))

    // Identify all nodes that participate in at least one relationship
    const connectedNodeIds = new Set<string>()
    allValidLinks.forEach(link => {
      connectedNodeIds.add(link.source)
      connectedNodeIds.add(link.target)
    })

    console.log(`📊 Connected Subgraph First - found ${connectedNodeIds.size} connected nodes from ${allValidLinks.length} relationships`)

    // Create nodes only for those that have relationships, excluding problematic ones
    const nodes: Node[] = reconciliationData.nodes
      .filter(node => {
        if (!node || !node.id) return false
        if (problematicNodeIds.includes(String(node.id))) {
          console.warn(`⚠️ Excluding problematic node: ${node.id}`)
          return false
        }
        // CRITICAL: Only include nodes that participate in relationships
        const nodeId = String(node.id)
        return connectedNodeIds.has(nodeId)
      })
      .map(node => {
        // For GraphRAG nodes, use the label/name as the ID to match relationships
        const isGraphRAGNode = node.properties?.graphrag_node === true
        const nodeId = isGraphRAGNode
          ? (node.properties?.name || node.properties?.title || String(node.id))
          : String(node.id)

        // Principle #2: Books are the "core" entities and should be bigger
        const isBookNode = (node as any).type === 'Book' ||
                          (node.labels && node.labels.includes('Livres')) ||
                          (node.labels && node.labels.includes('BOOK')) ||
                          String(nodeId).startsWith('LIVRE_')

        const baseSize = Math.max(1.5, Math.sqrt(node.degree || 1))
        const bookMultiplier = isBookNode ? 1.8 : 1  // les documents, un peu plus gros

        // Get entity type for proper color matching with legend
        const entityType = getEntityType(node)

        // Extract the best available name for the node label
        // Priority: name property > title property > entity_type + short ID > short ID
        const getNodeName = (node: any, nodeId: string): string => {
          if (node.properties?.name) return node.properties.name
          if (node.properties?.title) return node.properties.title
          // Fallback: use entity_type + last 4 chars of ID if available
          const entityType = node.properties?.entity_type || node.labels?.[1] || node.labels?.[0]
          const shortId = String(node.id).slice(-4)
          if (entityType && entityType !== 'Entity') {
            return `${entityType}-${shortId}`
          }
          return `Node-${shortId}`
        }

        return {
          id: nodeId,
          name: getNodeName(node, nodeId),
          group: entityType, // Use entity type for group (used in force calculations)
          color: getNodeColor(node), // Pass full node to get color from entity_type property
          val: baseSize * bookMultiplier, // Books are significantly larger
          docs: Math.max(1, node.properties?.books?.length ?? 1),
          isDoc: isBookNode,
        } as Node
      })

    // Trois entités de plus fort degré par classe : étiquetées en permanence
    const byGroup = new Map<string, Node[]>()
    nodes.forEach(n => { const key = (n as any).group as string; const g = byGroup.get(key) ?? []; g.push(n); byGroup.set(key, g) })
    byGroup.forEach(list => list.sort((a: any, b: any) => (b.val || 0) - (a.val || 0)).slice(0, 3).forEach(n => { (n as any).hub = true }))

    // Profondeur depuis les documents (disposition radiale) : parcours en largeur sur les liens
    {
      const adj = new Map<string, string[]>()
      allValidLinks.forEach(l => { const a = String(l.source), b = String(l.target); adj.set(a, [...(adj.get(a) ?? []), b]); adj.set(b, [...(adj.get(b) ?? []), a]) })
      const byId = new Map(nodes.map(n => [n.id, n]))
      const queue = nodes.filter(n => n.isDoc).map(n => { n.depth = 0; return n.id })
      while (queue.length) {
        const id = queue.shift()!
        const d = byId.get(id)!.depth!
        for (const nb of adj.get(id) ?? []) { const m = byId.get(nb); if (m && m.depth === undefined) { m.depth = d + 1; queue.push(nb) } }
      }
      nodes.forEach(n => { if (n.depth === undefined) n.depth = 3 })
    }

    // Create a Set of final valid node IDs for link filtering
    const finalValidNodeIds = new Set(nodes.map(n => n.id))

    console.log(`🔍 Final connected nodes (zero orphans):`, Array.from(finalValidNodeIds).slice(0, 5), `(showing first 5 of ${finalValidNodeIds.size})`)

    // Filter links to only connect the final selected nodes
    const links: Link[] = allValidLinks.filter(link => {
      const isValid = finalValidNodeIds.has(link.source) && finalValidNodeIds.has(link.target)
      if (!isValid) {
        console.warn(`⚠️ Final filter: Skipping link between unselected nodes: ${link.source} -> ${link.target}`)
      }
      return isValid
    })

    console.log(`🔗 Connected Subgraph guaranteed: ${links.length}/${allValidLinks.length} links connect ${nodes.length} nodes (all nodes have ≥1 relation)`)

    console.log(`🔍 Final processing results:`)
    console.log(`  • Final nodes to render: ${nodes.length}`)
    console.log(`  • Final links to render: ${links.length}`)
    console.log(`  • Sample nodes:`, nodes.slice(0, 3).map(n => ({ id: n.id, name: n.name, color: n.color })))
    console.log(`  • Sample links:`, links.slice(0, 3).map(l => ({ source: l.source, target: l.target, type: l.type })))

    placeSectorLabels()

    // Only proceed if we have valid data to display
    if (nodes.length === 0 && links.length === 0) {
      console.warn('⚠️ No valid nodes or links found, keeping existing graph')
      return
    }

    // If debugInfo is present, do progressive loading. Otherwise load immediately
    if (debugInfo) {
      console.log('🎬 Starting progressive GraphRAG loading...')
      // Only clear the graph if we have data to replace it with
      if (nodes.length > 0) {
        try {
          console.log('🧹 Clearing graph data for progressive loading...')
          graphRef.current.graphData({ nodes: [], links: [] })
        } catch (error) {
          console.error('❌ Error clearing graph:', error)
        }

        // Add nodes progressively
        console.log('📈 Starting progressive node/link addition...')
        addNodesProgressively(nodes, links, () => {
          console.log('✅ Progressive loading completed')
          fitPendingRef.current = true
          if (onNodeVisibilityChange) {
            onNodeVisibilityChange(nodes.map(n => n.id))
          }
        })
      }
    } else {
      console.log('📊 Loading complete 3D Force Graph immediately...')
      console.log('  • Graph instance available:', !!graphRef.current)
      // Show complete graph immediately
      try {
        console.log('🎯 Setting graph data immediately...')
        graphRef.current.graphData({ nodes, links })
        fitPendingRef.current = true
        console.log('✅ Graph data set successfully!')
      } catch (error) {
        console.error('❌ Error loading complete graph:', error)
        console.error('Error details:', error)
      }

      if (onNodeVisibilityChange) {
        onNodeVisibilityChange(nodes.map(n => n.id))
      }
    }

  }, [reconciliationData, debugInfo, onNodeVisibilityChange, isGraphReady, registry])

  // Animate GraphRAG processing phases
  useEffect(() => {
    if (!debugInfo || !graphRef.current) return

    console.log('🎬 Starting GraphRAG animation with debug info')

    const animatePhases = async () => {
      const timeline = debugInfo.animation_timeline

      for (let i = 0; i < timeline.length; i++) {
        const phase = timeline[i]
        console.log(`🔥 Animation phase ${i + 1}: ${phase.phase} - ${phase.description}`)

        // Highlight entities during explosion phase
        if (phase.phase === 'explosion' && debugInfo.processing_phases.entity_selection.entities.length > 0) {
          const entities = debugInfo.processing_phases.entity_selection.entities

          // Find actual nodes in the graph that match entity names
          const currentData = graphRef.current.graphData()
          const graphNodes = currentData.nodes || []

          for (let j = 0; j < entities.length; j++) {
            const entity = entities[j]

            // Find matching nodes by searching for name patterns
            const matchingNodes = graphNodes.filter((node: any) =>
              sameName(node.name, entity.name) || sameName(node.id, entity.name))

            if (matchingNodes.length > 0) {
              console.log(`🎯 Found ${matchingNodes.length} nodes matching entity "${entity.name}"`)

              // Highlight matching nodes
              graphRef.current.nodeColor((node: any) => {
                if (matchingNodes.some((m: any) => m.id === node.id)) {
                  return '#ffeb3b' // Bright yellow for currently processing entity
                }
                // Keep previously highlighted nodes orange
                const previousEntities = entities.slice(0, j)
                const wasPreviouslyHighlighted = previousEntities.some(prevEntity =>
                  sameName(node.name, prevEntity.name) || sameName(node.id, prevEntity.name))

                if (wasPreviouslyHighlighted) {
                  return '#ff9800' // Orange for processed entities
                }

                return node.color || typeColors[node.group] || typeColors.default
              })
            }

            // Wait between entity highlights
            await new Promise(resolve => setTimeout(resolve, 200))
          }
        }

        // Highlight relationships during synthesis phase
        if (phase.phase === 'synthesis' && debugInfo.processing_phases.relationship_mapping.relationships.length > 0) {
          const relationships = debugInfo.processing_phases.relationship_mapping.relationships
          const currentData = graphRef.current.graphData()
          const graphNodes = currentData.nodes || []

          // Paires de noms des relations parcourues, calculées une fois (et non par lien × relation × nœud)
          const pairs = new Set(relationships.map(rel => `${nameKey(rel.source)}→${nameKey(rel.target)}`))
          const nameOf = new Map(graphNodes.map((n: any) => [n.id, n.name]))
          graphRef.current.linkColor((link: any) => {
            const s = nameKey(link.source?.name ?? nameOf.get(link.source))
            const t = nameKey(link.target?.name ?? nameOf.get(link.target))
            return pairs.has(`${s}→${t}`) ? '#ff4757' : '#ffffff'
          })
        }

        // Wait for phase duration
        await new Promise(resolve => setTimeout(resolve, phase.duration))
      }

      console.log('✅ GraphRAG animation completed')
      applyStyles()
    }

    animatePhases()
  }, [debugInfo])

  // Style courant = couleurs de base, estompage hors filtre, nœud en avant. Recalculé à chaque changement.
  const filterRef = useRef(filter)
  const focusRef = useRef(focusEntity)
  const applyStyles = () => {
    const graph = graphRef.current
    if (!graph) return
    const f = filterRef.current
    const { nodes = [], links = [] } = graph.graphData()
    const endId = (v: any) => (typeof v === 'object' ? v.id : v)
    const keepLink = (l: any) => !f
      || (f.relIds ? f.relIds.has(l.id) : true)
      && (f.classes ? f.classes.has(l.source?.group) || f.classes.has(l.target?.group) : true)
    const kept = new Set<string>()
    if (f) {
      if (f.classes) nodes.forEach((n: any) => { if (f.classes!.has(n.group)) kept.add(n.id) })
      links.forEach((l: any) => { if (keepLink(l)) { kept.add(endId(l.source)); kept.add(endId(l.target)) } })
    }
    const fe = focusRef.current
    const focused = fe ? nodes.find((n: any) => sameName(n.name, fe.name) || sameName(n.id, fe.name)) : null
    const untyped = (l: any) => isStructural(l.type) || predicateOf(l.type) === 'RELATED_TO'
    graph.nodeColor((n: any) => n === focused ? '#ffffff' : (!f || kept.has(n.id)) ? n.color : 'rgba(120,120,120,0.15)')
    const size = (n: any) => (sizeByRef.current === 'documents' ? 1.5 * (n.docs || 1) ** 2 : (n.val || 1))
    graph.nodeVal((n: any) => size(n) * (n === focused ? 4 : 1))
    // Les relations non typées (deux tiers d'un résultat) restent présentes mais en retrait.
    graph.linkColor((l: any) => !keepLink(l) ? 'rgba(80,80,80,0.08)' : untyped(l) ? 'rgba(140,140,140,0.18)' : predicateColor(l.type))
    graph.linkWidth((l: any) => (keepLink(l) && !untyped(l) ? (f?.relIds ? 2.5 : 1.4) : 0.6))
    graph.linkDirectionalArrowColor((l: any) => keepLink(l) && !untyped(l) ? predicateColor(l.type) : 'rgba(0,0,0,0)')
    return { focused, kept }
  }
  useEffect(() => {
    filterRef.current = filter
    const r = applyStyles()
    if (filter?.relIds && r?.kept.size) graphRef.current?.zoomToFit(600, 80, (n: any) => r.kept.has(n.id))
  }, [filter])
  useEffect(() => {
    layoutRef.current = layout
    const graph = graphRef.current
    if (!graph) return
    graph.d3ReheatSimulation()
    fitPendingRef.current = true
  }, [layout])
  useEffect(() => { sizeByRef.current = sizeBy; applyStyles() }, [sizeBy])
  useEffect(() => {
    focusRef.current = focusEntity
    const node = applyStyles()?.focused
    if (focusEntity?.fly && node && node.x !== undefined) {
      const ratio = 1 + 250 / (Math.hypot(node.x, node.y, node.z) || 1)
      graphRef.current.cameraPosition({ x: node.x * ratio, y: node.y * ratio, z: node.z * ratio }, node, 1000)
    }
  }, [focusEntity])

  // Handle search path highlighting (fallback for non-GraphRAG searches)
  useEffect(() => {
    if (!searchPath || !graphRef.current || debugInfo) return

    console.log('🎯 Highlighting search path in 3D graph')

    // Extract entity IDs from search path
    const highlightedNodeIds = searchPath.entities?.map((e: any) => e.id) || []

    // Update node colors to highlight search path
    graphRef.current
      .nodeColor((node: any) => {
        if (highlightedNodeIds.includes(node.id)) {
          return '#ffeb3b' // Yellow for highlighted nodes
        }
        return node.color || typeColors[node.group] || typeColors.default
      })

  }, [searchPath])

  return (
    <div
      className="relative w-full h-full bg-black"
      onMouseMove={(e) => {
        const pos = { x: e.clientX, y: e.clientY }
        mousePosRef.current = pos  // Update ref for click handler (avoids stale closure)
        setMousePos(pos)  // Update state for hover tooltip
      }}
    >
      {isLoading && (
        <div className="absolute inset-0 flex items-center justify-center text-srag-light">
          <div className="text-center">
            <div className="text-2xl mb-2 text-srag-light">Initialisation…</div>
            <div className="text-srag-light-muted">Initialisation du graphe 3D...</div>
          </div>
        </div>
      )}

      <div ref={containerRef} className="w-full h-full" />

      {/* Info overlay - Hidden on mobile */}
      {reconciliationData && !isLoading && (
        <div className="absolute top-2 left-2 md:top-4 md:left-4 bg-srag-secondary border border-srag-border p-2 md:p-3 rounded-srag-md text-xs md:text-sm hidden md:block">
          <div className="text-srag-light font-medium">Dimensions</div>
          <div className="text-srag-light-muted">{reconciliationData.nodes.length} noeuds</div>
          <div className="text-srag-light-muted">{reconciliationData.relationships.length} relations</div>
          <button
            className="mt-2 srag-btn-secondary text-xs px-2 py-1"
            onClick={() => graphRef.current?.zoomToFit(600, 60)}
            title="Cadrer tout le graphe dans la vue"
          >
            Recentrer
          </button>
          <button
            className="mt-2 ml-1 srag-btn-secondary text-xs px-2 py-1"
            onClick={() => {
              const graph = graphRef.current
              if (!graph) return
              // Le tampon WebGL est vidé après chaque image : on redessine juste avant de le lire.
              graph.renderer().render(graph.scene(), graph.camera())
              graph.renderer().domElement.toBlob((b: Blob | null) => b && downloadBlob(b, `graphe-${stamp()}.png`), 'image/png')
            }}
            title="Télécharger la vue du graphe en PNG"
          >
            PNG
          </button>
        </div>
      )}

      {/* Legend - Expandable on mobile, hidden when side panel is open */}
      {reconciliationData && !isLoading && !sidePanelOpen && (
        <div className="absolute top-2 right-2 md:top-4 md:right-4 bg-srag-secondary border border-srag-border p-2 md:p-3 rounded-srag-md text-xs">
          {/* Desktop: Full legend */}
          <div className="hidden md:block">
            <div className="font-medium text-srag-light mb-2">Légende</div>
            <div className="space-y-1">
              {(registry?.legend ?? [
                { label: 'Personnes', color: '#ff4757' }, { label: 'Lieux', color: '#00d2d3' },
                { label: 'Événements', color: '#5352ed' }, { label: 'Concepts', color: '#7bed9f' },
                { label: 'Organisations', color: '#ffa502' }, { label: 'Livres', color: '#ffd700' },
                { label: 'Communautés', color: '#ff69b4' },
              ]).map((item) => (
                <div key={item.label} className="flex items-center">
                  <div className="w-3 h-3 rounded-full mr-2" style={{ backgroundColor: item.color }}></div>
                  <span className="text-srag-light-muted">{item.label}</span>
                </div>
              ))}
            </div>
          </div>
          {/* Mobile: Expandable legend */}
          <div
            className="md:hidden cursor-pointer"
            onClick={() => setIsLegendExpanded(!isLegendExpanded)}
          >
            {isLegendExpanded ? (
              /* Expanded: Full legend with labels */
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="font-medium text-srag-light">Légende</span>
                  <span className="text-srag-muted text-xs">▲</span>
                </div>
                <div className="space-y-1">
                  <div className="flex items-center">
                    <div className="w-3 h-3 rounded-full mr-2" style={{ backgroundColor: '#ff4757' }}></div>
                    <span className="text-srag-light-muted">Personnes</span>
                  </div>
                  <div className="flex items-center">
                    <div className="w-3 h-3 rounded-full mr-2" style={{ backgroundColor: '#00d2d3' }}></div>
                    <span className="text-srag-light-muted">Lieux</span>
                  </div>
                  <div className="flex items-center">
                    <div className="w-3 h-3 rounded-full mr-2" style={{ backgroundColor: '#5352ed' }}></div>
                    <span className="text-srag-light-muted">Événements</span>
                  </div>
                  <div className="flex items-center">
                    <div className="w-3 h-3 rounded-full mr-2" style={{ backgroundColor: '#7bed9f' }}></div>
                    <span className="text-srag-light-muted">Concepts</span>
                  </div>
                  <div className="flex items-center">
                    <div className="w-3 h-3 rounded-full mr-2" style={{ backgroundColor: '#ffa502' }}></div>
                    <span className="text-srag-light-muted">Organisations</span>
                  </div>
                  <div className="flex items-center">
                    <div className="w-3 h-3 rounded-full mr-2" style={{ backgroundColor: '#ffd700' }}></div>
                    <span className="text-srag-light-muted">Livres</span>
                  </div>
                  <div className="flex items-center">
                    <div className="w-3 h-3 rounded-full mr-2" style={{ backgroundColor: '#ff69b4' }}></div>
                    <span className="text-srag-light-muted">Communautés</span>
                  </div>
                </div>
              </div>
            ) : (
              /* Collapsed: Color dots with expand indicator */
              <div className="flex items-center gap-1">
                <div className="flex flex-wrap gap-1">
                  <div className="w-3 h-3 rounded-full" style={{ backgroundColor: '#ff4757' }}></div>
                  <div className="w-3 h-3 rounded-full" style={{ backgroundColor: '#00d2d3' }}></div>
                  <div className="w-3 h-3 rounded-full" style={{ backgroundColor: '#5352ed' }}></div>
                  <div className="w-3 h-3 rounded-full" style={{ backgroundColor: '#7bed9f' }}></div>
                  <div className="w-3 h-3 rounded-full" style={{ backgroundColor: '#ffa502' }}></div>
                  <div className="w-3 h-3 rounded-full" style={{ backgroundColor: '#ffd700' }}></div>
                  <div className="w-3 h-3 rounded-full" style={{ backgroundColor: '#ff69b4' }}></div>
                </div>
                <span className="text-srag-muted text-xs ml-1">▼</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Link Hover Tooltip - follows cursor (only show if not pinned) */}
      {hoveredLink && !pinnedLink && (
        <div
          className="fixed bg-srag-secondary border border-srag-border p-2 rounded-srag-md text-xs z-50 w-48 pointer-events-none"
          style={{
            left: `${mousePos.x + 15}px`,
            top: `${mousePos.y + 15}px`,
          }}
        >
          <div className="font-medium text-srag-light mb-1">Relation</div>
          <div className="space-y-1">
            <div>
              <span className="text-srag-muted">Type :</span>
              <span className="text-srag-light ml-1">{hoveredLink.type || hoveredLink.relation}</span>
            </div>
            <div className="text-srag-light-muted text-xs">
              {typeof hoveredLink.source === 'object' ? (hoveredLink.source as any)?.name || 'Unknown' : hoveredLink.source}
              <span className="mx-1">→</span>
              {typeof hoveredLink.target === 'object' ? (hoveredLink.target as any)?.name || 'Unknown' : hoveredLink.target}
            </div>
          </div>
          <div className="border-t border-srag-border mt-2 pt-2 text-srag-muted text-xs">
            Cliquer pour épingler
          </div>
        </div>
      )}

      {/* Pinned Link Tooltip - fixed position, interactive */}
      {pinnedLink && (
        <div
          className="fixed bg-srag-secondary border-2 border-srag-accent p-3 rounded-srag-md text-xs z-50 w-72 max-h-96 overflow-y-auto shadow-srag-lg"
          style={{
            left: `${Math.min(pinnedLinkPos.x + 15, window.innerWidth - 300)}px`,
            top: `${Math.min(pinnedLinkPos.y + 15, window.innerHeight - 400)}px`,
          }}
        >
          {/* Header with close button */}
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 bg-srag-accent rounded-full" />
              <span className="font-medium text-srag-light">Relation épinglée</span>
            </div>
            <button
              onClick={() => setPinnedLink(null)}
              className="text-srag-muted hover:text-srag-light p-1"
              title="Désépingler"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <div className="space-y-2">
            {/* Relation type */}
            <div className="p-2 bg-srag-dark rounded-srag-sm">
              <span className="text-srag-muted">Type :</span>
              <span className="text-srag-light ml-2 font-medium">{pinnedLink.type || pinnedLink.relation}</span>
            </div>

            {/* Source → Target */}
            <div>
              <span className="text-srag-muted">Entre :</span>
              <div className="text-srag-light mt-1">
                {typeof pinnedLink.source === 'object' ? (pinnedLink.source as any)?.name || (pinnedLink.source as any)?.id || 'Unknown' : pinnedLink.source}
                <span className="text-srag-muted mx-2">→</span>
                {typeof pinnedLink.target === 'object' ? (pinnedLink.target as any)?.name || (pinnedLink.target as any)?.id || 'Unknown' : pinnedLink.target}
              </div>
            </div>

            {pinnedLink.has_graphml_metadata && (
              <>
                <div className="border-t border-srag-border pt-2 mt-2">
                  <div className="text-srag-accent text-xs font-medium mb-2">Métadonnées du graphe</div>
                </div>

                {pinnedLink.graphml_weight && (
                  <div>
                    <span className="text-srag-muted">Poids :</span>
                    <span className="text-srag-light ml-2 font-mono">{pinnedLink.graphml_weight.toFixed(2)}</span>
                  </div>
                )}

                {pinnedLink.graphml_description && (
                  <div>
                    <span className="text-srag-muted">Description :</span>
                    <div className="text-srag-light-muted mt-1 text-xs leading-relaxed p-2 bg-srag-dark rounded-srag-sm">
                      {pinnedLink.graphml_description}
                    </div>
                  </div>
                )}

                {pinnedLink.graphml_source_chunks && (
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-srag-muted">Texte source :</span>
                      <button
                        onClick={() => handleSourceNavigation(
                          pinnedLink.graphml_source_chunks!,
                          'unknown',
                          {
                            sourceNode: typeof pinnedLink.source === 'object' ? (pinnedLink.source as any)?.name || (pinnedLink.source as any)?.id || 'Unknown' : pinnedLink.source,
                            targetNode: typeof pinnedLink.target === 'object' ? (pinnedLink.target as any)?.name || (pinnedLink.target as any)?.id || 'Unknown' : pinnedLink.target,
                            relationType: pinnedLink.relation || pinnedLink.type || 'RELATED'
                          }
                        )}
                        className="srag-btn-primary text-xs px-2 py-1"
                        title="Ouvrir le texte source complet"
                      >
                        Read Source
                      </button>
                    </div>
                    <div className="text-srag-light-muted text-xs p-2 bg-srag-dark rounded-srag-sm border-l-2 border-srag-accent max-h-32 overflow-y-auto">
                      {pinnedLink.graphml_source_chunks}
                    </div>
                  </div>
                )}

                {pinnedLink.graphml_order && pinnedLink.graphml_order > 0 && (
                  <div>
                    <span className="text-srag-muted">Ordre :</span>
                    <span className="text-srag-light ml-2">{pinnedLink.graphml_order}</span>
                  </div>
                )}
              </>
            )}

            {!pinnedLink.has_graphml_metadata && (
              <div className="text-srag-muted text-xs p-2 bg-srag-dark rounded-srag-sm">
                No enriched GraphML metadata available
              </div>
            )}
          </div>

          {/* Footer hint */}
          <div className="border-t border-srag-border mt-3 pt-2 text-srag-muted text-xs">
            Cliquer une autre relation, ou X pour fermer
          </div>
        </div>
      )}

      {/* TextChunkModal for source text display */}
      {chunkModalData && (
        <TextChunkModal
          isOpen={isChunkModalOpen}
          onClose={() => {
            setIsChunkModalOpen(false)
            setChunkModalData(null)
          }}
          chunkText={chunkModalData.chunkText}
          bookId={chunkModalData.bookId}
          chunkId={chunkModalData.chunkId}
          entities={[]} // TODO: Extract entities from the relationship data
          relationshipInfo={chunkModalData.relationshipInfo}
        />
      )}
    </div>
  )
}