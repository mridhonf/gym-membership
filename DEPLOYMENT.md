# Deploy Iron Hub ke GitHub + Supabase + Vercel

Urutan yang disarankan:

1. Push source code ke GitHub.
2. Buat project Supabase.
3. Deploy migration database.
4. Deploy Edge Function.
5. Buat akun demo.
6. Deploy frontend ke Vercel.
7. Isi URL Vercel ke secret Edge Function.
8. Test semua fitur.

---

## 1. Install dependency dan cek project

Di folder project:

```bash
npm install
npm run check
npm run build
```

Build frontend akan membutuhkan `VITE_API_URL` hanya saat aplikasi dipakai, bukan untuk proses compile.

---

## 2. Push ke GitHub

Buat repository kosong di GitHub, misalnya `iron-hub-gym-app`.

Lalu dari folder project:

```bash
git init
git add .
git commit -m "feat: migrate Iron Hub to Supabase and Vercel"
git branch -M main
git remote add origin https://github.com/USERNAME/iron-hub-gym-app.git
git push -u origin main
```

Pastikan file `.env` tidak ikut ter-push.

---

## 3. Buat project Supabase

Buat project baru di Supabase Dashboard.

Catat:

- **Project Ref** — bagian awal URL project.
- **Project URL** — `https://PROJECT_REF.supabase.co`
- **service_role / Secret key** — hanya untuk script lokal/server-side, jangan taruh di frontend.

---

## 4. Install dan login Supabase CLI

Cara praktis tanpa install global:

```bash
npx supabase login
```

Kemudian link project:

```bash
npx supabase link --project-ref PROJECT_REF
```

Jika diminta database password, gunakan password database yang dibuat ketika membuat project Supabase.

---

## 5. Deploy database migration

Preview dulu:

```bash
npx supabase db push --dry-run
```

Jika sudah benar:

```bash
npx supabase db push
```

Migration akan membuat:

- `profiles`
- `plans`
- `memberships`
- `checkins`
- `renewal_requests`
- `gym_settings`
- `notifications`
- `notification_reads`
- bucket Storage `avatars`
- bucket Storage `payment-proofs`
- RLS policies
- default membership plans

---

## 6. Set secret untuk Edge Function

`SUPABASE_URL`, anon/publishable key, dan service-role/secret key tersedia otomatis di hosted Edge Functions.

Tambahkan secret aplikasi:

```bash
npx supabase secrets set GYM_CHECKIN_TOKEN=GANTI_DENGAN_TOKEN_RANDOM_PANJANG
npx supabase secrets set GYM_UTC_OFFSET=7
```

`PUBLIC_APP_URL` boleh belum diisi sampai URL Vercel tersedia.

Contoh token QR:

```text
IRON-HUB-8f8f7c6b-CHANGE-THIS-PRODUCTION
```

---

## 7. Deploy Edge Function backend

Jalankan:

```bash
npx supabase functions deploy ironhub-api --no-verify-jwt
```

URL backend akan menjadi:

```text
https://PROJECT_REF.supabase.co/functions/v1/ironhub-api
```

Tes health endpoint:

```text
https://PROJECT_REF.supabase.co/functions/v1/ironhub-api/api/health
```

Respons yang benar:

```json
{
  "status": "ok",
  "backend": "supabase-edge-functions"
}
```

---

## 8. Buat akun demo

Di komputer lokal, copy:

```bash
cp .env.example .env
```

Isi:

```env
SUPABASE_URL=https://PROJECT_REF.supabase.co
SUPABASE_SERVICE_ROLE_KEY=SERVICE_ROLE_KEY_KAMU
```

Kemudian:

```bash
npm run seed:demo
```

Setelah berhasil tersedia:

```text
admin@ironhub.test / Admin123!
member@ironhub.test / Member123!
expired@ironhub.test / Member123!
```

Setelah seed selesai, file `.env` tetap jangan di-upload ke GitHub.

---

## 9. Deploy frontend ke Vercel

Buka Vercel → **Add New → Project** → pilih repository GitHub Iron Hub.

Project sudah memiliki `vercel.json`, sehingga konfigurasi utamanya:

```text
Build Command    : npm run build
Output Directory : client/dist
```

Tambahkan Environment Variable di Vercel:

```text
VITE_API_URL=https://PROJECT_REF.supabase.co/functions/v1/ironhub-api
```

Tambahkan minimal untuk **Production** dan **Preview**.

Lalu klik **Deploy**.

Contoh URL hasil deploy:

```text
https://iron-hub-gym-app.vercel.app
```

---

## 10. Hubungkan URL Vercel ke backend

Setelah mendapat URL Vercel:

```bash
npx supabase secrets set PUBLIC_APP_URL=https://iron-hub-gym-app.vercel.app
```

Tidak perlu deploy ulang Edge Function setelah mengubah secret.

`PUBLIC_APP_URL` digunakan ketika admin membuat QR check-in agar QR mengarah ke website Vercel yang benar.

---

## 11. Supabase Auth URL Configuration

Di Supabase Dashboard buka:

**Authentication → URL Configuration**

Isi Site URL:

```text
https://iron-hub-gym-app.vercel.app
```

Jika menggunakan custom domain, ganti dengan custom domain tersebut.

---

## 12. Test production

### Member aktif

Login:

```text
member@ironhub.test
Member123!
```

Cek:

- dashboard
- membership
- occupancy
- notifikasi
- QR scanner
- check-in
- status sedang di gym
- checkout manual
- profile edit
- upload avatar
- renewal + upload bukti

### Member expired

Login:

```text
expired@ironhub.test
Member123!
```

Pastikan:

- membership menunjukkan expired
- lama nonaktif sekitar 75 hari
- scanner/check-in ditolak
- peringatan perpanjangan tampil

### Admin

Login:

```text
admin@ironhub.test
Admin123!
```

Cek:

- dashboard
- occupancy
- tambah member
- hapus member
- filter nonaktif >60 hari
- tambah/edit/nonaktifkan plan
- approval renewal
- notifikasi
- pengaturan kapasitas
- QR check-in

---

## 13. Bila Vercel menampilkan halaman tetapi API error

Periksa tiga hal ini terlebih dahulu:

1. `VITE_API_URL` di Vercel benar.
2. Edge Function `ironhub-api` sudah terdeploy.
3. Migration database sudah berhasil dijalankan.

Setelah mengubah Environment Variable Vercel, lakukan **Redeploy**.

---

## 14. Bila login selalu gagal

Pastikan `npm run seed:demo` sudah dijalankan atau user sudah dibuat di Supabase Auth.

Lihat:

**Supabase → Authentication → Users**

Akun demo harus terlihat di sana.

---

## 15. Bila upload bukti/avatar gagal

Buka Supabase:

**Storage → Buckets**

Harus tersedia:

```text
avatars         public
payment-proofs  private
```

Jika belum ada, migration kemungkinan belum berhasil seluruhnya.

---

## Catatan penting

Frontend Vercel tidak membutuhkan `SUPABASE_SERVICE_ROLE_KEY`. Key tersebut tidak boleh dimasukkan ke Vercel karena frontend Iron Hub hanya membutuhkan URL Edge Function.
