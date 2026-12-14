# rpmc-license-password — RPMC Infosolutions P6 License Portal

A website where each client company (GFL, Afcons, Birla Estates, Aakshya Infra) signs in and sees **only its own** P6 license data,
and can **chat with RPMC** about any problem. RPMC staff sign in as admin, see every company, and answer every query.

## What is inside the website

| Page | What it shows |
|---|---|
| Home (before login) | RPMC style home page. **Login** in the top menu (after Contact) opens **Admin** and **Client**; each opens its sign-in form in a popup. Plus About, What we do, Services, Contact, footer |
| Overview | Total licenses (by User Type: 01:01 = 1, 01:02 = 0.5), active, missing user type, charts, latest moves |
| Licenses | Every column of License_Master. Search + filters. Click a row: all details + history of that license |
| History | Every column of your original Excel (Request ID, UID, SID, Region, FY, Month, License Type, Old user, New user, LIC status, Contact person, Contact no, Email, Product, Prod ver, DB type, DB ver, WLS ver, User type, License count, dates, Contact no 2, Email ID, Work status, Notes) |
| Contacts | Every contact person: role, email, phone, UID held now |
| Support | All queries of the company. Open one to chat. |
| Chat button (orange, bottom right) | Assistant asks: what problem, which license, your name, how urgent, describe it. Then the query goes to RPMC. RPMC replies in the same chat. |
| RPMC admin | Companies page (all clients with totals), Support inbox (every company's queries, reply, set Open / Closed / Hold, edit remarks, see total/open/closed/hold queries per company), and any company's dashboard |

## Logins (sample, change before going live)

RPMC staff use **Login → Admin** and see every company. Companies use **Login → Client** and see only their own data. A company login does not work in the admin box, and an admin login does not work in the client box.


| Who | Username | Password |
|---|---|---|
| GFL | gfl | gfl |
| Afcons | afcons | afcons |
| Birla Estates | birla | birla |
| Aakshya Infra | aakshya | aakshya |
| RPMC admin | rpmc | rpmc@123 |

## Excel sheet = MySQL table

| Excel sheet | MySQL table | Key |
|---|---|---|
| Company_Master | Company_Master | Company_ID |
| Company_Contacts | Company_Contacts | Contact_ID |
| License_Master | License_Master | License_No (Oracle_UID is a normal column) |
| License_Activity | License_Activity | Activity_ID |
| Admin_Users | Admin_Users | Admin_ID |
| Support_Tickets | Support_Tickets | Ticket_ID (made automatically) |
| Support_Messages | Support_Messages | Message_ID (made automatically) |

## Add a license (RPMC admin)

Sign in with **Login → Admin** and click the orange **+** button (Companies page) or **Add license** (Licenses and History pages).
Choose one of three forms. Each form shows only the columns that kind of entry needs; the rest fill in by themselves.

| Choose | Use it when | You fill |
|---|---|---|
| **New** | A brand-new license with a new UID | Request ID and License No (automatic), Company (type to search), Region (type the city), Description, Financial Year (pick a date), dates, Work Status, UID, SID, Product, Product Version, Database Type, Database Version, WebLogic Server (WLS) Version, User Type, License Count, Contact Person (name, no, email), License User Name, Contact No 2, Email Id 2, Notes |
| **Existing** | Re-install or update a UID the company already has (same user) | Company (type to search), pick the UID, Region, Description, Financial Year (pick a date), dates, Work Status, license details (filled from the UID, change if needed), Contact Person, Notes |
| **Shifting** | Move a UID to another person | Company (type to search), pick the UID, Region, Description, Financial Year (pick a date), dates, Work Status, Contact Person, Old user (filled), **New User**, License User Name, Contact No 2, Email Id 2, Notes |

**Automatic numbers** (made from the FY date; the financial year starts in April):

- Request ID = R + FY + month + L + running number in that month. Example: 11 Dec 2026 → `R2627DECL01`, then `R2627DECL02`.
- License No (New only) = L + FY + FY month (April = 01) + calendar month (April = 04) + running number. Example: April 2026 → `L2627010401`; December 2026 → `L2627091201`.
- Work Status is Pending or Close. DB Type is Standalone, MSSQL or Oracle. Region is typed freely (for example Mumbai).

Click **Save entry**. The license, counts and charts update at once, and the client sees it the next time they open or refresh the page.
The server checks each type too: New needs a new UID, Existing and Shifting need a UID the company already has, and Shifting needs a New User.

Tips:
- A New User or Contact Person who is not in Contacts is added to Contacts automatically.
- Existing and Shifting mark the older entries of that UID as Inactive, so the license always shows its current user.
- To change or delete an entry: History page -> click the row -> **Edit this entry** (shows every column; Delete is inside the form).
- On the Licenses page, click a license -> **Shift to another user** or **Existing entry for this UID**.
- Clients can only view. Only RPMC can add, edit or delete.

## Connect the free database (one time, about 5 minutes)

Until a database is connected, Vercel keeps new entries and chats only for a short time (no note is shown on the site).

1. Open https://vercel.com -> your project.
2. Click the **Storage** tab -> **Create Database**.
3. Choose **Upstash for Redis** (free plan, region Mumbai if offered) -> **Continue** -> name it `rpmc-portal` -> **Create**.
   (Vercel's own **Redis** option also works.)
4. On the next screen click **Connect** / **Connect Project**, choose your project, keep Production, Preview and Development ticked, click **Connect**.
5. Open **Settings -> Environment Variables** and check you now see names like `KV_REST_API_URL` and `KV_REST_API_TOKEN`
   (or `REDIS_URL`). Any prefix is fine; the website finds them.
6. Open **Deployments**, click the three dots on the newest one, then **Redeploy**. New settings only work after a redeploy.
7. Sign in as RPMC admin, add a test license, wait a few minutes and refresh the page: if it is still there, saving works.

If you see a red note "connected but cannot be reached", open the database in Vercel -> Storage and check it is active, then redeploy.

The first time, the database is filled with the data from the Excel (sampleData.js). After that, **the website is the master copy**:
add new licenses on the website, not in the Excel. Support chats are saved in the same database.

Also add `SECRET` in Vercel -> Settings -> Environment Variables (any long random text). It protects the logins.

## Passwords (change, forgot, reset)

- **Change password**: after signing in, click **Change password** (top right, next to Sign out). Admin and clients can both do this.
- **Forgot password (Admin)**: Login → Admin → **Forgot password?** → type the admin username → a **6-digit code** is emailed to **sales@rpmc.co.in** → type the code and the new password. The code works for 10 minutes and only once.
- **Forgot password (Client)**: Login → Client → **Forgot password?** → company username, name, phone or email → the request is emailed to **sales@rpmc.co.in** and also appears in the **Support inbox** as "Password reset request".
  RPMC then opens **Companies**, clicks **Reset password** on that company's card, sets a new password and shares it with the client.
- Passwords are saved scrambled (hashed), never as plain text. Old passwords are converted automatically the first time each user signs in.
- New passwords need at least 8 characters with letters and numbers.

### Turn on the reset emails (one time, about 10 minutes, free)

1. Go to https://resend.com and sign up **with sales@rpmc.co.in** (free plan).
2. In Resend open **API Keys** → **Create API Key** → copy it (starts with `re_`).
3. In Vercel open your project → **Settings → Environment Variables** → add `RESEND_API_KEY` = the key. (Optional: `MAIL_TO` if the emails should go somewhere other than sales@rpmc.co.in.)
4. **Deployments** → three dots on the newest one → **Redeploy**.
5. Test: Login → Admin → Forgot password? → `rpmc`. The code should arrive at sales@rpmc.co.in.

Until rpmc.co.in is verified in Resend, Resend's test sender can only email the address you signed up with, so sign up with sales@rpmc.co.in.
Later (optional): in Resend → **Domains** add `rpmc.co.in`, add the DNS records it shows, then set `MAIL_FROM` = `RPMC Portal <portal@rpmc.co.in>` in Vercel and redeploy.

If every admin is locked out: in Vercel add `ADMIN_RESET_PASSWORD` (12+ characters), redeploy, sign in as admin with it, change the password, then delete `ADMIN_RESET_PASSWORD` and redeploy.

## Folder structure

```
rpmc-license-live/
├── server.js          Backend: login, data, support chat API
├── mailer.js          Sends the "Forgot password" emails to sales@rpmc.co.in (Resend)
├── db.js              Reads/saves data: MySQL if DB_HOST is set, otherwise store.js
├── store.js           Saves everything in Upstash Redis (Vercel) or data/portal-data.json (your computer)
├── sampleData.js      Same data as the Excel, as JavaScript (for testing / Vercel)
├── database.sql       Makes all 7 tables and fills them
├── Company_License_Data.xlsx
├── package.json, .env.example
├── data/              Your computer only: portal-data.json (licenses + chats) when you test without MySQL
├── public/
│   ├── index.html     Home page + sign in + all dashboard pages + chat window
│   ├── app.js         Everything the browser does
│   ├── portal-core.js Rules for adding / editing a license entry (used by server and one-file demo)
│   ├── style.css      Design (brand colours at the top)
│   └── images/rpmc-logo.png
└── website-single-page/index.html   One-file demo. Open it by double-click. New entries and chats are kept in that browser only.
```

## Run it on your computer

1. Install Node.js (LTS) from https://nodejs.org
2. MySQL Workbench -> open **database.sql** -> run it (lightning button). It makes the database `p6_license_portal`.
3. Open this folder in VS Code -> Terminal -> `npm install`
4. Copy `.env.example` to `.env`. Put your MySQL password in `DB_PASSWORD=` and any long random text in `SECRET=`.
5. `npm start` -> open http://localhost:3000
6. Test the chat: sign in as `gfl` in Chrome, and as `rpmc` in another browser (or an Incognito window). Send a query from GFL, reply from RPMC. New messages appear within 10 seconds.

The terminal says which place is used: `MySQL`, `Upstash Redis`, or `data/portal-data.json` (no database needed: just skip steps 2 and 4).

## Company websites

On the RPMC admin Companies page, click a company name to open its official website in a new tab. The links come from the Website column in Company_Master (Excel and MySQL). Change them there if needed.

## How the chat works (simple)

1. Company sends a query -> 1 row in Support_Tickets (Status = Open, Query ID like WEB0204) + 1 row in Support_Messages.
2. RPMC replies -> new row in Support_Messages. The status does not change.
3. RPMC sets the status: **Open** (being worked on), **Closed** (solved) or **Hold** (waiting for something). The company can mark its own query Closed.
4. If the company writes on a Closed query, it goes back to **Open**.
5. RPMC writes a **Remark** on each query. Admin sees every company's remarks; a company sees only its own.
6. The 59 queries from QUERY.xlsx are already loaded (Support_Tickets sheet), with remarks rewritten in proper English. The original wording is kept in the Remarks_Original column.
7. The page checks for new messages every 10 seconds. The orange button shows a red number when something waits for you.

## Login security (simple)

After sign in, the server gives the browser a signed token (valid 12 hours). Every request sends it back, so the server knows which company is asking
and returns only that company's rows (`WHERE Company_ID = ?`). A company can never open another company's licenses or chats.

## Deploy to Vercel

Upload this folder to your Vercel project (or run `vercel --prod` in this folder). Then do "Connect the free database" above once.
If you prefer MySQL instead (Aiven or TiDB Cloud free tier): run database.sql there and add DB_HOST, DB_PORT, DB_USER, DB_PASSWORD,
DB_NAME and DB_SSL=true in Vercel -> Settings -> Environment Variables. MySQL is used whenever DB_HOST is set.

## Before going live

- Change all passwords (username = password is easy to guess) and store them hashed (bcrypt).
- Fill **User_Type** for Afcons and Birla Estates licenses (now 0 counted) and **Location_Site** for all licenses.
