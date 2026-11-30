import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  // Only callers that know the shared secret (GitHub Actions, Vercel Cron) may run this.
  const authHeader = request.headers.get('authorization')
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const ghana = createClient(
    process.env.GHANA_SUPABASE_URL!,
    process.env.GHANA_SUPABASE_ANON_KEY!
  )
  const os = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

  const { data: osChargers, error: osError } = await os
    .from('chargers')
    .select('id, ocpp_charge_point_id')

  if (osError || !osChargers) {
    return NextResponse.json({ error: 'Failed to load chargers' }, { status: 500 })
  }

  // Optional overrides: an OS charger linked by hand to a main-app charger with a different id.
  const { data: maps } = await os
    .from('ghana_charger_map')
    .select('os_charger_id, ghana_charger_id')
  const mapByOsId = new Map<string, string>(
    (maps ?? []).map((m: any) => [m.os_charger_id, m.ghana_charger_id] as [string, string])
  )

  // Every OS charger is matched to a main-app charger either through the map above
  // or, if there is no map entry, by an identical Charge Point ID.
  const pairs = osChargers
    .map((c: any) => ({
      osId: c.id as string,
      ghanaId: (mapByOsId.get(c.id) ?? c.ocpp_charge_point_id) as string,
    }))
    .filter((p) => !!p.ghanaId)

  if (pairs.length === 0) {
    return NextResponse.json({ synced: 0, results: [] })
  }

  const { data: ghanaChargers } = await ghana
    .from('chargers')
    .select('id, status, online, has_fault, last_heartbeat')
    .in(
      'id',
      pairs.map((p) => p.ghanaId)
    )
  const ghanaById = new Map<string, any>((ghanaChargers ?? []).map((g: any) => [g.id, g] as [string, any]))

  const results: any[] = []
  for (const p of pairs) {
    const g = ghanaById.get(p.ghanaId)
    if (!g) continue

    const mappedStatus =
      !g.online || g.has_fault ? 'offline' : g.status === 'Available' ? 'available' : 'in_use'

    const { error } = await os
      .from('chargers')
      .update({
        status: mappedStatus,
        ...(g.last_heartbeat ? { last_heartbeat_at: g.last_heartbeat } : {}),
      })
      .eq('id', p.osId)

    results.push({
      os_charger_id: p.osId,
      ghana_charger_id: p.ghanaId,
      mappedStatus,
      updateError: error?.message ?? null,
    })
  }

  return NextResponse.json({ synced: results.length, results })
}
