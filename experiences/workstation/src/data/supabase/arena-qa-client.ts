import { createClient } from '@supabase/supabase-js';
import { authSessionStorage } from './auth-session-storage';

// Local-only until the owner approves a hosted Arena origin and migration.
export function createArenaQaClient(url: unknown, key: unknown) {
  if (url !== 'http://127.0.0.1:56321' || typeof key !== 'string' || !/^sb_publishable_[\w-]{10,200}$/u.test(key)) return null;
  return createClient(url, key, {
    auth: { storage: authSessionStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
    realtime: { params: { eventsPerSecond: 2 } },
  });
}
