#!/usr/bin/env bash
set -e
echo "============================================"
echo " Nekojom - Build Windows EXE (from Linux/macOS)"
echo "============================================"
echo "[1/2] npm install..."
npm install
echo "[2/2] electron-builder --win portable..."
npx electron-builder --win portable --x64
echo "เสร็จแล้ว! ไฟล์ EXE อยู่ที่โฟลเดอร์ dist"
ls -lh dist/
