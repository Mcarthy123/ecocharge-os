export const dynamic = 'force-dynamic'

import { createClient } from '@/lib/supabase/server'
import { savePayoutAccount } from '@/lib/actions/payouts'

const fmtGhs = (pesewas: number) =>
  `GH₵${(pesewas / 100).toLocaleString('en-GB', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', {
    timeZone: 'Africa/Accra',
    day: 'numeric',
    month: 'short',
  })

// Banks that Paystack lists but cannot send transfers to.
const NO_TRANSFER = ['absa', 'ecobank', 'bank of ghana', 'omnibsic', 'société générale', 'societe generale']

async function loadDestinations() {
  try {
    const res = await fetch('https://api.paystack.co/bank?country=ghana&perPage=200', {
      headers: { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}` },
      cache: 'no-store',
    })
    const json = await res.json()
    const list: any[] = (json?.data ?? []).filter((b: any) => b.active !== false && b.is_deleted !== true)
    const momo = list.filter((b) => b.type === 'mobile_money')
    const banks = list.filter(
      (b) => b.type === 'ghipss' && !NO_TRANSFER.some((n) => String(b.name).toLowerCase().includes(n))
    )
    return { momo, banks }
  } catch {
    return { momo: [], banks: [] }
  }
}

export default async function OwnerEarningsPage({
  searchParams,
}: {
  searchParams: { saved?: string; error?: string }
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

  if (!membership) {
    return <p className="text-sm text-neutral-400">Create your organization first.</p>
  }
  const orgId = membership.organization_id

  const [accountRes, earningsRes, payoutsRes, rateRes, dest] = await Promise.all([
    supabase.from('payout_accounts').select('*').eq('organization_id', orgId).maybeSingle(),
    supabase
      .from('owner_earnings')
      .select('id, gross_pesewas, commission_pesewas, owner_pesewas, status, created_at')
      .eq('organization_id', orgId)
      .order('created_at', { ascending: false })
      .limit(1000),
    supabase
      .from('owner_payouts')
      .select('id, amount_pesewas, status, created_at')
      .eq('organization_id', orgId)
      .order('created_at', { ascending: false })
      .limit(10),
    supabase.from('platform_settings').select('value').eq('key', 'commission_bps').maybeSingle(),
    loadDestinations(),
  ])

  const account: any = accountRes.data
  const earnings: any[] = earningsRes.data ?? []
  const payouts: any[] = payoutsRes.data ?? []
  const bps = Number(rateRes.data?.value ?? NaN)

  const unpaid = earnings.filter((e) => e.status === 'unpaid').reduce((s, e) => s + e.owner_pesewas, 0)
  const paid = earnings.filter((e) => e.status === 'paid').reduce((s, e) => s + e.owner_pesewas, 0)
  const masked = account ? `••••${String(account.account_number).slice(-4)}` : ''

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-semibold">Earnings and payouts</h1>
        {!isNaN(bps) && (
          <p className="text-sm text-neutral-400">
            EcoCharge keeps {(bps / 100).toFixed(2).replace(/\.00$/, '')}% of each charging session. The rest is yours.
          </p>
        )}
      </div>

      {searchParams.saved === '1' && (
        <p className="rounded-md border border-accent/40 bg-accent/10 p-3 text-sm text-accent">
          Your payout details are saved. EcoCharge will confirm them before the first payout.
        </p>
      )}
      {searchParams.error && (
        <p className="rounded-md border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-400">
          {searchParams.error}
        </p>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-lg border border-neutral-800 bg-base-900 p-4">
          <p className="text-xs uppercase tracking-wide text-neutral-500">Waiting to be paid out</p>
          <p className="mt-1 text-2xl font-semibold">{fmtGhs(unpaid)}</p>
        </div>
        <div className="rounded-lg border border-neutral-800 bg-base-900 p-4">
          <p className="text-xs uppercase tracking-wide text-neutral-500">Paid out so far</p>
          <p className="mt-1 text-2xl font-semibold">{fmtGhs(paid)}</p>
        </div>
      </div>

      <div className="rounded-lg border border-neutral-800 bg-base-900 p-4">
        <p className="text-xs uppercase tracking-wide text-neutral-500">Where we pay you</p>
        {account ? (
          <div className="mt-2 text-sm">
            <p className="font-medium">{account.account_name}</p>
            <p className="text-neutral-400">
              {account.payout_type === 'bank' ? 'Bank account' : 'Mobile money'} · {masked}
            </p>
            <p className="mt-1 text-xs text-neutral-500">
              Status:{' '}
              <span className={account.status === 'verified' ? 'text-accent' : 'text-yellow-400'}>
                {account.status === 'verified' ? 'confirmed' : 'waiting for EcoCharge to confirm'}
              </span>
            </p>
          </div>
        ) : (
          <p className="mt-2 text-sm text-neutral-400">You have not added payout details yet.</p>
        )}

        <form action={savePayoutAccount} className="mt-4 space-y-3">
          <p className="text-sm font-medium">{account ? 'Change payout details' : 'Add payout details'}</p>
          <select
            name="destination"
            required
            defaultValue=""
            className="w-full rounded-md border border-neutral-800 bg-base-900 px-3 py-2 text-sm outline-none focus:border-accent"
          >
            <option value="" disabled>
              Choose mobile money or bank
            </option>
            {dest.momo.length > 0 && (
              <optgroup label="Mobile money">
                {dest.momo.map((b: any) => (
                  <option key={`m-${b.code}`} value={`mobile_money:${b.code}`}>
                    {b.name}
                  </option>
                ))}
              </optgroup>
            )}
            {dest.banks.length > 0 && (
              <optgroup label="Banks">
                {dest.banks.map((b: any) => (
                  <option key={`b-${b.code}`} value={`ghipss:${b.code}`}>
                    {b.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          <input
            type="text"
            name="accountNumber"
            required
            inputMode="numeric"
            placeholder="Phone number or account number"
            className="w-full rounded-md border border-neutral-800 bg-base-900 px-3 py-2 text-sm outline-none focus:border-accent"
          />
          <input
            type="text"
            name="accountName"
            placeholder="Name on the account (required for mobile money)"
            className="w-full rounded-md border border-neutral-800 bg-base-900 px-3 py-2 text-sm outline-none focus:border-accent"
          />
          <button
            type="submit"
            className="w-full rounded-md bg-accent px-3 py-2 text-sm font-medium text-base-950 hover:bg-accent-muted"
          >
            Save payout details
          </button>
          <p className="text-xs text-neutral-500">
            Bank accounts are checked with the bank before they are saved. Please make sure the name matches yours.
          </p>
        </form>
      </div>

      <div>
        <h2 className="mb-2 text-sm font-medium text-neutral-400">Recent charging sessions</h2>
        {earnings.length === 0 ? (
          <p className="text-sm text-neutral-500">
            No earnings yet. Each finished charging session at your stations will appear here.
          </p>
        ) : (
          <div className="divide-y divide-neutral-800 rounded-lg border border-neutral-800">
            {earnings.slice(0, 10).map((e) => (
              <div key={e.id} className="flex items-center justify-between gap-3 p-3">
                <div>
                  <p className="text-sm">{fmtDate(e.created_at)}</p>
                  <p className="text-xs text-neutral-500">
                    Paid by driver {fmtGhs(e.gross_pesewas)} · EcoCharge {fmtGhs(e.commission_pesewas)}
                  </p>
                </div>
                <p className="text-sm font-medium">{fmtGhs(e.owner_pesewas)}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      {payouts.length > 0 && (
        <div>
          <h2 className="mb-2 text-sm font-medium text-neutral-400">Payouts sent to you</h2>
          <div className="divide-y divide-neutral-800 rounded-lg border border-neutral-800">
            {payouts.map((p) => (
              <div key={p.id} className="flex items-center justify-between gap-3 p-3">
                <p className="text-sm">{fmtDate(p.created_at)}</p>
                <p className="text-sm">
                  {fmtGhs(p.amount_pesewas)} <span className="text-xs text-neutral-500">· {p.status}</span>
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
