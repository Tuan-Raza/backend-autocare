# AutoCare Backend API

Backend RESTful API untuk aplikasi **AutoCare** menggunakan **Node.js**, **Express.js v5**, **MySQL (`mysql2`)**, **JWT**, **Bcryptjs**, **Nodemailer**, dan integrasi **Midtrans**.

Repository GitHub: `https://github.com/Tuan-Raza/backend-autocare.git`

---

## 📁 Struktur Direktori Backend

```text
backend/
├── config/         # Konfigurasi koneksi database MySQL & auto-migration
├── controllers/    # Logika bisnis setiap modul (auth, booking, payment, admin, dll)
├── middleware/     # Middleware autentikasi JWT & otorisasi role admin/super_admin
├── routes/         # Definisi routing API Express
├── scripts/        # Script utilitas / maintenance
├── tests/          # Pengujian unit (White Box)
├── blackbox/       # Pengujian API end-to-end (Black Box)
├── uploads/        # Penyimpanan file statis (foto profil, kendaraan, dll)
├── utils/          # Helper (mailer, formatter, dll)
├── .env.example    # Template environment variables
├── server.js       # Entry point Express server
└── package.json
```

---

## 🔌 Daftar Modul Endpoint API

Semua endpoint utama terdaftar di `server.js`:
- `GET /` — Health check server (`"AutoCare Backend berjalan"`)
- `/api/auth` (dan alias `/api`) — Register, Login, Verifikasi Email/OTP, Lupa & Reset Password
- `/api/user` — Profil pengguna, update profil, ganti password, upload foto
- `/api/kendaraan` — CRUD data kendaraan milik pelanggan
- `/api/booking` — Cek slot jadwal, buat booking, detail, batalkan, ubah catatan, riwayat servis
- `/api/payment` — Pembayaran servis & callback/status Midtrans
- `/api/email-change` — Proses ubah alamat email dengan verifikasi
- `/api/admin` — Manajemen dashboard, booking, layanan, pelanggan, kendaraan, pembayaran, multi-admin, dan pengaturan bengkel
- `/api/notifications` (dan `/api/notifikasi`) — Notifikasi pengguna & SSE stream realtime
- `/uploads` — Akses file statis gambar yang diunggah

---

## 1. Cara Pasang dari GitHub ke VS Code

1. Buka **VS Code**.
2. Tekan `Ctrl + Shift + P`, ketik **`Git: Clone`**, lalu tekan `Enter`.
3. Masukkan URL repository:
   ```text
   https://github.com/Tuan-Raza/backend-autocare.git
   ```
4. Pilih folder tujuan di komputer (misalnya `C:\laragon\www\AutoCare_Lengkap\backend`), lalu klik **Open**.
   *(Atau via terminal: `git clone https://github.com/Tuan-Raza/backend-autocare.git backend`)*
5. Buka terminal di VS Code (`Ctrl + \``), lalu install dependensi:
   ```bash
   npm install
   ```

> **Mengambil update terbaru dari GitHub:**
> ```bash
> git pull origin main
> ```

---

## 2. Cara Setup & Menjalankan

### Prasyarat
- **Node.js** v18.x atau lebih baru
- **MySQL** aktif pada port `3306` (misalnya melalui **Laragon** atau **XAMPP**)

### Langkah-langkah Setup
1. Salin file `.env.example` menjadi `.env`:
   ```bash
   cp .env.example .env
   ```
2. Sesuaikan konfigurasi pada `.env`:
   ```env
   # Database Configuration (MySQL)
   DB_HOST=localhost
   DB_USER=root
   DB_PASSWORD=
   DB_NAME=autocare_database
   DB_PORT=3306

   # Server Port
   PORT=5000

   # JWT Secret
   JWT_SECRET=your_jwt_secret_key

   # Email Configuration (Nodemailer - Gmail App Password)
   EMAIL_USER=your_email@gmail.com
   EMAIL_PASS=your_app_password

   # Midtrans Payment Gateway
   MIDTRANS_CLIENT_KEY=your_client_key
   MIDTRANS_SERVER_KEY=your_server_key
   MIDTRANS_IS_PRODUCTION=false
   ```
3. Pastikan database MySQL sesuai `DB_NAME` (default: `autocare_database`) sudah dibuat di Laragon / phpMyAdmin / HeidiSQL.
4. Jalankan server:
   - **Mode development (auto-restart dengan nodemon):**
     ```bash
     npm run dev
     ```
   - **Mode standar:**
     ```bash
     npm start
     ```
5. Server akan berjalan di `http://localhost:5000` (atau sesuai `PORT` di `.env`) dan mendengarkan pada `0.0.0.0` agar dapat diakses dari perangkat HP di jaringan Wi-Fi yang sama.

---

## 3. Pengujian (Testing)

```bash
# White Box unit testing (tanpa blackbox)
npm test

# Black Box testing
npm run test:blackbox

# Jalankan semua test
npm run test:all

# Mode watch saat development
npm run test:watch
```

---

## 4. Cara Upload / Push Perubahan ke GitHub

Pastikan terminal berada di dalam folder `backend`:

```bash
# 1. Cek file yang berubah
git status

# 2. Masukkan semua perubahan ke staging
git add .

# 3. Simpan commit dengan pesan yang jelas
git commit -m "deskripsi perubahan"

# 4. (Opsional) Tarik update terbaru jika ada perubahan di GitHub
git pull origin main

# 5. Upload ke GitHub
git push origin main
```

> **Catatan:** File `.env` dan folder `node_modules/` serta `uploads/` lokal jangan ikut di-push ke GitHub (pastikan tercantum di `.gitignore`).
