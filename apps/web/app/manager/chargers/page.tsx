export const dynamic = 'force-dynamic'

import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { updateChargerStatus } from '@/lib/actions/chargers'

const STATUS_OPTIONS = ['available', 'charging', 'offline', 'reserved', 'fault', 'maintenance']

const STATUS_STYLES: Record<string, string> = {
  available: 'bg-accent/15 text-accent',
  charging: 'bg-yellow-500/15 text-yellow-400',
  offline: 'bg-neutral-800 text-neutral-400',
  reserved: 'bg-blue-500/15 text-blue-400',
  fault: 'bg-red-500/15 text-red-400',
  maintenance: 'bg-neutral-800 text-neutral-300',
}

const BORDER_STYLES: Record<string, string> = {
  available: 'border-accent/30',
  charging: 'border-yellow-500/30',
  reserved: 'border-blue-500/30',
  fault: 'border-red-500/40',
}

const STATUS_LABELS: Record<string, string> = {
  available: 'Available',
  charging: 'Charging',
  offline: 'Offline',
  reserved: 'Reserved',
  fault: 'Fault',
  maintenance: 'Maintenance',
}

export default async function ManagerChargersPage() {
  const supabase = createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  const { data: membership } = await supabase
    .from('organization_members')
    .select('organization_id')
    .eq('user_id', user!.id)
    .in('role', ['manager', 'owner'])
    .limit(1)
    .maybeSingle()

  if (!membership) redirect('/unauthorized')

  const { data: chargerRows } = await supabase
    .from('chargers')
    .select(
      'id, ocpp_charge_point_id, connector_type, power_kw, status, stations!inner(id, name, organization_id)'
    )
    .eq('stations.organization_id', membership.organization_id)
    .order('ocpp_charge_point_id', { ascending: true })

  const chargers: any[] = chargerRows ?? []

  // Group by station
  const stationNames: string[] = []
  const byStation = new Map<string, any[]>()
  for (const c of chargers) {
    const name = String(c.stations?.name ?? 'Station')
    if (!byStation.has(name)) {
      byStation.set(name, [])
      stationNames.push(name)
    }
    byStation.get(name)!.push(c)
  }
  stationNames.sort((a, b) => a.localeCompare(b))

  const count = (...names: string[]) => chargers.filter((c) => names.includes(c.status)).length

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-semibold">Chargers</h1>
        <p className="text-sm text-neutral-400">
          Set a charger&apos;s status by hand if you need to. Chargers that are connected to the
          EcoCharge server also update on their own.
        </p>
        {chargers.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            <span className="rounded-full bg-accent/15 px-3 py-1 text-accent">{count('available')} available</span>
            <span className="rounded-full bg-yellow-500/15 px-3 py-1 text-yellow-400">
              {count('charging', 'reserved')} in use
            </span>
            <span className="rounded-full bg-base-800 px-3 py-1 text-neutral-300">
              {count('offline', 'fault', 'maintenance')} not available
            </span>
          </div>
        )}
      </div>

      {chargers.length === 0 ? (
        <div className="rounded-xl border border-dashed border-neutral-700 p-6 text-center">
          <p className="text-sm font-medium">No chargers yet</p>
          <p className="mt-1 text-sm text-neutral-400">
            Ask the station owner to add chargers to a station. They will show up here.
          </p>
        </div>
      ) : (
        stationNames.map((name) => (
          <section key={name} className="space-y-3">
            <h2 className="text-sm font-medium text-neutral-300">{name}</h2>
            {byStation.get(name)!.map((charger) => (
              <div
                key={charger.id}
                className={
                  'rounded-xl border bg-base-900 p-4 ' + (BORDER_STYLES[charger.status] ?? 'border-neutral-800')
                }
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium">{charger.ocpp_charge_point_id}</p>
                    <p className="text-xs text-neutral-500">
                      {charger.connector_type ?? 'Connector not listed'}
                      {charger.power_kw ? ` · ${charger.power_kw} kW` : ''}
                    </p>
                  </div>
                  <span
                    className={
                      'rounded-full px-3 py-1 text-xs ' +
                      (STATUS_STYLES[charger.status] ?? 'bg-neutral-800 text-neutral-400')
                    }
                  >
                    {STATUS_LABELS[charger.status] ?? charger.status}
                  </span>
                </div>

                <form action={updateChargerStatus} className="mt-4 flex items-center gap-2">
                  <input type="hidden" name="chargerId" value={charger.id} />
                  <select
                    name="newStatus"
                    defaultValue={charger.status}
                    className="w-full rounded-lg border border-neutral-800 bg-base-950 px-3 py-2 text-base outline-none focus:border-accent sm:text-sm"
                  >
                    {STATUS_OPTIONS.map((status) => (
                      <option key={status} value={status}>
                        {STATUS_LABELS[status] ?? status}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    className="whitespace-nowrap rounded-lg border border-neutral-700 px-4 py-2 text-sm hover:bg-base-800"
                  >
                    Update
                  </button>
                </form>
              </div>
            ))}
          </section>
        ))
      )}
    </div>
  )
}
