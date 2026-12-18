# Frontend aur Backend Alag-Alag Deploy Karne Ki Guide

Ab aapka project 2 alag clean folders me divided hai:
- **`frontend/`** — Pure HTML/CSS/JS Customer Website + Admin Panel
- **`backend/`** — Pure Node.js + SQLite API Server + Uploaded Photos (`backend/uploads/`)

---

## Tarika 1: Frontend aur Backend Alag-Alag Live Karein *(Recommended)*

### Part A — Backend Render Par Deploy Karein
1. [render.com](https://render.com) → **New + → Web Service** → apna GitHub repo (`francy-shop`) connect karein.
2. Settings:
   - **Root Directory:** `backend`
   - **Runtime:** `Docker`
   - **Region:** `Singapore`
   - **Health Check Path:** `/api/health`
   - *(Paid Starter plan par Disk `/var/data` + `DATA_DIR=/var/data/db` + `UPLOADS_DIR=/var/data/uploads` add karein taaki data permanent rahe.)*
3. Deploy hone ke baad aapko Backend URL mil jayega, jaise:
   `https://francy-shop-backend.onrender.com`

### Part B — Frontend Ko Backend Se Jodein Aur Deploy Karein
1. `frontend/config.js` file open karein aur apna Render Backend URL paste kar dein:
   ```js
   window.API_BASE_URL = 'https://francy-shop-backend.onrender.com';
   ```
2. GitHub par push karein.
3. Ab `frontend/` folder ko **kisi bhi FREE Static Host** par 1 minute me deploy karein:
   - **Render Static Site (FREE ₹0):** New + → Static Site → Root Directory: `frontend`, Publish Directory: `.` → Rewrite rule `/admin` → `/admin.html`
   - **Vercel (FREE ₹0):** Import Repo → Root Directory: `frontend` → Deploy (`vercel.json` already ready!)
   - **Netlify (FREE ₹0):** Import Repo → Base/Publish Directory: `frontend` → Deploy (`_redirects` already ready!)

---

## Tarika 2: Ek Hi Render Service Me Dono Chalayein *(1-Click Sabse Simple)*
1. `frontend/config.js` me `window.API_BASE_URL = '';` khali hi rehne dein.
2. Render → **New + → Web Service** → **Root Directory khali (`.`)** rakhein → **Runtime: Docker** → Deploy!
3. Ek hi URL par Website (`/`), Admin (`/admin`), API (`/api/...`) aur Photos (`/uploads/...`) sab chalenge!

---

## Local PC Par Chalane Ke Liye
```powershell
node backend/server.js
```
(Ya `start.bat` par double-click karein — Storefront: `http://localhost:3000/`, Admin: `http://localhost:3000/admin`)
