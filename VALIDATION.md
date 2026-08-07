# Validation

Pemeriksaan yang dilakukan pada V6:

- `npm run check` → lolos.
- `client/src/api.js` → lolos `node --check`.
- `scripts/seed-demo-users.mjs` → lolos `node --check`.
- `client/src/App.jsx` + `main.jsx` → lolos parse TypeScript/JSX (`tsc --allowJs`, dependency declarations di-shim saat validasi).
- `supabase/functions/ironhub-api/index.ts` → lolos TypeScript syntax/type parse dengan Deno/Supabase declaration shim.
- `package.json`, `client/package.json`, `vercel.json` → JSON valid.

Full `npm install`/Vite production build tidak bisa dijalankan di sandbox pembuatan file karena registry npm internal tidak menyediakan package Vite/React yang dibutuhkan dan akses langsung ke registry publik timeout. Source package tetap menggunakan dependency npm standar yang akan diunduh normal oleh GitHub/Vercel.

Validasi runtime Supabase (migration + Auth + Storage + Edge Function) tetap harus dilakukan setelah project di-link ke instance Supabase milik pengguna karena sandbox ini tidak memiliki kredensial/project Supabase pengguna.
