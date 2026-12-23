# Miggy

Chat room, PM, gift, dan game koin virtual. Akun sama di aplikasi Android
dan versi web.

- **Download Android:** [GitHub Releases](https://github.com/suromadu/miggy/releases)
- **Versi web:** https://miggy-suromadu.vercel.app/

Repo ini berisi kode versi web (static, tanpa build step: `index.html`,
`assets/`, `vercel.json`) di root, supaya Vercel project `miggy` bisa
deploy otomatis dari GitHub. APK Android diterbitkan sebagai GitHub
Release di repo yang sama.

Web bicara ke API + websocket https://migme.go.altare.global — akun, koin,
dan data sama dengan aplikasi Android. Server Altare wajib versi
0.1.17-pm (CORS, ganti sandi, voucher MIGGY, PM antarperangkat +
daftar percakapan) agar semua fitur web berfungsi.
