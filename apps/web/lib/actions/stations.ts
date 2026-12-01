'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'

// Sends the owner back to the form with a message they can read.
const backWithError = (message: string): never =>
  redirect('/owner/stations/new?error=' + encodeURIComponent(message))

// Reads "9.450566, -0.847530" (the way Google Maps copies it) into two numbers.
function parseLocation(raw: string) {
  const parts = raw.split(/[,\s]+/).filter(Boolean)
  if (parts.length !== 2) return null
  const lat = Number(parts[0])
  const lng = Number(parts[1])
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  return { lat, lng }
}

export async function createStation(formData: FormData) {
  const name = formData.get('name')?.toString().trim()
  const address = formData.get('address')?.toString().trim()
  const location = formData.get('location')?.toString().trim()
  const organizationId = formData.get('organizationId')?.toString()

  if (!name || !organizationId) {
    return backWithError('Enter the station name.')
  }
  if (!address || address.length < 3) {
    return backWithError('Enter the station address, with the town last, for example Main Road, Kanville.')
  }
  if (!location) {
    return backWithError('Add the station location. Tap "Use my current location" or paste the coordinates from Google Maps.')
  }

  const point = parseLocation(location)
  if (!point) {
    return backWithError('The location must be two numbers, for example 9.450566, -0.847530.')
  }
  // Roughly the area of Ghana. This catches swapped or mistyped numbers.
  if (point.lat < 4 || point.lat > 12 || point.lng < -4 || point.lng > 2) {
    return backWithError('That location is outside Ghana. Check the two numbers (latitude first, then longitude).')
  }

  const supabase = createClient()

  const { error } = await supabase.from('stations').insert({
    organization_id: organizationId,
    name,
    address,
    lat: point.lat,
    lng: point.lng,
    status: 'pending_approval',
  })

  if (error) {
    console.error('createStation failed:', error.message)
    return backWithError('Could not add the station: ' + error.message)
  }

  revalidatePath('/owner/stations')
  redirect('/owner/stations')
}
