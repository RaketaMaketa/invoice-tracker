# Invoice tracker

Your own invoice and receipt app. It runs on your phone like a normal app, keeps working offline, and saves every invoice, photo and PDF in **your OneDrive**, in the folder `Invoice tracker`:

```
Invoice tracker/
  Receipts/<project>/<year-month>/   photos and PDFs, easy to browse in OneDrive
  Reports/                           PDF reports you save from the app
  data/                              the invoice details (small text files the app reads)
```

Nothing is stored on Claude or any other server. The web address only delivers the app's files to your phone.

You set it up once, in three parts. Allow about 30 minutes; a computer makes parts 1 and 2 easier.

---

## 1. Put the app online (GitHub Pages, free)

1. Unzip `invoice-tracker.zip`. On Android, open it in **Files by Google** and tap **Extract**.
2. Create a free account at **github.com**.
3. Tap **+ → New repository**. Name it `invoices`, choose **Public**, then **Create repository**.
   (Free GitHub Pages needs a public repository. Only the app's code is public. Your invoices are in your OneDrive, never here.)
4. Tap **uploading an existing file** (or **Add file → Upload files**), select **all** the unzipped files, and tap **Commit changes**.
5. Go to **Settings → Pages**. Under *Build and deployment*, choose **Deploy from a branch**, branch **main**, folder **/ (root)**, then **Save**.
6. After a minute or two, your app is at
   `https://YOUR-GITHUB-NAME.github.io/invoices/`

## 2. Let the app save to OneDrive (Microsoft, free, once)

Microsoft only lets an app write to OneDrive after you register it.

1. Go to **portal.azure.com** and sign in with the Microsoft account that owns your OneDrive.
   If it asks, create a **free Azure account**. Microsoft asks for a card to check who you are; registering an app costs nothing.
2. Search for **App registrations** and tap **New registration**.
3. Name: `Invoice tracker`. Supported account types: **Personal Microsoft accounts only**.
4. Redirect URI: choose **Single-page application (SPA)** and enter your app address from part 1, with the slash at the end:
   `https://YOUR-GITHUB-NAME.github.io/invoices/`
5. Tap **Register**. Copy the **Application (client) ID**.
6. Open your app, go to **Export → Storage → One-time Microsoft setup**, paste the ID and tap **Save ID**.
   Optional: also paste it into `config.js` (between the quotes after `clientId:`) and upload that file again, so other phones or a computer get it automatically.

## 3. Install it on your phone

1. Open your app address in **Chrome**.
2. Chrome menu (⋮) → **Add to Home screen → Install**. It now has its own icon and opens without the browser bar.
3. In the app tap **Save to my OneDrive** (or **Export → Connect OneDrive**) and sign in.
   The status at the top shows **Saved in OneDrive ✓** when everything is up to date.

## Move your invoices from the Claude version

1. In the Claude version: **Export → Download backup (ZIP)**.
2. In this app: **Export → Restore → Choose backup ZIP**.
   Everything, including photos and PDFs, is copied into this app and then into OneDrive.

## Good to know

- **Offline:** you can add invoices without internet. They show as "waiting" and upload when you're back online.
- **Several devices:** open the same address on another phone or computer and connect OneDrive. Changes show up on each device after a sync (when the app opens, or **Sync now**).
- **Deleting** an invoice moves its files to the OneDrive recycle bin, where you can restore them for 30 days.
- **Sign-in:** Microsoft sometimes asks you to sign in again. The app then shows a pink **Sign in** bar.
- **Updates:** when you get new app files, upload them to the same GitHub repository (replace the old ones). Change the `VERSION` line at the top of `sw.js` so phones fetch the new version.
