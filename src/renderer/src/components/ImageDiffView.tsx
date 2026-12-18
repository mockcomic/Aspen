import { useEffect, useRef, useState, type JSX } from 'react'
import type { FilePreview } from '../../../shared/models'
import {
  IMAGE_DIFF_MODES,
  type ImageDiffMode
} from '../../../shared/image-diff'

const DIFF_THRESHOLD = 8

function useObjectUrl(
  data: ArrayBuffer | undefined,
  mime: string
): string | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (data === undefined) {
      setUrl(null)
      return
    }
    const objectUrl = URL.createObjectURL(new Blob([data], { type: mime }))
    setUrl(objectUrl)
    return () => {
      URL.revokeObjectURL(objectUrl)
    }
  }, [data, mime])
  return url
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('image load failed'))
    img.src = src
  })
}

function drawPlaced(
  img: HTMLImageElement,
  scale: number,
  width: number,
  height: number
): ImageData | null {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (ctx === null) return null
  ctx.drawImage(
    img,
    0,
    0,
    Math.max(1, Math.round(img.naturalWidth * scale)),
    Math.max(1, Math.round(img.naturalHeight * scale))
  )
  return ctx.getImageData(0, 0, width, height)
}

function DifferenceCanvas({
  oldUrl,
  newUrl
}: {
  oldUrl: string
  newUrl: string
}): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(
    'loading'
  )
  const [diffPixels, setDiffPixels] = useState(0)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const [oldImg, newImg] = await Promise.all([
          loadImage(oldUrl),
          loadImage(newUrl)
        ])
        if (cancelled) return
        const maxDim = Math.max(
          oldImg.naturalWidth,
          oldImg.naturalHeight,
          newImg.naturalWidth,
          newImg.naturalHeight,
          1
        )
        const scale = Math.min(1, 1600 / maxDim)
        const width = Math.max(
          1,
          Math.round(Math.max(oldImg.naturalWidth, newImg.naturalWidth) * scale)
        )
        const height = Math.max(
          1,
          Math.round(
            Math.max(oldImg.naturalHeight, newImg.naturalHeight) * scale
          )
        )
        const canvas = canvasRef.current
        if (canvas === null) return
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d')
        if (ctx === null) {
          setStatus('error')
          return
        }
        const oldData = drawPlaced(oldImg, scale, width, height)
        const newData = drawPlaced(newImg, scale, width, height)
        if (oldData === null || newData === null) {
          setStatus('error')
          return
        }
        const out = ctx.createImageData(width, height)
        let differing = 0
        for (let i = 0; i < oldData.data.length; i += 4) {
          const delta = Math.max(
            Math.abs(oldData.data[i]! - newData.data[i]!),
            Math.abs(oldData.data[i + 1]! - newData.data[i + 1]!),
            Math.abs(oldData.data[i + 2]! - newData.data[i + 2]!),
            Math.abs(oldData.data[i + 3]! - newData.data[i + 3]!)
          )
          if (delta > DIFF_THRESHOLD) {
            differing += 1
            out.data[i] = 255
            out.data[i + 1] = Math.min(255, delta)
            out.data[i + 2] = Math.min(255, delta)
            out.data[i + 3] = 255
          } else {
            out.data[i] = 24
            out.data[i + 1] = 24
            out.data[i + 2] = 24
            out.data[i + 3] = 255
          }
        }
        ctx.putImageData(out, 0, 0)
        setDiffPixels(differing)
        setStatus('ready')
      } catch {
        if (!cancelled) setStatus('error')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [oldUrl, newUrl])

  return (
    <div className="image-difference">
      {status === 'loading' && <p className="muted">Comparing pixels…</p>}
      {status === 'error' && (
        <p className="bad">The images could not be compared.</p>
      )}
      <canvas ref={canvasRef} className="image-diff-canvas" />
      {status === 'ready' && (
        <p className="muted image-diff-count">
          {diffPixels.toLocaleString()} pixels differ (threshold {DIFF_THRESHOLD})
        </p>
      )}
    </div>
  )
}

export function ImageDiffView({
  old: oldPreview,
  next: nextPreview,
  title,
  onOpenFile
}: {
  old: FilePreview
  next: FilePreview
  title: string | null
  onOpenFile?: () => void
}): JSX.Element {
  const [mode, setMode] = useState<ImageDiffMode>('twoUp')
  const [swipe, setSwipe] = useState(50)
  const [onion, setOnion] = useState(50)
  const oldUrl = useObjectUrl(oldPreview.data, oldPreview.mime)
  const newUrl = useObjectUrl(nextPreview.data, nextPreview.mime)

  return (
    <div className="diff-view image-diff-view">
      <div className="diff-title">
        <span className="diff-title-path">
          {title ?? 'Image diff'} · before → after
        </span>
        <span className="diff-title-actions">
          {onOpenFile !== undefined && (
            <button className="mini" onClick={onOpenFile} title="Open in default program">
              Open
            </button>
          )}
        </span>
      </div>
      <div className="image-diff-modes" role="tablist" aria-label="Image diff mode">
        {IMAGE_DIFF_MODES.map(m => (
          <button
            key={m.id}
            role="tab"
            aria-selected={mode === m.id}
            className={`mini ${mode === m.id ? 'active' : ''}`}
            onClick={() => setMode(m.id)}
          >
            {m.label}
          </button>
        ))}
      </div>
      <div className="image-diff-stage">
        {oldUrl === null || newUrl === null ? (
          <p className="muted">Image data unavailable for this change.</p>
        ) : mode === 'twoUp' ? (
          <div className="image-two-up">
            <figure>
              <figcaption>Before</figcaption>
              <img src={oldUrl} alt="Before" />
            </figure>
            <figure>
              <figcaption>After</figcaption>
              <img src={newUrl} alt="After" />
            </figure>
          </div>
        ) : mode === 'swipe' ? (
          <div className="image-swipe">
            <div className="image-swipe-stack">
              <img src={newUrl} alt="After" />
              <img
                src={oldUrl}
                alt="Before"
                style={{ clipPath: `inset(0 ${100 - swipe}% 0 0)` }}
              />
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={swipe}
              onChange={e => setSwipe(Number(e.target.value))}
              aria-label="Swipe position"
            />
          </div>
        ) : mode === 'onion' ? (
          <div className="image-onion">
            <div className="image-onion-stack">
              <img src={newUrl} alt="After" />
              <img
                src={oldUrl}
                alt="Before"
                style={{ opacity: onion / 100 }}
              />
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={onion}
              onChange={e => setOnion(Number(e.target.value))}
              aria-label="Onion skin opacity"
            />
          </div>
        ) : (
          <DifferenceCanvas oldUrl={oldUrl} newUrl={newUrl} />
        )}
      </div>
    </div>
  )
}