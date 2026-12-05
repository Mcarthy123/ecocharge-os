'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'

function back(params: Record<string, string>): never {
  redirect(`/owner/employees?${new URLSearchParams(params).toString()}`)
}

// Adds an existing EcoCharge OS account to the owner's team, by email.
// The database function checks that the caller really owns the organization.
export async function inviteEmployee(formData: FormData) {
  const organizationId = formData.get('organizationId')?.toString()
  const email = formData.get('email')?.toString().trim()
  const role = formData.get('role')?.toString()

  if (!organizationId || !email || !role) {
    return back({ error: 'Please enter an email address and choose a role.' })
  }

  const supabase = createClient()

  const { error } = await supabase.rpc('invite_org_member', {
    target_org_id: organizationId,
    target_email: email,
    member_role: role,
  })

  if (error) {
    console.error('inviteEmployee failed:', error.message)
    const m = (error.message || '').toLowerCase()
    if (m.includes('no user') || m.includes('not found') || m.includes('does not exist')) {
      return back({ error: 'No account found with that email. Ask them to sign up first, then add them again.' })
    }
    if (m.includes('already') || m.includes('duplicate')) {
      return back({ error: 'This person is already on your team.' })
    }
    if (m.includes('owner') || m.includes('permission') || m.includes('not allowed') || m.includes('denied')) {
      return back({ error: 'Only the business owner can add staff.' })
    }
    return back({ error: `Could not add this person. (${error.message})` })
  }

  revalidatePath('/owner/employees')
  return back({ added: email })
}

// Removes a team member. Only the owner of the same organization can do this,
// and the owner row itself can never be removed.
export async function removeEmployee(formData: FormData) {
  const memberId = formData.get('memberId')?.toString()
  if (!memberId) return back({ error: 'Could not remove this person.' })

  const supabase = createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return redirect('/login')

  const { data: ownerMembership } = await supabase
    .from('organization_members')
    .select('organization_id')
    .eq('user_id', user.id)
    .eq('role', 'owner')
    .limit(1)
    .maybeSingle()
  if (!ownerMembership) return back({ error: 'Only the business owner can remove staff.' })

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!serviceKey || !supabaseUrl) return back({ error: 'Removing staff is not set up yet.' })

  const admin = createAdminClient(supabaseUrl, serviceKey, { auth: { persistSession: false } })

  const { data: target } = await admin
    .from('organization_members')
    .select('id, organization_id, role, user_id')
    .eq('id', memberId)
    .maybeSingle()

  if (!target || target.organization_id !== ownerMembership.organization_id) {
    return back({ error: 'That person is not on your team.' })
  }
  if (target.role === 'owner' || target.user_id === user.id) {
    return back({ error: 'The owner cannot be removed.' })
  }

  const { error } = await admin.from('organization_members').delete().eq('id', memberId)
  if (error) {
    console.error('removeEmployee failed:', error.message)
    return back({ error: 'Could not remove this person. Please try again.' })
  }

  revalidatePath('/owner/employees')
  return back({ removed: '1' })
}
