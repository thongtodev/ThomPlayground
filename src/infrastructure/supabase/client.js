import {createSupabaseRestClient,normalizeSupabaseUrl} from './restClient.js';

// Vite environment is read at the composition root, never inside repositories.
const env = import.meta.env || {};
export const CLOUD = Boolean(env.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY);
export const SUPABASE_URL = normalizeSupabaseUrl(env.VITE_SUPABASE_URL);
const ANON = env.VITE_SUPABASE_ANON_KEY || '';
const client = createSupabaseRestClient({url:SUPABASE_URL,anonKey:ANON});
export const request = client.request;
export const downloadStorageFile = client.downloadStorageFile;
export const IS_DEV = Boolean(env.DEV);
