# Iron Hub Gym App — V6 Supabase Ready

Versi ini sudah diubah dari arsitektur **Express + SQLite + upload lokal** menjadi arsitektur yang siap dipush ke GitHub dan dideploy dengan:

- **Vercel** → React + Vite frontend
- **Supabase Auth** → akun/login
- **Supabase PostgreSQL** → database
- **Supabase Storage** → avatar dan bukti pembayaran
- **Supabase Edge Functions** → backend REST API Iron Hub

UI dan alur aplikasi V5 dipertahankan, termasuk member aktif/expired, QR check-in, checkout manual/otomatis 12 jam, occupancy tracker, notifikasi, renewal, member management, dan custom membership plan.

## Struktur project

```text
iron-hub/
├── client/                         # React + Vite → Vercel
│   ├── public/
│   └── src/
├── supabase/
│   ├── config.toml
│   ├── functions/
│   │   └── ironhub-api/index.ts   # Backend API → Edge Function
│   └── migrations/
│       └── 202608070001_initial_schema.sql
├── scripts/
│   └── seed-demo-users.mjs        # Membuat akun demo Supabase Auth
├── .env.example
├── vercel.json
├── DEPLOYMENT.md
└── package.json
```

## Akun demo

Akun dibuat setelah migration selesai dengan `npm run seed:demo`.

| Role | Email | Password |
|---|---|---|
| Admin | `admin@ironhub.test` | `Admin123!` |
| Member aktif | `member@ironhub.test` | `Member123!` |
| Member expired ±75 hari | `expired@ironhub.test` | `Member123!` |

Member expired tidak dapat check-in dan akan mendapatkan peringatan untuk memperpanjang membership.

## Yang berubah dari V5

- `server/` Express dihapus.
- `better-sqlite3`, `jsonwebtoken`, `bcryptjs`, dan `multer` tidak lagi digunakan.
- Database sekarang menggunakan UUID Supabase Auth untuk ID user.
- Foto profil masuk bucket `avatars`.
- Bukti pembayaran masuk private bucket `payment-proofs` dan hanya dibuka melalui signed URL.
- Backend utama berada di `supabase/functions/ironhub-api`.
- `client/src/api.js` sekarang memanggil URL Supabase Edge Function.
- Vercel hanya menjalankan frontend; tidak ada database/file lokal di Vercel.

## Development frontend

Setelah backend Supabase sudah dideploy:

```bash
npm install
cp client/.env.example client/.env
```

Isi `client/.env`:

```env
VITE_API_URL=https://PROJECT_REF.supabase.co/functions/v1/ironhub-api
```

Lalu:

```bash
npm run dev
```

Buka `http://localhost:5173`.

## Deploy

Ikuti panduan langkah demi langkah di [DEPLOYMENT.md](./DEPLOYMENT.md).

## Security notes

- Jangan pernah commit `SUPABASE_SERVICE_ROLE_KEY`, database password, atau secret key Supabase.
- Edge Function menggunakan service-role hanya di server-side Supabase.
- `payment-proofs` dibuat private.
- Row Level Security diaktifkan pada tabel aplikasi.
- `ironhub-api` dideploy dengan gateway JWT verification nonaktif karena endpoint login harus publik; semua endpoint selain login melakukan verifikasi Supabase access token sendiri di dalam function.
- Untuk produksi publik, sebaiknya tambahkan rate limiting, audit log, reset password, email verification, backup policy, dan rotating QR token.
