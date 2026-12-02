@echo off
chcp 65001 >nul
title Nekojom - Build EXE
echo ============================================
echo  Nekojom - สร้างไฟล์ EXE สำหรับ Windows
echo ============================================
echo.
where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] ไม่พบ Node.js - กรุณาติดตั้ง Node.js 20+ จาก https://nodejs.org
  pause
  exit /b 1
)
echo [1/2] กำลังติดตั้ง dependencies...
call npm install
if %errorlevel% neq 0 (
  echo [ERROR] npm install ไม่สำเร็จ
  pause
  exit /b 1
)
echo.
echo [2/2] กำลังสร้างไฟล์ EXE...
call npx electron-builder --win portable --x64
if %errorlevel% neq 0 (
  echo [ERROR] สร้าง EXE ไม่สำเร็จ
  pause
  exit /b 1
)
echo.
echo ============================================
echo  เสร็จแล้ว! ไฟล์ EXE อยู่ที่โฟลเดอร์ dist
echo ============================================
pause
