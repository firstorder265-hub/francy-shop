# Vastra Studio — Cloth Fashion Website & Admin Panel (COD + WhatsApp)

A complete, ready-to-run clothing & fashion e-commerce website with a full Admin Panel, **100% Cash on Delivery (COD)** checkout, **saved customer delivery addresses** (Mobile Number, Name, Pincode, Address), and **WhatsApp order notifications**.

## Key Features

### Customer Website (`/`)
- **Live Admin-Uploaded Collection**: Every cloth uploaded in the Admin Panel immediately appears on the storefront with photos, category filters, search, and discount badges.
- **Size Selection**: Customers select their size (`XS`, `S`, `M`, `L`, `XL`, `XXL`, waist sizes, etc.) right on the product card or in the detailed product modal (with Size Guide).
- **Save Address (Number, Name, Pincode, Address)**: Customer delivery details are saved both in the SQLite database (auto-fills automatically when they enter their 10-digit mobile number!) and in their browser.
- **100% Cash on Delivery (COD)**: All products are Cash on Delivery only — no online payment required.
- **WhatsApp Order Details**: Immediately upon booking, customers get a complete Order ID & formatted WhatsApp receipt with a 1-click button to send/receive all order details on WhatsApp.

### Admin Panel (`/admin`)
- **Default Login**: Username `admin` | Password `admin123` (changeable inside **Store & WhatsApp Settings**).
- **Upload & Manage Clothes**: Upload multiple photos directly from your PC/phone (or via URL), set price/MRP, choose available sizes, toggle In Stock / Live visibility, or copy a direct product share link.
- **COD Order Management**: Filter and search orders, view ordered clothes + selected sizes + saved customer address, update order statuses (`Pending`, `Confirmed`, `Shipped`, `Out for Delivery`, `Delivered`, `Cancelled`).
- **1-Click Customer WhatsApp Updates**: Send instant pre-filled WhatsApp messages to the customer's mobile number for Confirmed, Shipped, Out for Delivery, or Delivered updates.
- **Optional Auto WhatsApp API**: Supports Meta WhatsApp Cloud API or custom Webhook (Interakt/WATI/n8n/Make) inside Settings if you ever want automated server-side WhatsApp pushes.

## How to Run

1. Open a terminal in this folder (or double-click `start.bat`):
   ```powershell
   node server.js
   ```
2. Open in your browser:
   - **Customer Website**: `http://localhost:3000/`
   - **Admin Panel**: `http://localhost:3000/admin`
3. Go to **Admin Panel → Store & WhatsApp** and update **Store Name** and **Store WhatsApp Number** (with `91` country code, e.g., `919876543210`).
