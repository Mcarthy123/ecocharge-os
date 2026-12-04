'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'

function back(message: string): never {
  redirect(`/owner/wallet?error=${encodeURIComponent(message)}`)
}

async function paystack(path: string, method = 'GET', body?: unknown) {
  const res = await fetch(`https://api.paystack.co${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  return await res.json().catch(() => null)
}

// Saves where an owner wants to be paid. The account is checked with Paystack
// first, so money cannot be sent to a wrong or made-up account.
// A new or changed account always starts as "pending" until EcoCharge confirms it.
export async function savePayoutAccount(formData: FormData) {
  const choice = formData.get('destination')?.toString() ?? '' // "ghipss:GH010100" or "mobile_money:MTN"
  const accountNumber = formData.get('accountNumber')?.toString().replace(/\s+/g, '') ?? ''
  const typedName = formData.get('accountName')?.toString().trim() ?? ''

  const [payoutKind, bankCode] = choice.split(':')
  if ((payoutKind !== 'ghipss' && payoutKind !== 'mobile_money') || !bankCode) {
    return back('Please choose a bank or mobile money network.')
  }
  if (!/^[0-9]{6,20}$/.test(accountNumber)) {
    return back('Please enter a valid account or phone number (digits only).')
  }
  if (payoutKind === 'mobile_money' && typedName.length < 3) {
    return back('Please type the name registered on the mobile money account.')
  }
  if (!process.env.PAYSTACK_SECRET_KEY || !process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.NEXT_PUBLIC_SUPABASE_URL) {
    console.error('savePayoutAccount: missing server settings')
    return back('Payouts are not set up yet. Please try again later.')
  }

  const supabase = createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return redirect('/login')

  const { data: membership } = await supabase
    .from('organization_members')
    .select('organization_id')
    .eq('user_id', user.id)
    .eq('role', 'owner')
    .limit(1)
    .maybeSingle()
  if (!membership) return back('Only the business owner can set payout details.')

  // Banks: ask Paystack who owns this account number.
  let accountName = typedName
  if (payoutKind === 'ghipss') {
    const r = await paystack(
      `/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(bankCode)}`
    )
    if (!r?.status || !r.data?.account_name) {
      return back('We could not verify that bank account. Please check the number and the bank.')
    }
    accountName = String(r.data.account_name)
  }

  const recipient = await paystack('/transferrecipient', 'POST', {
    type: payoutKind,
    name: accountName,
    account_number: accountNumber,
    bank_code: bankCode,
    currency: 'GHS',
  })
  if (!recipient?.status || !recipient.data?.recipient_code) {
    console.error('savePayoutAccount: recipient failed', recipient?.message)
    return back('Paystack could not accept these payout details. Please check them and try again.')
  }

  const admin = createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false } }
  )
  const { error } = await admin.from('payout_accounts').upsert(
    {
      organization_id: membership.organization_id,
      payout_type: payoutKind === 'ghipss' ? 'bank' : 'mobile_money',
      bank_code: bankCode,
      account_number: accountNumber,
      account_name: accountName,
      paystack_recipient_code: recipient.data.recipient_code,
      status: 'pending',
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'organization_id' }
  )
  if (error) {
    console.error('savePayoutAccount: save failed', error.message)
    return back('Could not save your payout details. Please try again.')
  }

  revalidatePath('/owner/wallet')
  redirect('/owner/wallet?saved=1')
}
