# ISTWA Saree – backend

The API for the ISTWA Saree barcode and invoice software. The website is in the separate `istwa-frontend` project.

**Uses:** Node.js, Express, MongoDB, Zod, bwip-js.

## 1. What you need

- Node.js 22.24 or newer (26 LTS recommended)
- MongoDB Community Server, installed and running on this computer (from mongodb.com)

## 2. Start it on your computer

```
npm install
npm run setup
npm run dev
```

`npm run setup` asks for the MongoDB address. Press **Enter** to use the normal `mongodb://localhost:27017/`. Then choose
your name, login and password for the ISTWA software. Your data is saved in a database called `istwa_saree`.

The API runs on http://localhost:4000. Keep this window open, and start the frontend in a second window (see its README).
Log in, open **Settings** and fill in the shop details before making the first bill.

**Normal MongoDB and the live system:** a normal MongoDB has no transactions. If the computer stops in the middle of
saving a bill, one invoice number can be left unused. For the live system use MongoDB Atlas or a replica set, which
prevents this. The server checks this when `NODE_ENV=production`.

## 3. Commands

| Command | What it does |
|---|---|
| `npm run setup` | First start: creates `.env` and the owner login |
| `npm run dev` | Starts the server and restarts it after each change |
| `npm start` | Starts the live server |
| `npm run owner:create` | Creates an owner login |
| `npm run db:prepare` | Creates indexes and database rules (also done at every start) |
| `npm run lint` | Checks the code |
| `npm test` | Runs the tests. The first run downloads a temporary MongoDB |

## 4. Folders

```
scripts/            setup, create owner
src/
  index.js          starts the server
  app.js            builds the Express app
  container.js      connects all parts
  config/           settings, database, indexes, validators
  routes/           addresses of the API
  controllers/      read the request, send the reply
  services/         business rules
  repositories/     database queries
  middleware/       login, roles, limits, validation, errors
  shared/           validation and GST rules, same as in the frontend
  utils/
tests/
```

`src/shared` must be **identical** in both projects. After changing it, copy the whole folder to the other project.

## 5. Going live

1. Create a MongoDB Atlas database and use its address.
2. Build the frontend (`npm run build`) and copy its `dist` folder to the server.
3. In `.env` set `NODE_ENV=production`, `APP_ORIGIN=https://your-address`, `FRONTEND_DIR` to the `dist` folder, and
   `PHOTO_DIR` to a folder on a permanent disk.
4. Put the server behind HTTPS (nginx, Caddy or your hosting provider) and set `TRUST_PROXY` to the number of proxies,
   usually 1. Phone cameras work only with HTTPS.
5. Create `.env` on the server, then run `npm ci --omit=dev`, `npm run owner:create` and `npm start`.
6. Give the application its own MongoDB user with `readWrite` and `dbAdmin` on this database only.
7. Website on Cloudflare: leave `FRONTEND_DIR` empty, and set `PROXY_SECRET` to the same long random value as there
   (see the frontend README).
8. Back up MongoDB and `PHOTO_DIR` every day, and test a restore.

## 6. If something goes wrong

| Problem | Solution |
|---|---|
| A phone scanner stopped after the server restarted | Connect the phone again; connections are kept only in memory |
| "Could not connect to MongoDB" | Start the MongoDB service, or check the address and password |
| "This request came from another website" | `APP_ORIGIN` must match the browser address exactly, including `http`/`https` and the port |
| A user sees "share this code: ab12…" | Search the server log for that code to find the full error |

## Barcodes and stock

- A barcode looks like `IST-SIL-001`: shop, fabric and a number that counts separately for each fabric
  (`src/shared/constants/barcodes.js`). It does not change after the saree is saved.
- Sarees with an older 10-digit number get a new barcode when the server starts. The old number is kept in
  `old_barcode`, so stickers already printed still scan. Codes printed with dashes (`IST-SIL-001`) scan too.
- A bill takes its pieces out of stock, and cancelling or correcting it brings them back
  (`src/services/stock.service.js`). Sarees without a stock number can always be sold.

## Payments, purchases and notes

- A sale that is not fully paid has the status `pending` and a number like `SALE-00001`. Its sarees are already out of stock.
  The last payment gives it the invoice number (`src/services/invoice.service.js`).
- A bill with a mobile number saves its customer (`src/services/customer.service.js`), once for each number. Customers of earlier bills are
  brought in when the server starts for the first time. Follow-ups belong to a customer (`src/services/followUp.service.js`).
- A purchase adds its pieces to the stock. Importing the same file twice does not add them twice.
- GST is added on top of the selling price, or is inside it: "Add GST on top of the selling price" in Settings (`gst_added`). Each bill keeps its own way.
- A saree has no GST rate. A bill takes the usual rate from Settings (`src/shared/gst/gstRate.js`), and it can be changed on the bill.
- `src/pdf/` draws the A4 invoice as a PDF. Change it together with `InvoicePrintA4.jsx` in the frontend. The font is Noto Sans (see its license file).
- Send on WhatsApp: with `MSG91_AUTHKEY` and `MSG91_WHATSAPP_NUMBER` invoices are sent through MSG91 (`src/services/msg91.service.js`).
  MSG91 fetches the PDF from a secret link, so this works only on the live website, and IP security must be off for the key
  (Railway has no fixed address). The approved template `invoice_ready` (Utility, English `en`) has a document header and three values:
  name, invoice number, total. Paid invoices are sent automatically when `whatsapp_auto` is on in Settings. The log says at the start whether it works.
- Forgot password: a 6-digit code goes to the WhatsApp number of the login (its own field, or the login itself when that is a mobile number).
  It needs MSG91 and the approved template `login_code` (category Authentication, copy code button; `WHATSAPP_OTP_TEMPLATE` for another name).
  A code is valid for 10 minutes and 5 tries, 5 codes a day for each login. Only a hash of it is stored.
- Without MSG91, `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID` and `WHATSAPP_PIN` connect directly to Meta. Without both, the button opens WhatsApp
  with a private link (`/api/shared-invoices/...`). A cancelled invoice closes its link.
- The logo and the signature are stored in MongoDB (`pictures`). Photos of sarees are files in `PHOTO_DIR`, which needs a permanent disk (a Railway volume at `/data`).
- The GST of a receipt is saved with each purchase (`gst_bp`, `gst`); `price` is before GST. With `add_gst` it is also part of the cost of the saree.
- A bill never takes more pieces than the stock, and a saree of the list cannot be typed by hand.
- Every bill has GST. Bills that were saved without it earlier (`with_gst: false`, numbers `ISTN/2026-27/001`) still open and print as they were.
- Invoice numbers look like `IST/2026-27/001` and start again every April (`src/utils/invoiceNumber.js`). GST allows 16 characters, so after 9,999 bills in a year the year gets shorter.
- Scan receipt: `src/services/receipt.service.js` sends the photo or PDF to an AI service and gives back rows to check. It needs
  `OPENAI_API_KEY` (or `ANTHROPIC_API_KEY`); without a key only this feature is off. `RECEIPT_MODEL` is optional. The services are in
  `src/utils/receiptReaders.js`. Nothing is saved until the person confirms.
- The selling price is never typed. It is the purchase price plus the margin from Settings, worked out in `src/shared/pricing/sellingPrice.js`.
- Notes are encrypted with AES-256-GCM. The key is locked with the security code through Argon2id
  (`src/utils/lockBox.js`). The code is never saved, so a forgotten code cannot be reset.
