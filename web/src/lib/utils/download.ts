/** Téléchargements côté navigateur : graphes (SVG, PNG) et réponses (Markdown, JSON). */

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export const downloadText = (text: string, filename: string, type = 'text/plain') =>
  downloadBlob(new Blob([text], { type: `${type};charset=utf-8` }), filename)

/** Horodatage court pour les noms de fichiers : 2026-12-18_08-30 */
export const stamp = () => new Date().toISOString().slice(0, 16).replace('T', '_').replace(':', '-')

function svgString(svg: SVGSVGElement): string {
  const clone = svg.cloneNode(true) as SVGSVGElement
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  return new XMLSerializer().serializeToString(clone)
}

export const downloadSvg = (svg: SVGSVGElement, filename: string) =>
  downloadText(svgString(svg), filename, 'image/svg+xml')

/** PNG d'un SVG, à la taille de son viewBox × scale, sur fond blanc. */
export function downloadSvgAsPng(svg: SVGSVGElement, filename: string, scale = 2) {
  const { width, height } = svg.viewBox.baseVal
  const img = new Image()
  img.onload = () => {
    const canvas = document.createElement('canvas')
    canvas.width = width * scale
    canvas.height = height * scale
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    canvas.toBlob(b => b && downloadBlob(b, filename), 'image/png')
  }
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgString(svg))
}
