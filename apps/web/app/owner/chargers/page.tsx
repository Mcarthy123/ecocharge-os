export const dynamic = 'force-dynamic'

import Link from 'next/link'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/server'

// "value" is what the database accepts (see the chargers_connector_type_check rule).
// "label" is what the owner sees on screen.
const CONNECTORS = [
  { value: 'Type2', label: 'Type 2' },
  { value: 'CCS2', label: 'CCS2' },
  { value: 'CHAdeMO', label: 'CHAdeMO' },
  { value: 'GBT', label: 'GB/T' },
]

const connectorLabel = (value: string | null) =>
  value ? CONNECTORS.find((c) => c.value === value)?.label ?? value : null

const STATUS_STYLES: Record<string, string> = {
  available: 'bg-accent/20 text-accent',
  in_use: 'bg-blue-500/20 text-blue-400',
  offline: 'bg-neutral-800 text-neutral-400',
  maintenance: 'bg-yellow-500/20 text-yellow-400',
}

const fmtWhen = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', {
    timeZone: 'Africa/Accra',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })

// The price a driver pays per kWh. This is a sanity check only (typing 85 instead
// of 0.85). EcoCharge can set stricter minimum and maximum limits later.
const MAX_PRICE_PER_KWH = 50

// Reads the price box. Empty means "no price yet". Returns a message if it is not valid.
function parsePrice(raw: string): { price: number | null; error: string | null } {
  const text = raw.trim()
  if (text === '') return { price: null, error: null }
  const price = Number(text)
  if (!Number.isFinite(price) || price <= 0 || price > MAX_PRICE_PER_KWH) {
    return {
      price: null,
      error: `Enter the price per kWh in cedis, for example 3.50 (more than 0 and up to ${MAX_PRICE_PER_KWH}).`,
    }
  }
  return { price: Math.round(price * 100) / 100, error: null }
}

// Finds the organization the signed-in user owns (same rule as the other owner pages).
async function getOwnerOrg() {
  const supabase = createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { supabase, orgId: null as string | null }

  const { data: membership } = await supabase
    .from('organization_members')
    .select('organization_id')
    .eq('user_id', user.id)
    .eq('role', 'owner')
    .limit(1)
    .maybeSingle()

  return { supabase, orgId: ((membership as any)?.organization_id ?? null) as string | null }
}

async function addCharger(formData: FormData) {
  'use server'

  const fail = (message: string): never =>
    redirect('/owner/chargers?error=' + encodeURIComponent(message))

  const { supabase, orgId } = await getOwnerOrg()
  if (!orgId) redirect('/owner/onboarding')

  const stationId = String(formData.get('stationId') ?? '')
  const chargePointId = String(formData.get('chargePointId') ?? '').trim()
  const connector = String(formData.get('connector') ?? '')
  const powerKw = Number(formData.get('powerKw'))
  const { price, error: priceError } = parsePrice(String(formData.get('price') ?? ''))

  if (!/^[A-Za-z0-9_-]{3,40}$/.test(chargePointId)) {
    fail('The Charge Point ID must be 3 to 40 letters, numbers, dashes or underscores.')
  }
  if (!CONNECTORS.some((c) => c.value === connector)) {
    fail('Choose a connector type.')
  }
  if (!Number.isFinite(powerKw) || powerKw <= 0 || powerKw > 1000) {
    fail('Enter the charger power in kW, for example 22.')
  }
  if (priceError) {
    fail(priceError)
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

  // A Charge Point ID must be unique across all owners, so check with the admin key.
  const admin = createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )
  const { data: existing } = await admin
    .from('chargers')
    .select('id')
    .eq('ocpp_charge_point_id', chargePointId)
    .limit(1)
  if (existing && existing.length > 0) {
    fail('That Charge Point ID is already registered. Choose a different one.')
  }

  const { error } = await supabase.from('chargers').insert({
    station_id: stationId,
    ocpp_charge_point_id: chargePointId,
    connector_type: connector,
    power_kw: powerKw,
    price_per_kwh: price,
    status: 'offline',
  })
  if (error) {
    fail('Could not add the charger: ' + error.message)
  }

  revalidatePath('/owner/chargers')
  redirect('/owner/chargers?added=' + encodeURIComponent(chargePointId))
}

async function setChargerPrice(formData: FormData) {
  'use server'

  const fail = (message: string): never =>
    redirect('/owner/chargers?error=' + encodeURIComponent(message))

  const { supabase, orgId } = await getOwnerOrg()
  if (!orgId) redirect('/owner/onboarding')

  const chargerId = String(formData.get('chargerId') ?? '')
  const { price, error: priceError } = parsePrice(String(formData.get('price') ?? ''))
  if (priceError) fail(priceError)
  if (price === null) fail('Enter a price per kWh.')

  // Only chargers at the signed-in owner's own stations can be changed.
  const { data: stationRows } = await supabase
    .from('stations')
    .select('id')
    .eq('organization_id', orgId)
  const stationIds = (stationRows ?? []).map((s: any) => s.id)
  if (stationIds.length === 0) fail('You have no stations yet.')

  const { data: updated, error } = await supabase
    .from('chargers')
    .update({ price_per_kwh: price })
    .eq('id', chargerId)
    .in('station_id', stationIds)
    .select('id')
  if (error) {
    fail('Could not save the price: ' + error.message)
  }
  if (!updated || updated.length === 0) {
    fail('Could not save the price for that charger.')
  }

  revalidatePath('/owner/chargers')
  redirect('/owner/chargers?priced=1')
}

export default async function OwnerChargersPage({
  searchParams,
}: {
  searchParams: { added?: string; priced?: string; error?: string }
}) {
  const { supabase, orgId } = await getOwnerOrg()
  if (!orgId) redirect('/owner/onboarding')

  const { data: stationRows } = await supabase
    .from('stations')
    .select('id, name, status')
    .eq('organization_id', orgId)
    .order('name')
  const stations: any[] = stationRows ?? []
  const stationIds = stations.map((s) => s.id)

  let chargers: any[] = []
  if (stationIds.length) {
    const { data } = await supabase
      .from('chargers')
      .select(
        'id, station_id, ocpp_charge_point_id, connector_type, power_kw, price_per_kwh, status, last_heartbeat_at'
      )
      .in('station_id', stationIds)
      .order('ocpp_charge_point_id')
    chargers = data ?? []
  }

  const serverAddress = process.env.OCPP_SERVER_URL

  const inputClass =
    'w-full rounded-md border border-neutral-800 bg-base-900 px-3 py-2 text-base outline-none focus:border-accent sm:text-sm'

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-semibold">Chargers</h1>
        <p className="text-sm text-neutral-400">
          Add the chargers at your stations, set your price per kWh and see whether they are
          connected.
        </p>
      </div>

      {searchParams.added && (
        <div className="rounded-lg border border-accent/40 bg-accent/10 p-3 text-sm text-accent">
          Charger {searchParams.added} added. It shows as offline until the physical charger
          connects.
        </div>
      )}
      {searchParams.priced && (
        <div className="rounded-lg border border-accent/40 bg-accent/10 p-3 text-sm text-accent">
          Price saved. Drivers see it within a few minutes.
        </div>
      )}
      {searchParams.error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-400">
          {searchParams.error}
        </div>
      )}

      <div className="rounded-lg border border-neutral-800 bg-base-900 p-4 text-sm text-neutral-300">
        <p className="font-medium text-neutral-100">How to connect a charger</p>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-neutral-400">
          <li>Add the charger below and choose its Charge Point ID.</li>
          <li>
            In the charger&apos;s settings, enter the same Charge Point ID and this server address:{' '}
            <span className="break-all text-neutral-200">
              {serverAddress ?? 'EcoCharge will send you the server address'}
            </span>
          </li>
          <li>When the charger connects, its status here updates by itself.</li>
        </ol>
      </div>

      {stations.length === 0 ? (
        <div className="space-y-3">
          <p className="text-sm text-neutral-400">
            You need a station before you can add chargers.
          </p>
          <Link
            href="/owner/stations/new"
            className="inline-block rounded-md bg-accent px-4 py-2 text-sm font-medium text-base-950 hover:bg-accent-muted"
          >
            Add a station
          </Link>
        </div>
      ) : (
        stations.map((station) => {
          const stationChargers = chargers.filter((c) => c.station_id === station.id)
          return (
            <section key={station.id} className="space-y-3 rounded-lg border border-neutral-800 p-4">
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-sm font-semibold">{station.name}</h2>
                {station.status !== 'active' && (
                  <span className="shrink-0 rounded-full bg-yellow-500/20 px-2 py-0.5 text-xs text-yellow-400">
                    Awaiting approval
                  </span>
                )}
              </div>
              {station.status !== 'active' && (
                <p className="text-xs text-neutral-500">
                  Drivers can&apos;t see this station until it is approved. You can add chargers
                  now.
                </p>
              )}

              {stationChargers.length === 0 ? (
                <p className="text-sm text-neutral-500">No chargers at this station yet.</p>
              ) : (
                <div className="divide-y divide-neutral-800 rounded-md border border-neutral-800">
                  {stationChargers.map((c) => (
                    <div key={c.id} className="space-y-2 p-3">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-medium">{c.ocpp_charge_point_id}</p>
                          <p className="text-xs text-neutral-500">
                            {connectorLabel(c.connector_type) ?? 'Connector not set'}
                            {c.power_kw != null ? ` · ${c.power_kw} kW` : ''}
                            {' · '}
                            {c.price_per_kwh != null
                              ? `GH₵${Number(c.price_per_kwh).toFixed(2)}/kWh`
                              : 'No price set'}
                            {' · '}
                            {c.last_heartbeat_at
                              ? `Last seen ${fmtWhen(c.last_heartbeat_at)}`
                              : 'Waiting for the charger to connect'}
                          </p>
                        </div>
                        <span
                          className={
                            'shrink-0 rounded-full px-2 py-0.5 text-xs ' +
                            (STATUS_STYLES[c.status] ?? 'bg-neutral-800 text-neutral-400')
                          }
                        >
                          {String(c.status ?? 'offline').replace('_', ' ')}
                        </span>
                      </div>
                      <form action={setChargerPrice} className="flex items-center gap-2">
                        <input type="hidden" name="chargerId" value={c.id} />
                        <input
                          name="price"
                          type="number"
                          step="0.01"
                          min="0.01"
                          max={MAX_PRICE_PER_KWH}
                          required
                          defaultValue={c.price_per_kwh ?? ''}
                          placeholder="Price GH₵ per kWh"
                          className={inputClass}
                        />
                        <button
                          type="submit"
                          className="shrink-0 rounded-md border border-neutral-700 px-3 py-2 text-sm hover:bg-base-800"
                        >
                          {c.price_per_kwh != null ? 'Update price' : 'Set price'}
                        </button>
                      </form>
                    </div>
                  ))}
                </div>
              )}

              <form action={addCharger} className="space-y-2 pt-1">
                <input type="hidden" name="stationId" value={station.id} />
                <p className="text-xs font-medium text-neutral-400">Add a charger to this station</p>
                <input
                  name="chargePointId"
                  required
                  placeholder="Charge Point ID, for example TAMALE-02"
                  className={inputClass}
                />
                <div className="grid grid-cols-2 gap-2">
                  <select name="connector" defaultValue="Type2" className={inputClass}>
                    {CONNECTORS.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <input
                    name="powerKw"
                    type="number"
                    step="0.1"
                    min="1"
                    required
                    placeholder="Power (kW)"
                    className={inputClass}
                  />
                </div>
                <input
                  name="price"
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={MAX_PRICE_PER_KWH}
                  placeholder="Price GH₵ per kWh (you can set it later)"
                  className={inputClass}
                />
                <button
                  type="submit"
                  className="w-full rounded-md bg-accent px-3 py-2 text-sm font-medium text-base-950 hover:bg-accent-muted sm:w-auto"
                >
                  Add charger
                </button>
              </form>
            </section>
          )
        })
      )}
    </div>
  )
}
