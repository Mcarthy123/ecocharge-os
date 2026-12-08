'use client'

import { useRef, useState } from 'react'

const MAX_SIDE = 1280
const QUALITY = 0.8

// Phone photos are several MB. Shrink to about 1280 px wide and save as a
// JPEG (usually 150 to 400 KB) before uploading.
function shrinkImage(file: File): Promise<File> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height))
      const w = Math.round(img.width * scale)
      const h = Math.round(img.height * scale)
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        URL.revokeObjectURL(url)
        reject(new Error('This browser could not prepare the photo.'))
        return
      }
      ctx.drawImage(img, 0, 0, w, h)
      canvas.toBlob(
        (blob) => {
          URL.revokeObjectURL(url)
          if (!blob) {
            reject(new Error('Could not shrink the photo.'))
            return
          }
          resolve(new File([blob], 'station.jpg', { type: 'image/jpeg' }))
        },
        'image/jpeg',
        QUALITY
      )
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('Could not read that photo. Try a JPG or PNG.'))
    }
    img.src = url
  })
}

export default function StationPhotoUpload({
  stationId,
  hasPhoto,
  action,
}: {
  stationId: string
  hasPhoto: boolean
  action: (formData: FormData) => Promise<void>
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    setReady(false)
    setMessage('')
    if (!file) return
    try {
      setBusy(true)
      const small = await shrinkImage(file)
      const dt = new DataTransfer()
      dt.items.add(small)
      if (inputRef.current) inputRef.current.files = dt.files
      setReady(true)
      setMessage('Photo ready (' + Math.round(small.size / 1024) + ' KB). Tap Upload.')
    } catch (err: any) {
      setMessage(err?.message ?? 'Could not prepare the photo.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form action={action} onSubmit={() => setBusy(true)} className="space-y-2">
      <input type="hidden" name="stationId" value={stationId} />
      <label className="block text-xs font-medium text-neutral-400">
        {hasPhoto ? 'Change the station photo' : 'Add a station photo'}
      </label>
      <input
        ref={inputRef}
        type="file"
        name="photo"
        accept="image/*"
        onChange={onPick}
        className="block w-full text-xs text-neutral-400 file:mr-3 file:rounded-md file:border-0 file:bg-neutral-800 file:px-3 file:py-2 file:text-xs file:text-neutral-200"
      />
      {message && <p className="text-xs text-neutral-400">{message}</p>}
      <button
        type="submit"
        disabled={!ready || busy}
        className="rounded-md bg-accent px-3 py-2 text-xs font-medium text-base-950 hover:bg-accent-muted disabled:opacity-50"
      >
        {busy ? 'Please wait…' : 'Upload photo'}
      </button>
    </form>
  )
}
