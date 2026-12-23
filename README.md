# Miggy

Chat room, PM, gift, dan game koin virtual. Akun sama di Android dan web.

- **Web:** https://miggy-suromadu.vercel.app/
- **Android:** [Download APK di Releases](https://github.com/suromadu/miggy/releases)

## Versi web (React + Vite)

Kode web ada di repo ini (root): `src/App.jsx`, dibangun Vite, deploy
otomatis ke Vercel setiap push ke `main`.

Fitur web: login/daftar (ID tersimpan), room chat realtime, PM dengan
badge belum dibaca + percakapan terakhir, kirim gift 50 ikon, Toko Koin
(paket Hemat, minta beli via admin, tukar voucher MIGGY), poker &
blackjack, profil + ganti sandi, foto profil dari kamera/file, kirim
gambar dari kamera/file di room & PM (20 koin), notifikasi browser
untuk PM/gift/permintaan beli saat tab tidak terlihat, PWA
(manifest + service worker).

Catatan notifikasi: notifikasi bekerja selama tab terbuka (termasuk
tersembunyi). Push saat tab tertutup total butuh web-push/VAPID di
server backend — belum diimplementasikan.

Server API/websocket: `https://migme.go.altare.global` (Altare).
