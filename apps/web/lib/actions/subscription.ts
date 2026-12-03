'use server'

import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'

function back(message: string): never {
  redirect(`/owner/subscription?error=${encodeURIComponent(message)}`)
}

// Starts a yearly subscription payment for the logged-in owner's organization.
// The price always comes from the plans table, never from the browser.
export async function startSubscriptionPayment(formData: FormData) {
  const planKey = formData.get('planKey')?.toString()
  if (!planKey) return back('Please pick a plan.')

  const secret = process.env.PAYSTACK_SECRET_KEY
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!secret || !serviceKey || !supabaseUrl) {
    console.error('startSubscriptionPayment: missing server settings')
    return back('Payments are not set up yet. Please try again later.')
  }

  const supabase = createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user || !user.email) return redirect('/login')

  const { data: membership } = await supabase
    .from('organization_members')
    .select('organization_id')
    .eq('user_id', user.id)
    .eq('role', 'owner')
    .limit(1)
    .maybeSingle()
  if (!membership) return back('Only the business owner can subscribe.')

  const { data: plan } = await supabase
    .from('plans')
    .select('key, name, price_pesewas, contact_only')
    .eq('key', planKey)
    .maybeSingle()
  if (!plan || plan.contact_only || !plan.price_pesewas || plan.price_pesewas <= 0) {
    return back('This plan cannot be paid for online. Please contact us.')
  }

  const orgId = String(membership.organization_id)
  const reference = `SUB-${orgId.slice(0, 8)}-${Date.now()}`
  const admin = createAdminClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false },
  })

  // Record the payment first, so a payment can never arrive without a record.
  const { error: insertError } = await admin.from('subscription_payments').insert({
    organization_id: orgId,
    reference,
    amount_pesewas: plan.price_pesewas,
    currency: 'GHS',
    status: 'pending',
    paystack_data: { plan_key: plan.key },
  })
  if (insertError) {
    console.error('startSubscriptionPayment: could not record payment', insertError.message)
    return back('Could not start the payment. Please try again.')
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'https://ecocharge-os.vercel.app'

  const res = await fetch('https://api.paystack.co/transaction/initialize', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      email: user.email,
      amount: plan.price_pesewas,
      currency: 'GHS',
      reference,
      callback_url: `${appUrl}/owner/subscription?paid=1`,
      metadata: { type: 'subscription', organization_id: orgId, plan_key: plan.key },
    }),
  })
  const data = await res.json().catch(() => null)

  if (!data?.status || !data.data?.authorization_url) {
    console.error('startSubscriptionPayment: Paystack init failed', data?.message)
    await admin
      .from('subscription_payments')
      .update({ status: 'failed' })
      .eq('reference', reference)
      .eq('status', 'pending')
    return back('Paystack could not start the payment. Please try again.')
  }

  redirect(data.data.authorization_url)
}
