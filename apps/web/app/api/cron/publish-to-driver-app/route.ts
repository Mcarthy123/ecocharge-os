import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'
export const revalidate = 0
export const fetchCache = 'force-no-store'

// Takes the city from the end of the address, for example "Main Road, Tamale" gives "Tamale".
const cityFromAddress = (address: string | null) => {
  const parts = (address ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
  return parts.length ? parts[parts.length - 1] : 'Ghana'
}

// Publishes every ACTIVE (approved) station and its chargers to the main app,
// so drivers can see and reserve them. Safe to run again and again.
// A station with no location is skipped, because the main app cannot place it on the map.
export async function GET(request: Request) {
  const authHeader = request.headers.get('authorization')
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const ghanaUrl = process.env.GHANA_SUPABASE_URL
  const publishSecret = process.env.GHANA_PUBLISH_SECRET
  if (!ghanaUrl || !publishSecret) {
    return NextResponse.json(
      { error: 'GHANA_SUPABASE_URL and GHANA_PUBLISH_SECRET must both be set' },
      { status: 500 }
    )
  }

  const os = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      auth: { persistSession: false },
      global: {
        // Never reuse an old answer: always ask the database for fresh data.
        fetch: (input: any, init: any) => fetch(input, { ...init, cache: 'no-store' }),
      },
    }
  )

  const { data: stations, error } = await os
    .from('stations')
    .select('id, name, address, lat, lng, ghana_station_id, photos, amenities')
    .eq('status', 'active')

  if (error || !stations) {
    return NextResponse.json(
      { error: 'Failed to load stations', detail: error?.message ?? null },
      { status: 500 }
    )
  }

  // OS chargers that were linked by hand keep using their main-app charger id.
  const { data: maps } = await os
    .from('ghana_charger_map')
    .select('os_charger_id, ghana_charger_id')
  const mapByOsId = new Map<string, string>(
    (maps ?? []).map((m: any) => [m.os_charger_id, m.ghana_charger_id] as [string, string])
  )

  const results: any[] = []

  for (const s of stations as any[]) {
    // Without a location the main app cannot show the station, so do not publish it.
    if (s.lat == null || s.lng == null) {
      results.push({
        station: s.name,
        ok: false,
        skipped: true,
        error: 'Skipped: this station has no location (lat and lng) set in OS.',
      })
      continue
    }

    const { data: chargers } = await os
      .from('chargers')
      .select('id, ocpp_charge_point_id, power_kw, connector_type, price_per_kwh')
      .eq('station_id', s.id)

    const payload = {
      station: {
        name: s.name,
        address: s.address,
        lat: s.lat,
        lng: s.lng,
        city: cityFromAddress(s.address),
        ghana_station_id: s.ghana_station_id ?? null,
        photo_url: Array.isArray(s.photos) && s.photos.length > 0 ? s.photos[0] : null,
        amenities: Array.isArray(s.amenities) ? s.amenities : null,
      },
      chargers: (chargers ?? [])
        .map((c: any) => ({
          id: mapByOsId.get(c.id) ?? c.ocpp_charge_point_id,
          name: c.ocpp_charge_point_id,
          power_kw: c.power_kw ?? null,
          connector_type: c.connector_type ?? null,
          price_per_kwh: c.price_per_kwh ?? null,
        }))
        .filter((c: any) => !!c.id),
    }

    try {
      const res = await fetch(`${ghanaUrl}/functions/v1/publish-station`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-publish-secret': publishSecret,
        },
        body: JSON.stringify(payload),
        cache: 'no-store',
      })
      const body: any = await res.json().catch(() => null)

      if (!res.ok) {
        results.push({
          station: s.name,
          ok: false,
          status: res.status,
          error: body?.error ?? 'Request to the main app failed',
        })
        continue
      }

      // Remember which main-app station this one became, so later runs update the same one.
      if (body?.ghana_station_id && body.ghana_station_id !== s.ghana_station_id) {
        await os.from('stations').update({ ghana_station_id: body.ghana_station_id }).eq('id', s.id)
      }

      results.push({
        station: s.name,
        ok: true,
        ghana_station_id: body?.ghana_station_id,
        chargers: body?.chargers,
      })
    } catch (e: any) {
      results.push({ station: s.name, ok: false, error: String(e?.message ?? e) })
    }
  }

  return NextResponse.json({
    published: results.filter((r) => r.ok).length,
    skipped: results.filter((r) => r.skipped).length,
    seen: (stations as any[]).map((s) => s.name),
    results,
  })
}
