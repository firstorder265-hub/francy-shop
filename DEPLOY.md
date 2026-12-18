# MongoDB Atlas (FREE) + Render Par Backend Live Karne Ki Guide

Ab aapka Backend **MongoDB** support karta hai! Jab `MONGODB_URI` set hota hai, to aapke **saare Products, Uploaded Cloth Photos, COD Orders, Saved Customer Addresses, Admin Password, WhatsApp, Telegram & Meta Pixel Settings 100% permanently MongoDB me save hote hain** — Render Free Tier restart hone par bhi kuch delete nahi hota!

---

## Step 1: Free MongoDB Atlas Database Banayein (3 Minute — ₹0 FREE)

1. https://www.mongodb.com/atlas par free account banakar login karein.
2. **Create a Cluster** → **M0 FREE** chunein → Provider **AWS**, Region **Mumbai (ap-south-1)** → **Create Deployment**.
3. **Database User banayein:** Username (e.g. `francyadmin`) aur strong Password (bina `@` ya `#` special symbol ke rakhein, e.g. `FrancyShop2026`) → **Create Database User**.
4. **Network Access (Zaroori Step!):**
   - Left menu → **Network Access** → **Add IP Address** → **`Allow Access from Anywhere` (`0.0.0.0/0`)** click karke **Confirm** kar dein *(varna Render connect nahi kar payega)*.
5. **Connection String Copy Karein:**
   - **Clusters → Connect → Drivers (Node.js)** → connection string copy karein, jaise:
     ```text
     mongodb+srv://francyadmin:FrancyShop2026@cluster0.xxxxx.mongodb.net/francy_shop?retryWrites=true&w=majority
     ```
   - `<db_password>` ki jagah apna asli password daal dein!

---

## Step 2: Render Par Backend Live Karein (MongoDB ke Saath)

1. https://render.com → **New + → Web Service** → apna GitHub repo (`firstorder265-hub/francy-shop`) connect karein.
2. Settings:
   - **Name:** `francy-shop-backend`
   - **Root Directory:** `backend` *(ya khali chhod dein agar same service me frontend + backend dono chalane hon!)*
   - **Runtime:** `Docker`
   - **Region:** `Singapore`
   - **Instance Type:** `Free ($0/month)` ya `Starter ($7/month)`
3. **Environment Variables** me yeh add karein:
   - `MONGODB_URI` = *(Step 1 wala MongoDB connection string)*
   - `MONGODB_DB_NAME` = `francy_shop`
4. **Deploy Web Service** click karein!
5. Live hone ke baad `https://francy-shop-backend.onrender.com/api/health` open karein — aapko dikhega:
   ```json
   {"ok":true,"status":"running","database":"mongodb"}
   ```

---

## Step 3: Frontend Connect Karein (Agar Alag Host Kar Rahe Hain)

- Agar aapne Step 2 me **Root Directory khali** rakha tha, to Website (`/`), Admin (`/admin`), aur MongoDB Backend **ek hi URL par live chal rahe hain**!
- Agar aapne **Root Directory = `backend`** rakha hai, to:
  1. `frontend/config.js` me likhein:
     ```js
     window.API_BASE_URL = 'https://francy-shop-backend.onrender.com';
     ```
  2. GitHub par push karein.
  3. **Render Static Site** (ya **Vercel / Netlify — ₹0 FREE**) par `frontend` folder deploy kar dein!

---

## Local PC Par MongoDB Test Karna Ho To
`backend/.env` file bana kar usme `MONGODB_URI=...` likhein aur `node backend/server.js` run karein (agar `.env` me `MONGODB_URI` nahi hai, to local PC par automatically SQLite chalega).
