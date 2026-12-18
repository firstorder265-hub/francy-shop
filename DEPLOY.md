# Website Ko Live (Online) Kaise Karein — Step-by-Step Guide

Is project me zero external npm dependency hai aur `Dockerfile`, `render.yaml`, persistent `DATA_DIR` / `UPLOADS_DIR`, aur `/api/health` pehle se ready hain.

---

## Option 1: Railway Par Live Karein (Sabse Aasaan — ~₹420/mahina, 24×7 Fast)

1. Is folder ko **GitHub** par push karein (ya Railway CLI se deploy karein).
2. [railway.app](https://railway.app) par account banayein → **New Project → Deploy from GitHub Repo** select karein.
3. Railway automatically `Dockerfile` detect karke aapki website deploy kar dega!
4. **Data & Photos Safe Rakhne ke Liye (Volume Add Karein):**
   - Service → **Volumes → Add Volume** → Mount Path: `/var/data`
   - Service → **Variables** me yeh 2 variables add karein:
     - `DATA_DIR` = `/var/data/db`
     - `UPLOADS_DIR` = `/var/data/uploads`
5. Service → **Settings → Networking → Generate Domain** click karein — aapko turant ek live `https://your-store.up.railway.app` link mil jayega!
6. Apna custom `.in` domain (jaise `yourstore.in`) bhi wahin **Custom Domain** se connect kar sakte hain.

---

## Option 2: Render Par 1-Click Live Karein (`render.yaml` Ready Hai)

1. Project ko GitHub repo me upload karein.
2. [render.com](https://render.com) → **New → Blueprint** → apna GitHub repo select karein.
3. Render automatically `render.yaml` padh kar Docker service + 2GB Persistent Disk (`/var/data`) create kar dega.
4. Deploy hote hi live `https://...onrender.com` link mil jayega!

---

## Option 3: Hostinger / DigitalOcean VPS (Sabse Sasta — ~₹350–₹450/mahina)

1. Ubuntu VPS par Node.js 22+ install karein.
2. Project files server par copy karein aur `pm2` se 24×7 chalayein:
   ```bash
   PORT=3000 DATA_DIR=/var/vastra/db UPLOADS_DIR=/var/vastra/uploads pm2 start server.js --name fashion-store
   pm2 save
   ```
3. Nginx + Certbot (Free SSL) se apna `.in` domain connect kar dein.

---

## Live Hone Ke Baad 3 Important Steps

1. `https://aapki-website.com/admin` open karein → `admin` / `admin123` se login karein → **Settings me Password turant change karein!**
2. **Store, WA & Telegram** tab me:
   - Apna **Store Name** aur **Store WhatsApp Number (`91...`)** save karein.
   - **Telegram Bot Token & Chat ID** save karein (1-click bulk orders ke liye).
   - **Meta Pixel ID** daal kar save karein (Facebook/Instagram Sales Ads ke liye — `PageView`, `ViewContent`, `AddToCart`, `InitiateCheckout`, aur `Purchase` COD orders automatic track honge!).
3. **Clothes & Upload** tab se apne kapde upload karein aur har cloth ka **Copy Link** (`https://aapki-website.com/?product=1`) apne Ads ya WhatsApp Greeting Message me laga dein!
