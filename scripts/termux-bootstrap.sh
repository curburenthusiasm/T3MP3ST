#!/usr/bin/env bash
set -euo pipefail

if ! command -v pkg >/dev/null 2>&1; then
  echo "This script is for Termux only (pkg command missing)." >&2
  exit 1
fi

echo "[t3mp3st] Updating package index..."
pkg update -y
pkg upgrade -y

echo "[t3mp3st] Installing core dependencies..."
pkg install -y git nodejs-lts python clang make openssl-tool jq

if ! command -v npm >/dev/null 2>&1; then
  echo "npm is missing after install; check your Termux repo mirrors." >&2
  exit 1
fi

if [ ! -f package.json ]; then
  echo "Run this script from the T3MP3ST repo root." >&2
  exit 1
fi

echo "[t3mp3st] Installing npm dependencies..."
npm install

echo "[t3mp3st] Bootstrap complete."
echo "Start server: npm run server"
echo "Mobile browser URL: http://127.0.0.1:3333/ui/"
