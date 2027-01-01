import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { getCloudConfig } from './cloudSync'

let client: SupabaseClient | null = null
let clientKey = ''

export function getSupabase(): SupabaseClient | null {
  const { url, anonKey } = getCloudConfig()
  if (!url || !anonKey) {
    client = null
    clientKey = ''
    return null
  }
  const key = `${url}::${anonKey.slice(0, 16)}`
  if (!client || clientKey !== key) {
    client = createClient(url, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    })
    clientKey = key
  }
  return client
}

/** عميل معزول لإنشاء حساب موظف دون المساس بجلسة المالك. */
export function createIsolatedSupabase(): SupabaseClient | null {
  const { url, anonKey } = getCloudConfig()
  if (!url || !anonKey) return null
  return createClient(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storageKey: 'fars-owner-create-user',
    },
  })
}

export function resetSupabaseClient(): void {
  client = null
  clientKey = ''
}
