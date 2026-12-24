# Stock Portal

A stock, sales, supplier and quotation portal for a tiles and sanitaryware shop.

- **Stock & sale**: every item with its price and quantity. Type how many you sold and the quantity goes down by itself. A sale can be undone.
- **Add photos**: choose one or many photos. No name, price, code or quantity is needed; fill those in later.
- **Categories & types**: add, rename, delete and add a photo to any category or type. An item is only offered the types of its own category.
- **Alerts**: red for out of stock, amber for low stock, green for in stock.
- Also stock entry, supplier list, printable quotations, reports, item comparison and Excel (CSV) downloads.

## Start it

1. Install [Node.js](https://nodejs.org) 22.13 or newer. Nothing else needs installing.
2. On Windows, double-click `start.bat`. Anywhere else, run `npm start`.
3. Open <http://localhost:4600>.

## Use it from phones on the shop Wi-Fi

Set a password first. The portal will not open to other devices without one.

```powershell
$env:HOST="0.0.0.0"; $env:PORTAL_PASSWORD="choose-a-password"; npm start
```

Then open `http://<this computer's IP address>:4600` on the phone. Any username works with that password.
The connection is not encrypted, so use this only on a Wi-Fi network you trust. To put the portal on the internet, host it behind HTTPS.

## Your data

Everything you enter is kept in the `data` folder: the database (`stock.db`) and your photos. It is never uploaded to GitHub.
To back up, stop the portal and copy the whole `data` folder somewhere safe.

## For developers

Node's built-in HTTP server and SQLite, with plain HTML, CSS and JavaScript and no dependencies. Run the tests with `npm test`.
Settings: `PORT`, `HOST`, `PORTAL_PASSWORD`, `DATA_DIR`. The starting categories are in `lib/seed.js`.
