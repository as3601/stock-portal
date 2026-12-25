# Stock Portal

A stock, sales, supplier and quotation portal for a tiles and sanitaryware shop.

- **Stock & sale**: every item with its price and quantity. Type how many you sold and the quantity goes down by itself. A sale can be undone.
- **Add photos**: choose one or many photos. No name, price, code or quantity is needed; fill those in later.
- **Categories & types**: add, rename, delete and add a photo to any category or type. An item is only offered the types of its own category.
- **Profit and GST**: each item has a cost price, a sale price and a GST rate. See below.
- **Alerts**: red for out of stock, amber for low stock, green for in stock.
- Also stock entry, supplier list, printable quotations, reports, item comparison and Excel (CSV) downloads.

## Install it as a Windows app

Run `Stock-Portal-Setup-<version>.exe`. It adds a **Stock Portal** icon to the desktop and Start menu and opens in its own window. Node.js is not needed.
Windows may warn about an unknown publisher because the installer is not signed: choose **More info**, then **Run anyway**.

The app keeps its data in `%APPDATA%\Stock Portal\data`. Use **File > Open data folder** to find it, and copy that folder to back up. Installing a newer version keeps it.
The app and `start.bat` below keep **separate data**, so use one or the other.

## Or run it without installing

1. Install [Node.js](https://nodejs.org) 22.13 or newer. Nothing else needs installing.
2. On Windows, double-click `start.bat`. Anywhere else, run `npm start`.
3. Open <http://localhost:4600>.

## How prices, profit and GST work

| | Meaning |
|---|---|
| Cost price | What you pay the supplier per unit, **without GST** |
| Sale price | What you charge per unit, **without GST** |
| Customer pays | Sale price + GST. Type this instead and the sale price is worked out for you |
| Profit | Sale price - cost price. GST is never counted as profit |

New items start at 18% GST; change it on the item. Each sale keeps the cost, price and GST rate of that moment, so later changes do not alter old profit.
Reports show the GST collected on sales by rate. GST paid to suppliers is not tracked, so this is not a GST return, and a quotation is not a tax invoice.

## Use it from phones on the shop Wi-Fi

Set a password first. The portal will not open to other devices without one.

```powershell
$env:HOST="0.0.0.0"; $env:PORTAL_PASSWORD="choose-a-password"; npm start
```

Then open `http://<this computer's IP address>:4600` on the phone. Any username works with that password.
The connection is not encrypted, so use this only on a Wi-Fi network you trust. To put the portal on the internet, host it behind HTTPS.

## Your data

When run without installing, everything you enter is kept in the project's `data` folder: the database (`stock.db`) and your photos. It is never uploaded to GitHub.
To back up, stop the portal and copy the whole `data` folder somewhere safe.

## For developers

Node's built-in HTTP server and SQLite, with plain HTML, CSS and JavaScript. Electron is used only to build the desktop app. Run the tests with `npm test`.
Settings: `PORT`, `HOST`, `PORTAL_PASSWORD`, `DATA_DIR`. The starting categories are in `lib/seed.js`.

To build the installer, run `npm install` and then `npm run dist`; it is written to `dist`. On Windows keep the project in a short path such as `C:\stock-portal`, because the installer tool fails on very long ones.
