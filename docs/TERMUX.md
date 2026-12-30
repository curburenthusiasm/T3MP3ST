# Termux Quickstart (Android)

Run T3MP3ST directly on Android with Termux when you want a portable War Room.

## 1) Install prerequisites

- Install Termux from F-Droid (recommended for current package repos).
- Open Termux and allow storage access only if you need to scan local files:

```bash
termux-setup-storage
```

## 2) Clone and bootstrap

```bash
git clone https://github.com/elder-plinius/T3MP3ST.git
cd T3MP3ST
npm run termux:setup
```

The bootstrap script installs `nodejs-lts`, `git`, Python toolchain bits, and project dependencies.

## 3) Start server

```bash
npm run server
```

Open on phone browser:

```text
http://127.0.0.1:3333/ui/
```

## 4) Optional: use from another device on same network

```bash
export T3MP3ST_HOST=0.0.0.0
npm run server
```

Then browse to `http://<phone-lan-ip>:3333/ui/` from your desktop.

⚠️ Exposing beyond localhost increases risk. Only do this on trusted networks, and stop the server when done.

## Notes

- Heavy recon tools (nmap/projectdiscovery stack) are not fully available on stock Termux; use desktop Linux for deep scans.
- The PWA install prompt works on modern mobile browsers and keeps a standalone app-like launcher.
- For long runs, disable battery optimization for Termux so Android does not kill the process mid-mission.
