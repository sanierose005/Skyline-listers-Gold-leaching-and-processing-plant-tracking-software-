Skyline Mine Tracker

A mine and gold plant manager I built in Zimbabwe. Each mine or plant registers its own private workspace and tracks shafts, production, the leaching plant, the gold room, costs, stores, safety and people from one place. It works on a phone, which is how most of my users will use it.

I keep my code repositories private because I don't want anyone copying my engineering techniques spanning cyber security, digital marketing, software engineering,Data science, AI & FinTech, so this README only shows part of the structure. If you want to get along with me, search my name first, Tadiwanashe Manguku or Tadiwanashe Sanierose, and you will see my live and fully functional B2B software.

What it does

Overview
- Dashboard: what needs attention, the batch pipeline, tonnes treated per day, costs by category and leach recovery by batch
- Shift report: an end-of-shift summary you can send to managers on WhatsApp
- PDF reports: pick a date range and generate a printable report of batches, leaching, elution, sales, costs, downtime, incidents and plant checks

Plant (gold leaching / CIL)
- Batches and leaching: log every batch with head grade, chemicals, pH and tail grade, and see leach recovery per batch
- Process checks: gold in solution, cyanide strength, pH, dissolved oxygen and solids at every tank, with alerts when pH or cyanide drops too low
- Elution and smelting: track carbon, raw gold and every doré bar by serial number
- Density and purity: weigh in air and in water to estimate purity on the spot
- Reconciliation: expected gold against tailings, smelted gold and gold sold, flagged to the gram, including a check against the refinery payout
- Batch trace: follow any batch from receipt to sale on one printable timeline
- Assays, shift log and downtime

Gold and finance
- Tamper-proof gold room: every entry needs a photo of the scale and a second person's sign-off. Records are permanent and any correction is logged
- Dispatches: wet and dry weights, purity, payout and status
- Finance handoff: a ready CSV of bars, weights, purity, buyers and delivery notes
- Gold value and royalty: uses the live gold price or a manual price, with a quick calculator
- Costs and profit: cost per tonne and per gram, USD and ZiG with an exchange rate, and totals by category, supplier and source

Stores and equipment
- Stock levels and movements with reorder alerts, equipment with service by run hours, fuel and burn rate, and stockpiles and dams

Safety and people
- Incidents, near-misses and toolbox talks, PPE issued and signed for, compliance checklists, workers, tributers and contractors, and an on-site board with a printable emergency roll-call

Clients
- Toll milling: each client gets a private read-only link that shows only their own tonnes, mill hours, batches, recovery and fees

Admin
- Audit log of the last 200 actions, approval of edit requests, sync problems, settings, team and billing
- Backup and restore, and CSV import for weighbridge, scale and fuel exports

Records added with no signal are saved on the phone and sent when the connection comes back. Gold room entries need internet because the second sign-off is checked live. The app can be installed on a phone like a normal app.

 Who can do what
- Owner: everything, including team and billing
- Manager: everything except team and billing, and approves edit requests
- Employee: adds records. Shift and gold room records are locked, so an employee can only request a change and a manager approves it
- Viewer: read only

 Deploying on Cloudflare Pages
1. I will create a D1 database in Cloudflare.
2. I will create a Pages project and upload the folder that contains `_worker.js`, either by drag and drop or from a Git repository.
3. In Settings, then Bindings, I will add the D1 database with the variable name `DB`.
4. In Settings, then Variables and Secrets, I will add:
   - `ADMIN_PASSWORD` (secret): my private admin password
   - `PAY_NUMBER`: optional, the EcoCash number that receives payments
   - `PRICE`: optional, the monthly price. Default is `225`
   - `TRIAL_DAYS`: optional, the free trial length. Default is `7`
   - `PERIOD_DAYS`: optional, the days each payment unlocks. Default is `30`
   - `WA_TOKEN` and `WA_PHONE_ID`: optional, only for sending shift reports automatically through the WhatsApp Business API
5. I will redeploy so the settings take effect.
6. I will open the site and register the mine or plant. Save the plant code it shows you. Staff log in with that code, their username and their password.

The database tables are created automatically on the first request, so there is nothing to set up by hand.

Pages
- /: home page, registration and login
- /admin: my control area as the platform owner
- /portal/<key>: a toll milling client's private read-only link

Subscription
Each plant gets 7 days free, then pays $225 a month by EcoCash. When the time runs out the workspace locks, but nothing is deleted. The owner pays, enters the EcoCash reference and the number they paid from, and I check it and approve it. Then the workspace unlocks again.

In /adminI approve or reject payments, add or remove days, suspend or reactivate a plant, and reset an owner's password.

Before real use
I will test with two dummy plants first and make sure neither can see the other's records. I will only put in real production and gold records after that is done. Gold values, royalty and recovery figures are management estimates. They are not an official assay, refinery statement or tax filing.

Files
- _worker.js: the whole system in one file, the interface, the backend and the installable app
