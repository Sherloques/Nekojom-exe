# 🐱 Nekojom v1.3.0 — Multiple Roblox Manager + Auto Rejoin

โปรแกรมจัดการหลายบัญชี Roblox ตามภาพตัวอย่าง: **เปิดหลายจอ · Rejoin · เช็ค Captcha · รองรับ Cookie · เพิ่มด้วยชื่อผู้ใช้/รหัสผ่าน · Lock FPS · Lock CPU/RAM · Auto Update**

## ดาวน์โหลด / ใช้งาน (Windows)

1. ดาวน์โหลดไฟล์ **`Nekojom-1.0.0-win-x64.exe`** (ไฟล์ portable เปิดใช้ได้เลย ไม่ต้องติดตั้ง)
2. ดับเบิลคลิกเพื่อเปิดโปรแกรม
3. ติดตั้ง **Roblox Player** มาก่อน (โปรแกรมจะค้นหา `RobloxPlayerBeta.exe` ให้อัตโนมัติ)
4. กด **+ Add account** แล้วเพิ่มบัญชีด้วยวิธีใดวิธีหนึ่ง:
   - **Cookie** — วางค่า `.ROBLOSECURITY`
   - **ชื่อผู้ใช้ + รหัสผ่าน** — กรอกชื่อผู้ใช้/รหัสผ่าน แล้วโปรแกรมจะเปิดหน้าต่าง Login ให้รับ Cookie อัตโนมัติ
   - **Login ผ่านเบราว์เซอร์** — เข้าสู่ระบบในตัวโปรแกรม (รองรับ Captcha/2FA) แล้วรับ Cookie อัตโนมัติ
5. กด **Start** ที่การ์ดบัญชีเพื่อเปิดเกม · กด **↻** เพื่อ Rejoin (ใส่ PlaceId/JobId ก่อนที่ปุ่ม ✎)

## อัปเดต v1.3.0 — Multiple Roblox Manager + Auto Rejoin ในโปรแกรมเดียว

### 🔁 Auto Rejoin (ปรับได้ละเอียด)
| ตัวเลือก | ความหมาย |
|---|---|
| หน่วงก่อน Rejoin | เวลารอก่อนกลับเข้า (วินาที) |
| สุ่มเพิ่ม (jitter) 0–N | สุ่มบวกเวลา กันทุกบัญชีกลับเข้าพร้อมกันจนเซิร์ฟเวอร์ดีด |
| หน่วงเพิ่มแบบทวีคูณ (backoff) | หลุดซ้ำ ๆ จะรอนานขึ้นเรื่อย ๆ (×1.8 ต่อครั้ง) |
| หน่วงสูงสุด | เพดานเวลา (กันรอเป็นชั่วโมง) |
| จำนวนครั้งสูงสุด | 0 = ไม่จำกัด · ครบแล้วหยุดพร้อมแจ้ง Discord |
| ต้องเล่นอย่างน้อย N วิ | หลุดเร็วกว่านี้ไม่นับเป็นการหลุดจริง (กัน rejoin วน) |
| เปิดกลับพร้อมกันสูงสุด | จำกัดจำนวนจอที่เปิดกลับพร้อมกัน (กันกระตุก/ถูกจำกัด) |
| รีเซ็ตจำนวนครั้งเมื่อเล่นต่อเนื่อง | เล่นครบ N นาที = ล้างตัวนับ attempts |
| กลับเซิร์ฟเวอร์เดิม | ใช้ JobId เดิม กลับเข้าเซิร์ฟเวอร์เดิม |
| ดูตัวอย่างดีเลย์ | กล่องพรีวิวคำนวณดีเลย์ให้เห็นก่อนบันทึก |

### 🖥 Multiple Roblox Screen (หน้า Screens ใหม่)
- เห็นทุกหน้าต่างที่รันอยู่: บัญชี, PID, ขนาด/ตำแหน่ง, CPU, RAM, Captcha, จำนวนครั้งที่ Rejoin
- **จัดหน้าต่างทั้งหมด** แบบตาราง 1–4 คอลัมน์ / โฟกัส / ย่อหน้าต่าง / เปิดไอดีเดิมซ้ำ / รีเซ็ตตัวนับ Rejoin
- **Remember window size** — จำขนาด+ตำแหน่งหน้าต่างของแต่ละบัญชี (เก็บทุก ~15 วิ) แล้วคืนให้อัตโนมัติเมื่อเปิดใหม่ (เช่น ตั้งจอเล็ก ๆ ไว้ฟาร์ม เปิดใหม่ก็ได้ขนาดเดิม)

### 🔔 แจ้งเตือน Discord (Webhook)
แจ้งเมื่อ: เปิดเกม / เกมหลุด / Rejoin สำเร็จ / พบ Captcha / Cookie หมดอายุ — ใส่ Role ID เพื่อ @mention ได้ มีปุ่ม **ทดสอบ** ในหน้า Settings และมีคิวกัน rate limit (429)

### 🧹 Clear Roblox Cookies ทุกครั้งที่ Run
ล้าง `LocalStorage\RobloxCookies.dat`, `appStorage.json`, `Network\Cookies` ก่อนเปิดเกมทุกครั้ง (ไม่ทิ้ง cookie เก่าไว้) — สำรองไฟล์เดิมไว้ที่ `LocalStorage\_nekojom_backup\<เวลา>` ก่อนล้าง และล้าง log ของ Roblox ได้ด้วย
> ปลอดภัยเพราะ Nekojom ให้ทุกจอได้ authentication ticket ของบัญชีตัวเอง ไม่ต้องพึ่ง cookie ก้อนเดียวของ Roblox

## อัปเดต v1.2.0 — แก้ "กด Start แล้วไม่มีจอขึ้นเลย"

สาเหตุที่เป็นไปได้และสิ่งที่แก้ให้:
| สาเหตุ | สิ่งที่ทำใน v1.2.0 |
|---|---|
| Windows ไม่รับ protocol `roblox-player:` (พบบ่อยเมื่อใช้บัญชี Windows ที่ไม่เคยเปิดเกมผ่านเว็บ) | เปลี่ยนวิธีสั่งเปิดเป็น **ShellExecute ผ่าน .NET** (ไม่จำกัดความยาว URI) + fallback ไป `ShellExecute` → `rundll32` และ **fallback เปิดไฟล์ `RobloxPlayerBeta.exe` ตรง ๆ พร้อม `-t <ticket>`** |
| ไม่มี PlaceId → เกมเปิดมาแต่ไม่มีเกมให้เข้า (หน้าต่างไม่ขึ้น) | เพิ่ม **PlaceId เริ่มต้น** ใน Settings และถ้ายังว่าง จะดึง "เกมล่าสุดของบัญชีนั้น" มาให้อัตโนมัติ |
| ไม่รู้ว่าติดตรงไหน | เพิ่มปุ่ม **🩺 ตรวจระบบ** ใน Settings (เจอไฟล์เกมไหม / Registry มี protocol ไหม / singleton ทำงานไหม / มี Roblox รันอยู่กี่จอ) |
| กดแล้วเงียบ ไม่มี error | หลังสั่งเปิด โปรแกรมจะเฝ้าดู 6 วินาทีว่ามี process ใหม่ขึ้นไหม ถ้าไม่มีจริง ๆ จะ **ขึ้น error บอกสาเหตุ + วิธีแก้** (เดิมขึ้น toast ว่าเปิดแล้ว) |
| Multi-instance จับไม่ทัน | จับ singleton ด้วย PowerShell (named mutex/event) ให้เสร็จ **ก่อน** สั่งเปิดเกม |

**ถ้ายังไม่มีจอ:** Settings → วิธีเปิด → เลือก **"เปิดไฟล์ .exe ตรง ๆ"** แล้วกด Start อีกครั้ง (เป็นวิธีที่ชัวร์ที่สุด) จากนั้นดูบรรทัดล่าสุดในหน้า **Logs** ว่าขึ้นอะไร

## อัปเดต v1.1.0 — แก้ปัญหา "เปิดเกมแล้วขึ้นยังไม่ได้ล็อกอิน"

Roblox Player **ไม่รับ cookie โดยตรง** — ตัวเกมต้องการ *authentication ticket* อายุสั้น
ถ้าส่งแค่ `roblox://` เกมจะเปิดขึ้นมาแบบหลุดล็อกอิน Nekojom v1.1.0 จึงทำขั้นตอนเดียวกับเว็บ Roblox ทุกครั้งที่กด Start:

1. `POST https://auth.roblox.com/v2/logout` (ไม่มี token) → ได้ `x-csrf-token`
2. `POST https://auth.roblox.com/v1/authentication-ticket` + cookie + `X-CSRF-TOKEN` → ได้ `rbx-authentication-ticket`
3. สร้าง launch URI: `roblox-player:1+launchmode:play+gameinfo:<ticket>+launchtime:<ts>+placelauncherurl:<PlaceLauncher URL>+browsertrackerid:<id>+...`
4. ส่ง URI ให้ Windows protocol handler → เกมเปิดและ **ล็อกอินเข้าบัญชีนั้นทันที**

เพิ่มใหม่:
- **Multi-Instance จริง** — จับ singleton `ROBLOX_singletonEvent` ของ Roblox ไว้ก่อนเปิดจอใหม่ (ถ้าไม่จับ Roblox จะปิดจอเก่าทิ้ง)
- **เปิดไอดีเดิมซ้ำ** — ปุ่ม ⧉ บนการ์ด หรือ "⧉ เปิดไอดีเดิมซ้ำ" ใน toolbar: ปิดจอเก่าแล้วล็อกอินใหม่ (ตั้งค่าได้ว่าจะปิดจอเก่าหรือข้าม)
- **ตรวจการล็อกอิน** — ปุ่ม 🔑 ตรวจทุกบัญชีว่าแลก ticket ได้จริง ถ้าขึ้น EXPIRED = cookie หมดอายุ ต้องวางใหม่
- แจ้ง error ชัดเจนแทนการเปิดเกมเปล่า ๆ (cookie หมดอายุ / ไม่มี cookie / ถูกจำกัด 429)
- ปุ่ม Stop / Auto-Rejoin ทำงานกับหลาย PID ต่อบัญชีได้ถูกต้อง

### ถ้ายังขึ้น "ยังไม่ได้ล็อกอิน"
| อาการ | สาเหตุ / วิธีแก้ |
|---|---|
| ขึ้น EXPIRED ที่การ์ดบัญชี | Cookie หมดอายุ — กด ✎ วาง `.ROBLOSECURITY` ใหม่ (หรือใช้ Login ผ่านเบราว์เซอร์) |
| กด 🔑 แล้วขึ้น Cookie ไม่ถูกต้อง | Cookie ถูก logout จากที่อื่น หรือคัดลอกมาไม่ครบ (ต้องขึ้นต้น `_\|WARNING:-DO-NOT-SHARE-THIS...`) |
| เปิดเกมแล้วยังไม่ล็อกอิน แต่ 🔑 ผ่าน | ปิด Roblox ให้หมดก่อน (Kill Roblox) แล้วกด Start ใหม่ — จอที่เปิดค้างไว้จะจำสถานะเก่า |
| เปิดได้จอเดียว | เปิด Multi-Instance ใน Settings และปิด Roblox ทั้งหมดก่อนกดเปิดชุดใหม่ |
| 429 Too Many Requests | เปิด太快/หลายบัญชีติดกัน — เพิ่ม "ระยะห่างระหว่างเปิดแต่ละจอ" เป็น 5–8 วินาที |

## ฟีเจอร์

| ฟีเจอร์ | รายละเอียด |
|---|---|
| เปิดหลายจอ (Multi-Instance) | เปิดหลายบัญชีพร้อมกัน แบบ Deep Link (`roblox://`) หรือเปิดไฟล์ `.exe` ตรง ๆ ตั้งระยะห่างระหว่างจอได้ใน Settings |
| Rejoin | เปิดเซิร์ฟเวอร์เดิมด้วย PlaceId + JobId · เปิด **Auto Rejoin** ให้เปิดใหม่เมื่อเกมปิด |
| เช็ค Captcha | ตรวจหน้าต่าง Roblox แบบเรียลไทม์ (ดูจากชื่อหน้าต่าง) + ปุ่มเช็คเอง · หยุด Auto Rejoin ชั่วคราวเมื่อพบ Captcha ได้ |
| รองรับ Cookie | ตรวจสอบ Cookie กับ Roblox API, แสดงสถานะ Valid/Expired, ดึงรูปโปรไฟล์อัตโนมัติ, เก็บ Cookie แบบเข้ารหัส (DPAPI บน Windows) |
| เพิ่มด้วยชื่อผู้ใช้/รหัสผ่าน | ค้นหา ID จากชื่อผู้ใช้ + เก็บรหัสผ่านแบบเข้ารหัส แล้ว Login ผ่านเบราว์เซอร์เพื่อรับ Cookie (Roblox บังคับ Captcha/2FA ตอน login ตรง) |
| Lock FPS | เขียน `AppSettings.xml` ของ Roblox (`MaxFPS`) ตั้งค่า 10–360 FPS |
| Lock CPU/RAM | จำกัดคอร์ CPU (Affinity), ตั้ง Priority, จำกัด RAM ต่อ process ด้วย Job Object |
| Anti-AFK | ส่ง input ให้ Roblox เป็นระยะ ๆ กันหลุด AFK |
| Auto Update | ตรวจสอบเวอร์ชันใหม่จาก GitHub Releases อัตโนมัติ ดาวน์โหลดและติดตั้งให้ |
| อื่น ๆ | Groups (เปิดเป็นกลุ่ม), Charts (กราฟเรียลไทม์), Mixer (สุ่มลำดับ+FPS), Generator (สร้างโปรไฟล์/ลิงก์ Rejoin/ไฟล์ .bat), Logs |

## สร้างไฟล์ .exe เอง (สำหรับนักพัฒนา)

ต้องมี Node.js 20+

```bat
:: บน Windows
npm install
npm run build:win
:: ได้ไฟล์ dist\Nekojom-1.0.0-win-x64.exe
```

```bash
# บน Linux/macOS (ข้ามแพลตฟอร์มไป Windows ได้)
npm install
npm run build:win
```

## โครงสร้างโปรเจกต์

```
nekojom/
├── main.js            # Electron main process (หน้าต่าง, IPC)
├── preload.js         # สะพาน API ระหว่าง main กับ renderer
├── src/
│   ├── accounts.js    # บัญชี, Cookie, Roblox API, เข้ารหัส
│   ├── roblox.js      # เปิด/ปิด Roblox, FPS/CPU/RAM, Captcha, Anti-AFK, Rejoin
│   ├── settings.js    # ตั้งค่า
│   ├── updater.js     # Auto Update
│   └── logger.js      # บันทึก Logs
├── renderer/          # หน้าจอ (HTML/CSS/JS)
└── assets/            # ไอคอน
```

## ข้อควรทราบ

- ใช้บัญชีของตนเองเท่านั้น · Nekojom ไม่ได้เป็นพันธมิตรกับ Roblox Corporation
- การเปิดหลายจอขึ้นอยู่กับเวอร์ชันของ Roblox Player — ถ้าเปิดด้วย Deep Link ไม่ได้หลายจอ ให้เปลี่ยนวิธีเปิดเป็น **เปิดไฟล์ .exe ตรง ๆ** ใน Settings
- FPS Lock มีผลเมื่อเปิด Roblox ครั้งถัดไป (เขียนไฟล์ตั้งค่าของ Roblox)
- RAM Lock ตั้งค่าน้อยเกินไปอาจทำให้เกมแครช — แนะนำเริ่มที่ 2048 MB ขึ้นไป
- Cookie เป็นข้อมูลอ่อนไหว อย่าแชร์ให้ผู้อื่น

สร้างด้วย ❤️ โดย Nekojom
