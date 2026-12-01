'use client'

import { useState } from 'react'

const inputClass =
  'w-full rounded-md border border-neutral-800 bg-base-900 px-3 py-2 text-sm outline-none focus:border-accent'

// Asks for the station's location. The owner can tap the button while standing at the
// station, or paste the two numbers copied from Google Maps (right-click the spot).
export default function LocationField() {
  const [value, setValue] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  function fillFromPhone() {
    setMessage('')
    if (!navigator.geolocation) {
      setMessage('This browser cannot share its location. Paste the coordinates from Google Maps instead.')
      return
    }
    setBusy(true)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setValue(`${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}`)
        setMessage('Location filled in. Make sure you are standing at the station.')
        setBusy(false)
      },
      () => {
        setMessage(
          'Could not get your location. Allow location access for this site, or paste the coordinates from Google Maps instead.'
        )
        setBusy(false)
      },
      { enableHighAccuracy: true, timeout: 15000 }
    )
  }

  return (
    <div className="space-y-2">
      <input
        type="text"
        name="location"
        required
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Location, for example 9.450566, -0.847530"
        className={inputClass}
      />
      <button
        type="button"
        onClick={fillFromPhone}
        disabled={busy}
        className="w-full rounded-md border border-neutral-700 px-3 py-2 text-sm text-neutral-200 hover:border-accent disabled:opacity-60"
      >
        {busy ? 'Getting your location...' : 'Use my current location'}
      </button>
      {message && <p className="text-xs text-neutral-400">{message}</p>}
      <p className="text-xs text-neutral-500">
        Or open Google Maps, right-click the exact spot of the station, and tap the two numbers at
        the top of the menu to copy them. Then paste them here.
      </p>
    </div>
  )
}
