# PrivBrew — Privacy-Focused Drink Catalog & Ordering Web App (Full-Stack)

Aplikasi web katalog dan pemesanan minuman berbasis Privacy-Focused Policy (UU PDP No. 27 Tahun 2022) dengan arsitektur Full-Stack Node.js + Express + Vanilla JS + Tailwind CSS.

## Fitur Utama & Revisi

1. 4 Role RBAC Terisolasi (`001` – `004`):
   - `001` Guest_User: Belanja anonim (`Pelanggan 01`), tidak wajib login, kolom Email / No. HP untuk Kirim Invoice bersifat Non-Essential / Opsional.
   - `002` LoggedIn_User (Member): Wajib 2-Step Email Verification (OTP) sebelum akun resmi dibuat, mendapat Discount Points (DP), rekomendasi personal, dan kolom Email / No. HP untuk Kirim Invoice bersifat Essential / Wajib.
   - `003` Admin (Staff): Workspace terpisah untuk manajemen Kategori Katalog (Add/Edit/Delete), Item Katalog Fleksibel (Add/Edit/Delete item apa saja + upload gambar), verifikasi pembayaran, Scan/Verifikasi QR & Barcode Pickup, Antrean Refund, dan Live Chat CS.
   - `004` SuperAdmin: Kontrol sistem, manajemen role & user, Maintenance Mode, konfigurasi DP & timer, Audit Log, serta Privacy Purge.
2. 2-Step Email Verification (2FA):
   - Mendukung pengiriman email nyata via SMTP (`nodemailer`) ketika variabel `.env` (`SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`) diisi.
   - Menyediakan Demo Mailbox Inspector otomatis ketika SMTP belum dikonfigurasi sehingga alur 2FA dapat langsung diuji.
3. QR & Barcode Alternative Order ID:
   - Setiap pesanan menghasilkan `INV-...` sekaligus kode alternatif pickup `PB-...` dalam bentuk QR Code (generated via `qrcode`) dan Code-39 Barcode SVG untuk verifikasi tatap muka di gerai.
4. Refund Feature:
   - Pengajuan refund oleh pelanggan (transfer bank/e-wallet atau konversi ke DP untuk Member) dan persetujuan/penolakan oleh Admin/Staff.
5. Live Chat In-Web (Guest & Member ↔ Admin/Staff):
   - Menu overlay terstruktur: Customer Service (Refund Chat, Complain, General Chat, Tanya Status Progress dengan lampiran Order ID terverifikasi), Account Service, dan Feedback / Saran / Pesan.

## Menjalankan Secara Lokal

```bash
npm install
npm start
```

Buka di browser: `http://localhost:3000`

### Akun Demo Terverifikasi
- Member (002): `syarifudin@privbrew.id` / `member123`
- Staff Admin (003): `staff@privbrew.id` / `staff123`
- Super Admin (004): `root@privbrew.id` / `admin123`

## Pengujian Otomatis

```bash
npm test
```

## Siap Hosting (Deployment)

- Render.com: Gunakan `render.yaml` yang sudah tersedia (Web Service Node.js, health check `/health`).
- Railway / Heroku / Fly.io: Gunakan `Procfile` (`web: node server.js`) atau `Dockerfile`.
- Docker:
  ```bash
  docker build -t privbrew-web .
  docker run -p 3000:3000 -e SESSION_SECRET=rahasia-produksi privbrew-web
  ```
- Database SQL: Skema relasional MySQL/MariaDB tersedia di `database/schema.sql`.
