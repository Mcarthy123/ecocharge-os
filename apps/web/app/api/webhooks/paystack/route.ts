import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { createClient } from '@supabase/supabase-js'

function signaturesMatch(a: string | null, b: string) {
  if (!a || a.length !== b.length) return false
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b))
}

// Yearly subscription payments (references start with SUB-)
async function handleSubscription(supabase: any, tx: any) {
  const reference = String(tx.reference)

  const { data: payment, error } = await supabase
    .from('subscription_payments')
    .select('*')
    .eq('reference', reference)
    .maybeSingle()
  if (error) {
    console.error('paystack webhook: subscription lookup failed', error.message)
    return NextResponse.json({ error: 'Lookup failed' }, { status: 500 })
  }
  if (!payment) {
    console.error('paystack webhook: unknown subscription reference', reference)
    return NextResponse.json({ received: true })
  }
  if (payment.status !== 'pending' && payment.status !== 'paid') {
    return NextResponse.json({ received: true })
  }

  // The amount Paystack says was paid must match what we recorded.
  if (tx.currency !== 'GHS' || Number(tx.amount) !== Number(payment.amount_pesewas)) {
    console.error('paystack webhook: subscription amount mismatch', reference)
    if (payment.status === 'pending') {
      await supabase
        .from('subscription_payments')
        .update({
          status: 'amount_mismatch',
          paystack_data: { ...(payment.paystack_data ?? {}), paystack: tx },
        })
        .eq('reference', reference)
        .eq('status', 'pending')
    }
    return NextResponse.json({ received: true })
  }

  const planKey = payment.paystack_data?.plan_key
  if (!planKey) {
    console.error('paystack webhook: subscription payment has no plan', reference)
    return NextResponse.json({ received: true })
  }

  const { data: org, error: orgError } = await supabase
    .from('organizations')
    .select('id, current_period_end')
    .eq('id', payment.organization_id)
    .maybeSingle()
  if (orgError || !org) {
    console.error('paystack webhook: organization lookup failed', orgError?.message)
    return NextResponse.json({ error: 'Organization lookup failed' }, { status: 500 })
  }

  let periodEnd: string | null = payment.period_end

  if (payment.status === 'pending') {
    // A renewal adds a year on top of any time still left.
    const now = new Date()
    const existingEnd = org.current_period_end ? new Date(org.current_period_end) : null
    const start = existingEnd && existingEnd > now ? existingEnd : now
    const end = new Date(start)
    end.setUTCFullYear(end.getUTCFullYear() + 1)

    const { data: updated, error: updateError } = await supabase
      .from('subscription_payments')
      .update({
        status: 'paid',
        paid_at: now.toISOString(),
        period_start: start.toISOString(),
        period_end: end.toISOString(),
        paystack_data: { ...(payment.paystack_data ?? {}), paystack: tx },
      })
      .eq('reference', reference)
      .eq('status', 'pending')
      .select('period_end')
    if (updateError) {
      console.error('paystack webhook: could not mark payment paid', updateError.message)
      return NextResponse.json({ error: 'Update failed' }, { status: 500 })
    }
    if (updated && updated.length) {
      periodEnd = updated[0].period_end
    } else {
      const { data: again } = await supabase
        .from('subscription_payments')
        .select('period_end')
        .eq('reference', reference)
        .maybeSingle()
      periodEnd = again?.period_end ?? null
    }
  }

  // Safe to repeat: only moves the end date forward, never back.
  if (periodEnd) {
    const alreadyCovered =
      org.current_period_end && new Date(org.current_period_end) >= new Date(periodEnd)
    if (!alreadyCovered) {
      const { error: orgUpdateError } = await supabase
        .from('organizations')
        .update({ subscription_status: 'active', plan: planKey, current_period_end: periodEnd })
        .eq('id', org.id)
      if (orgUpdateError) {
        console.error('paystack webhook: could not activate subscription', orgUpdateError.message)
        return NextResponse.json({ error: 'Activation failed' }, { status: 500 })
      }
    }
  }

  return NextResponse.json({ received: true })
}

export async function POST(req: NextRequest) {
  const secret = process.env.PAYSTACK_SECRET_KEY
  if (!secret) {
    console.error('paystack webhook: PAYSTACK_SECRET_KEY not configured')
    return NextResponse.json({ error: 'Not configured' }, { status: 500 })
  }

  const rawBody = await req.text()

  const signature = req.headers.get('x-paystack-signature')
  const expectedSignature = crypto.createHmac('sha512', secret).update(rawBody).digest('hex')

  if (!signaturesMatch(signature, expectedSignature)) {
    console.error('paystack webhook: invalid signature')
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
  }

  const event = JSON.parse(rawBody)

  if (event.event !== 'charge.success') {
    return NextResponse.json({ received: true })
  }

  const reference = event.data?.reference
  if (!reference) {
    return NextResponse.json({ error: 'No reference in payload' }, { status: 400 })
  }

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

  if (String(reference).startsWith('SUB-')) {
    return handleSubscription(supabase, event.data)
  }

  const { error } = await supabase
    .from('bookings')
    .update({ payment_status: 'paid' })
    .eq('payment_reference', reference)

  if (error) {
    console.error('paystack webhook: failed to update booking', error.message)
    return NextResponse.json({ error: 'Update failed' }, { status: 500 })
  }

  return NextResponse.json({ received: true })
}
