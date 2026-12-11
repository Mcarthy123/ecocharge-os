export const dynamic = 'force-dynamic'

import Link from 'next/link'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/server'
import StationPhotoUpload from './StationPhotoUpload'

const MAX_PHOTO_BYTES = 1_500_000

// What a station can offer. "value" is stored in the database and shown to drivers.
const AMENITIES = [
  { value: 'wifi', label: 'Free Wi-Fi' },
  { value: 'cafe', label: 'Café' },
  { value: 'food', label: 'Food' },
  { value: 'shop', label: 'Shop' },
  { value: 'restroom', label: 'Restroom' },
  { value: 'security', label: '24/7 Security' },
  { value: 'parking', label: 'Parking' },
  { value: 'lounge', label: 'Waiting lounge' },
]

async function uploadStationPhoto(formData: FormData) {
  'use server'

  const fail = (message: string): never =>
    redirect('/owner/stations?error=' + encodeURIComponent(message))

  const supabase = createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: membership } = await supabase
    .from('organization_members')
    .select('organization_id')
    .eq('user_id', user.id)
    .eq('role', 'owner')
    .limit(1)
    .maybeSingle()
  const orgId = (membership as any)?.organization_id as string | undefined
  if (!orgId) redirect('/owner/onboarding')

  const stationId = String(formData.get('stationId') ?? '')
  const file = formData.get('photo')

  if (!(file instanceof File) || file.size === 0) {
    fail('Choose a photo first.')
  }
  const photo = file as File
  if (photo.type !== 'image/jpeg') {
    fail('The photo must be a JPG. Pick it again so it can be prepared.')
  }
  if (photo.size > MAX_PHOTO_BYTES) {
    fail('That photo is too large. Pick it again so it can be shrunk.')
  }

  // The station must belong to the signed-in owner's organization.
  const { data: station } = await supabase
    .from('stations')
    .select('id')
    .eq('id', stationId)
    .eq('organization_id', orgId)
    .maybeSingle()
  if (!station) {
    fail('That station was not found in your organization.')
  }

  const admin = createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )
  const path = orgId + '/' + stationId + '-' + Date.now() + '.jpg'
  const { error: uploadError } = await admin.storage
    .from('station-photos')
    .upload(path, Buffer.from(await photo.arrayBuffer()), {
      contentType: 'image/jpeg',
      upsert: false,
    })
  if (uploadError) {
    fail('Could not upload the photo: ' + uploadError.message)
  }

  const { data: publicUrl } = admin.storage.from('station-photos').getPublicUrl(path)

  const { error: updateError } = await supabase
    .from('stations')
    .update({ photos: [publicUrl.publicUrl] })
    .eq('id', stationId)
    .eq('organization_id', orgId)
  if (updateError) {
    fail('The photo uploaded but could not be saved: ' + updateError.message)
  }

  revalidatePath('/owner/stations')
  redirect('/owner/stations?saved=1')
}

async function saveAmenities(formData: FormData) {
  'use server'

  const fail = (message: string): never =>
    redirect('/owner/stations?error=' + encodeURIComponent(message))

  const supabase = createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: membership } = await supabase
    .from('organization_members')
    .select('organization_id')
    .eq('user_id', user.id)
    .eq('role', 'owner')
    .limit(1)
    .maybeSingle()
  const orgId = (membership as any)?.organization_id as string | undefined
  if (!orgId) redirect('/owner/onboarding')

  const stationId = String(formData.get('stationId') ?? '')
  const allowed = AMENITIES.map((a) => a.value)
  const chosen = formData.getAll('amenity').map(String).filter((v) => allowed.includes(v))
  const unique = Array.from(new Set(chosen))

  const { data: updated, error } = await supabase
    .from('stations')
    .update({ amenities: unique })
    .eq('id', stationId)
    .eq('organization_id', orgId)
    .select('id')
  if (error) {
    fail('Could not save the amenities: ' + error.message)
  }
  if (!updated || updated.length === 0) {
    fail('That station was not found in your organization.')
  }

  revalidatePath('/owner/stations')
  redirect('/owner/stations?amenities=1')
}

export default async function OwnerStationsPage({
  searchParams,
}: {
  searchParams: { saved?: string; amenities?: string; error?: string }
}) {
  const supabase = createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  const { data: membership } = await supabase
    .from('organization_members')
    .select('organization_id')
    .eq('user_id', user!.id)
    .eq('role', 'owner')
    .limit(1)
    .maybeSingle()

  // No organization yet — send them to create one first rather than
  // showing an empty/confusing stations list.
  if (!membership) redirect('/owner/onboarding')

  const { data: stations } = await supabase
    .from('stations')
    .select('id, name, address, status, photos, amenities, created_at')
    .eq('organization_id', membership.organization_id)
    .order('created_at', { ascending: false })

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold">Stations</h1>
        <Link
          href="/owner/stations/new"
          className="rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-base-950 hover:bg-accent-muted"
        >
          + Add station
        </Link>
      </div>

      {searchParams.saved && (
        <div className="rounded-lg border border-accent/40 bg-accent/10 p-3 text-sm text-accent">
          Station photo saved.
        </div>
      )}
      {searchParams.amenities && (
        <div className="rounded-lg border border-accent/40 bg-accent/10 p-3 text-sm text-accent">
          Amenities saved. Drivers see them within a few minutes.
        </div>
      )}
      {searchParams.error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-400">
          {searchParams.error}
        </div>
      )}

      {!stations || stations.length === 0 ? (
        <p className="text-sm text-neutral-400">
          No stations yet.{' '}
          <Link href="/owner/stations/new" className="text-accent hover:underline">
            Add your first one
          </Link>
          .
        </p>
      ) : (
        <div className="divide-y divide-neutral-800 rounded-lg border border-neutral-800">
          {stations.map((station: any) => {
            const photoUrl: string | null =
              Array.isArray(station.photos) && station.photos.length > 0 ? station.photos[0] : null
            return (
              <div key={station.id} className="space-y-3 p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    {photoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={photoUrl}
                        alt={station.name}
                        className="h-14 w-20 shrink-0 rounded-md object-cover"
                      />
                    ) : (
                      <div className="flex h-14 w-20 shrink-0 items-center justify-center rounded-md bg-neutral-900 text-xs text-neutral-600">
                        No photo
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{station.name}</p>
                      {station.address && (
                        <p className="text-xs text-neutral-500">{station.address}</p>
                      )}
                    </div>
                  </div>
                  <span
                    className={
                      'shrink-0 rounded-full px-2 py-0.5 text-xs ' +
                      (station.status === 'active'
                        ? 'bg-accent/20 text-accent'
                        : 'bg-neutral-800 text-neutral-400')
                    }
                  >
                    {station.status.replace('_', ' ')}
                  </span>
                </div>
                <StationPhotoUpload
                  stationId={station.id}
                  hasPhoto={!!photoUrl}
                  action={uploadStationPhoto}
                />
                <form action={saveAmenities} className="space-y-2 border-t border-neutral-800 pt-3">
                  <input type="hidden" name="stationId" value={station.id} />
                  <p className="text-xs font-medium text-neutral-400">
                    What does this station offer?
                    {station.amenities == null && (
                      <span className="ml-1 font-normal text-neutral-500">
                        Not listed yet. Drivers see &quot;not listed&quot; until you save.
                      </span>
                    )}
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {AMENITIES.map((a) => (
                      <label key={a.value} className="flex items-center gap-2 text-sm text-neutral-200">
                        <input
                          type="checkbox"
                          name="amenity"
                          value={a.value}
                          defaultChecked={Array.isArray(station.amenities) && station.amenities.includes(a.value)}
                          className="h-4 w-4"
                        />
                        {a.label}
                      </label>
                    ))}
                  </div>
                  <p className="text-xs text-neutral-500">
                    Anything you leave unticked is shown to drivers as not available.
                  </p>
                  <button
                    type="submit"
                    className="rounded-md bg-accent px-3 py-2 text-xs font-medium text-base-950 hover:bg-accent-muted"
                  >
                    Save amenities
                  </button>
                </form>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
