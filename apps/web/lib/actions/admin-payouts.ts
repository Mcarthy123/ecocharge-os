'use server'

import { revalidatePath } from 'next/cache'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { getUserContext } from '@/lib/auth/getUserContext'

// Lets a platform admin confirm or reject an owner's payout account.
// Money is only ever sent to accounts that are "verified".
export async function setPayoutAccountStatus(formData: FormData) {
  const ctx = await getUserContext()
  if (!ctx || ctx.platformRole !== 'platform_admin') {
    console.error('setPayoutAccountStatus: not a platform admin')
    return
  }

  const id = formData.get('accountId')?.toString()
  const status = formData.get('status')?.toString()
  if (!id || !status || !['verified', 'rejected', 'pending'].includes(status)) {
    console.error('setPayoutAccountStatus: missing or invalid input')
    return
  }

  const admin = createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  )

  const { error } = await admin
    .from('payout_accounts')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('id', id)

  if (error) {
    console.error('setPayoutAccountStatus failed:', error.message)
    return
  }

  revalidatePath('/admin/payouts')
}
