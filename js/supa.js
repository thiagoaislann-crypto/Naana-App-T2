// js/supa.js
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.46.1/+esm";

const SUPABASE_URL = "https://kxjwrhpqlvwffnkntxdj.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imt4andyaHBxbHZ3ZmZua250eGRqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTU2MjYxNzUsImV4cCI6MjA3MTIwMjE3NX0.f3STH6tgwLERoQ0C9cumpWgZZFuxhf0-j10fInC7hLc";

// exporta um único cliente compartilhado
export const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

// helpers comuns
export const norm = (s) => (s||'')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/\s+/g,' ')
  .trim();

export function friendlyErrorUI(msg){
  const main = document.querySelector('main');
  if (!main) return;
  main.innerHTML = `
    <section class="max-w-2xl mx-auto p-6 card mt-10">
      <h2 class="text-xl font-semibold mb-2">Serviço indisponível</h2>
      <p class="text-sm text-[var(--muted)]">${msg}</p>
    </section>`;
}
