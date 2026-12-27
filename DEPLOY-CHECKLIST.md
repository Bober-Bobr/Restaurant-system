# What you need to do

Everything built across Parts 1–5 — module permissions, the Additional Services
page, invitation orders, performers, and hosts — exists in the repository but is
**not running in production**. This document is the full list of what stands between
here and live, in the order it has to happen.

There are ten pending database migrations, one new host to stand up, one nginx
change you would not guess, and four pieces of manual setup afterwards. One of
those four (Step 8) has no user interface at all, and skipping it silently makes
an entire feature invisible.

Read [§ Nginx configuration](#nginx-configuration) before Step 5 — it explains
how this system actually routes API traffic, which is not what the per-host
blocks suggest.

---

## Step 1 — Back up the database

Do this before anything else touches Postgres.

Three of the pending migrations drop columns: `20260730160000_invite_request_photos`
removes `InviteRequest.photoUrl` after copying it into the new `photoUrls` array,
`20260730180000_performers` removes the unused `InviteRequest.performers`, and
`20260731140100_host_program_fields` removes `PerformerProfile.craft`. All three
act on tables that are almost certainly empty in your production database, since
neither invitation orders nor performers have ever been live. So the genuine risk
here is close to zero. That is not the point — the point is that you are about to
apply ten migrations in one batch, and this is the last moment at which taking a
dump costs you nothing.

Take the dump by running `pg_dump` inside the container. Read the credentials
from the container's own environment rather than hardcoding them, because
`docker-compose.yml` defaults to `vmenu`/`vmenu` but honours `POSTGRES_USER` and
`POSTGRES_DB` from a `.env` file, and if yours overrides them a hardcoded command
fails in a confusing way:

```bash
cd /root/Restaurant-system
docker compose exec -T postgres sh -c \
  'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB"' > ~/vmenu-backup-$(date +%F-%H%M).sql
```

Then confirm you actually got something. A failed dump can produce a zero-byte
file and a zero exit code, which is exactly the sort of thing you discover at the
worst possible time:

```bash
ls -lh ~/vmenu-backup-*.sql | tail -1
head -1 ~/vmenu-backup-*.sql
```

The file should be at least tens of kilobytes and start with a PostgreSQL dump
header. If it is empty, stop and work out why before continuing.

---

## Step 2 — Deploy the code and run the migrations

`deploy.sh` does the whole sequence: fast-forward pull, `npm install`, load
`DATABASE_URL` from `apps/api/.env`, bring Postgres up if it is not running,
`prisma generate`, `prisma migrate deploy`, build the API, build the frontend,
copy `dist` into `/var/www/restaurant`, verify the deployed bundle hash matches
the one just built, and restart the API under pm2.

Before running it, confirm your working tree is clean. The script pulls with
`--ff-only`, so any local edit on the server aborts the deploy partway through
its first step:

```bash
cd /root/Restaurant-system
git status --short      # must print nothing
./deploy.sh
```

Watch the output under `==> Running database migrations...`. Ten migrations
should apply.

`20260730100000_restaurant_module_permissions` is Part 1. It adds the three
boolean columns to `Restaurant` and — importantly — backfills every restaurant
that already exists to banquet + catering ON. That backfill is what stops the
deploy locking out every customer you already have, and Step 3 verifies it
worked.

`20260730140000_invite_request` is Part 3. It creates the `InviteRequest` table
that invitation orders land in.

`20260730160000_invite_request_photos` converts that table's single `photoUrl`
to a `photoUrls` array, carrying over any existing value first.

`20260730170000_admin_role_performer` adds the `PERFORMER` value to the
`AdminRole` enum, and does nothing else. It is alone in its own migration on
purpose: PostgreSQL will not let a newly added enum value be *used* in the same
transaction that adds it, and Prisma wraps each migration in a transaction. Do
not merge it into the next one.

`20260730180000_performers` creates `PerformerProfile`, `PerformerBooking` and
`PerformerEvent`, and drops the unused `InviteRequest.performers` column.

`20260731100000_expense_services_manual_spent` is the Expense Ledger work. It
adds the nullable `DayEvent.manualSpentSum` column (NULL everywhere, so every
existing day keeps its computed total) and creates the `ServiceExpense` table for
the per-department Additional Services lines. Nothing is dropped and nothing is
backfilled, so this one is safe to re-run and safe to leave applied if you roll
the code back.

`20260731140000_admin_role_host` is Part 5. It adds the `HOST` value to the
`AdminRole` enum and nothing else, alone in its own migration for exactly the
same reason as `admin_role_performer` above. Do not merge it into the next one.

`20260731140100_host_program_fields` adds `program` to `PerformerBooking` and
`PerformerEvent` — the host's event running order, nullable so existing
performer rows are untouched — and drops `PerformerProfile.craft`, the
"What do you do?" field that is gone from both roles' profiles.

`20260731160000_manual_guests_revenue` renames `DayEvent.manualSpentSum` to
`manualGuestsSum`. The manual amount in the Expense Ledger now overrides the
**revenue for all guests**, not the spent total, so the column was renamed to say
what it means. A rename rather than a drop-and-add, so any figure already typed
in survives. Note that the meaning changed: if anyone had used the old field to
override a *spent* total, that number is now read as guest revenue — worth a
glance at the ledger after deploying, though in practice the feature has never
been live.

`20260801100000_invite_promo_showcase` creates the `InvitePromoShowcase` table
that holds the system administrator's choice of which invitation templates appear
on the v-invite.uz cover. No row means "shipped defaults", so this one changes
nothing on its own — the landing page looks exactly as it does today until an
administrator opens the Templates page and saves a selection.

If you also see the older v-connect migrations (`nfc_plaque`,
`platform_contact`, `platform_contact_instagram`, `extra_services`,
`admin_role_nfc_maker`) applying here, that is expected — they were pending too
and have simply been waiting for a deploy.

If any migration errors, stop. Do not carry on to the host setup with a
half-applied schema; fix the error or restore from Step 1 first.

---

## Step 3 — Verify the migrations actually landed

`deploy.sh` will fail loudly on a migration error, but it is worth confirming the
resulting schema directly, because the difference between "the deploy succeeded"
and "the feature will work" is exactly these four checks.

All of them read credentials from inside the container, for the reason given in
Step 1.

First, confirm the new tables exist:

```bash
docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "\dt"' \
  | grep -Ei 'performer|inviterequest|nfcplaque|platformcontact'
```

You are looking for `PerformerProfile`, `PerformerEvent`, `PerformerBooking`,
`InviteRequest`, and — from the earlier v-connect work — `NfcPlaque` and
`PlatformContact`.

Second, confirm the module columns landed on `Restaurant`:

```bash
docker compose exec -T postgres sh -c \
  'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "\d \"Restaurant\""' | grep module
```

Expect `moduleBanquet`, `moduleCatering` and `moduleAddons`.

Third, confirm the new roles exist in the enum. If either is missing, creating
that account in Step 10 fails with a raw database error rather than a friendly
message:

```bash
docker compose exec -T postgres sh -c \
  'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT unnest(enum_range(NULL::\"AdminRole\"))"' \
  | grep -E 'PERFORMER|HOST|NFC_MAKER'
```

While you are here, confirm the host programme columns landed — without them the
hosts block accepts a booking request and then fails to store the programme:

```bash
docker compose exec -T postgres sh -c \
  'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "\d \"PerformerBooking\""' | grep program
```

Fourth — and this is the one that protects the customers you already have — check
that existing restaurants were grandfathered in:

```bash
docker compose exec -T postgres sh -c \
  'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT name, \"moduleBanquet\", \"moduleCatering\", \"moduleAddons\" FROM \"Restaurant\" ORDER BY \"createdAt\""'
```

Every restaurant that existed before this deploy should read `t | t | f` —
banquet on, catering on, additional services off. That is the migration's backfill
doing its job. **If any pre-existing restaurant reads `f | f | f`, stop and tell
me.** That venue's ADMIN, EMPLOYEE and KITCHEN accounts can no longer sign in,
and its public catering site has stopped resolving. It is recoverable in seconds
from the Chief Admin UI, but you want to know now rather than from a phone call.

---

## Step 4 — DNS

One new record is needed: `performer` on `v-menu.uz`.

Start by finding the address the existing hosts point at, rather than assuming
you remember it. If the server sits behind a proxy or has more than one
interface, a guess gets you a host that resolves to nothing:

```bash
dig +short rmanager.v-menu.uz
```

In the AIRNET control panel for `v-menu.uz`, add an **A record** with the name
`performer` pointing at that address, at whatever TTL the panel defaults to.
There is no wildcard involved anywhere in this system — the .uz registrar rejects
wildcard DNS, which is the whole reason flyers, invitations, plaques and
restaurant apps are all path-based rather than subdomain-based.

While you are in the panel, confirm the v-connect records from the earlier work
exist: an A record for the root `v-connect.uz` and one for `nfc` on that domain,
both pointing at the same address. Add them if they are missing.

Now verify, and verify in the right order. First ask a public resolver, which
goes to the authoritative nameserver and bypasses everything between you and the
zone:

```bash
dig +short performer.v-menu.uz @8.8.8.8
```

Then ask your own machine's resolver:

```bash
dig +short performer.v-menu.uz
```

If the first answers and the second does not, nothing is wrong with the server or
the record. Your router or ISP resolver has cached the earlier NXDOMAIN — the
negative answer from before the record existed. This zone's SOA `minimum` is
86400 seconds, so a cached miss can persist for a full day. This is precisely
what happened with `nfc.v-connect.uz` and cost real time chasing a non-problem.
You can wait it out, flush the local resolver, or test from mobile data. Asking
AIRNET to lower the SOA `minimum` to 3600 would mean future hosts appear within
an hour instead of a day, and is worth doing once.

Do not move on to certbot until the name resolves from the machine that will run
it, because certbot validates over HTTP against that name.

---

## Step 5 — Nginx

See [§ Nginx configuration](#nginx-configuration) below for the complete blocks
and — more importantly — an explanation of how API traffic actually flows in this
system, which is not what the existing per-host blocks imply.

The short version: `performer.v-menu.uz` needs a block that does nothing but
serve the SPA, and the **`api.v-menu.uz`** block needs one line added to it.

---

## Step 6 — TLS certificates

Two separate certificates are involved, because `v-menu.uz` and `v-connect.uz`
are different domains.

Before touching anything, record what your current certificate covers:

```bash
certbot certificates
```

Copy the `Domains:` line somewhere you can see it. You need it verbatim in a
moment, and this is the step where a mistake is quietly destructive.

To add the new host, reissue the `v-menu.uz` certificate with **every name it
already covers plus the new one**, in a single command. Certbot replaces the
certificate rather than appending to it, so any name you leave out of this
command is dropped, and that host starts failing TLS immediately — with no error
at the time you run it:

```bash
certbot --nginx \
  -d v-menu.uz -d www.v-menu.uz \
  -d api.v-menu.uz \
  -d admin.v-menu.uz -d manager.v-menu.uz -d cabinet.v-menu.uz \
  -d rmanager.v-menu.uz -d banquet.v-menu.uz -d food-admin.v-menu.uz \
  -d event.v-menu.uz \
  -d performer.v-menu.uz
```

The names above are the expected set for this system, but your server is the
authority — use what `certbot certificates` actually printed, plus
`performer.v-menu.uz`.

If the v-connect certificate has not been issued yet, do it now as a separate
certificate:

```bash
certbot --nginx -d v-connect.uz -d www.v-connect.uz -d nfc.v-connect.uz
```

Then confirm the result, remembering that certbot edits your server blocks in
place to add the `listen 443 ssl` lines and certificate paths:

```bash
certbot certificates | grep -A1 Domains
curl -sI https://performer.v-menu.uz/ | head -1     # expect 200
nginx -t && systemctl reload nginx
```

---

## Step 7 — Grant module permissions

From this deploy onward, **newly created restaurants start with all three modules
off**. Restaurants that already existed were grandfathered in by the migration, as
verified in Step 3.

Sign in as `CHIEF_ADMIN` at `https://admin.v-menu.uz` and open the **Companies**
tab. Each restaurant now shows three switches.

**Banquets** unlocks the banquet staff roles — ADMIN, EMPLOYEE and KITCHEN — and
the admin panel at `banquet.v-menu.uz/<slug>`. **Food service site** unlocks the
public catering site at `v-menu.uz/<slug>` and the CATERING_ADMIN role.
**Additional services** unlocks the Additional Services page and the button that
reaches it from the tablet.

Scroll to the bottom of the tab for a section headed **"Restaurants without a
company"**. The dashboard has only ever listed restaurants nested under a
company, but `companyId` is optional — so any company-less restaurant was
invisible there, and its switches would be unreachable without that section. If
you have none, it will not appear.

Understand what turning a module *off* does before you use it in anger. It is not
a cosmetic flag. The gate runs on every token refresh, not just at login, so
revoking a module ends live sessions within about fifteen minutes: the next
refresh returns 403 and the axios interceptor logs the user out. Turning Banquets
off also changes what `banquet.v-menu.uz/<slug>` serves — that host stops showing
the admin panel and starts showing the Additional Services page instead. That is
the designed behaviour from Part 2, not a bug, but it will surprise you if you
flip the switch to test it while someone is working.

Owners cannot grant themselves modules. An OWNER may edit their own restaurant,
but the controller strips the three module fields from any payload that does not
come from a CHIEF_ADMIN, so this is enforced server-side and not merely hidden.

---

## Step 8 — Promote a v-invite SYSTEM_ADMIN

**This one has no user interface, and skipping it makes Part 3 invisible.**

`InviteUser.role` defaults to `"USER"`. Nothing in the application, and nothing
in the seed, ever promotes an account to `SYSTEM_ADMIN`. Until you run the
statement below by hand, the **Notifications** tab does not appear for any
v-invite account, and every invitation order submitted from the Additional
Services page lands in the database where nobody can see it. The orders are not
lost — they are simply unreachable until somebody has the role.

First, list the accounts so you can pick the right one:

```bash
docker compose exec -T postgres sh -c \
  'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT id, email, username, role FROM \"InviteUser\" ORDER BY \"createdAt\""'
```

If that comes back empty, there are no v-invite accounts yet. Register one at
`https://v-invite.uz` first, then re-run the query.

Then promote the account, substituting the real email address:

```bash
docker compose exec -T postgres sh -c \
  'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "UPDATE \"InviteUser\" SET role = '"'"'SYSTEM_ADMIN'"'"' WHERE email = '"'"'you@example.com'"'"'"'
```

psql prints the number of rows changed. You want exactly `UPDATE 1`. `UPDATE 0`
means the email did not match anything — check for typos or a different case
against the list from the previous query. Anything above 1 means your `WHERE`
clause matched too broadly, and you should look at what you just changed.

Finally, confirm it in the browser. Sign out and back in at `https://v-invite.uz`
— the role is read from the token, so an existing session will not show the
change. A **🔔 Notifications** tab should now appear in the header, carrying an
unread badge when orders are waiting. That tab is the only place invitation
orders are visible anywhere in the system.

While you are signed in as this account, note that the platform contact card on
the **Profile** page is also SYSTEM_ADMIN-only — you will need it in Step 11.

---

## Step 9 — Rotate the `nfc_maker` password

The seed file contains a hardcoded default password for the `nfc_maker` account,
and that password has additionally been passed around in plain text during
development. Treat it as compromised and change it.

Which action you take depends on whether the account already exists.

If the account has **not** been created yet, create it now with a password you
choose. The seed reads `NFC_MAKER_PASSWORD` from the environment and only falls
back to the hardcoded default when that is unset:

```bash
cd /root/Restaurant-system/apps/api
NFC_MAKER_PASSWORD='<a-new-strong-password>' npx tsx prisma/seed.ts
```

If the account **already exists**, re-running the seed will not help — it
deliberately skips password changes for existing accounts, so that a routine
re-seed can never clobber a password someone changed in production. Change it
through the interface instead: sign in as `CHIEF_ADMIN` at
`https://admin.v-menu.uz`, open Users, find `nfc_maker`, and edit its
credentials.

Either way, confirm afterwards that the old password no longer works by
attempting to sign in with it at `https://v-connect.uz/login`.

---

## Step 10 — Create performer and host accounts

There is no seeded performer or host, and there should not be — unlike
`nfc_maker`, these are real people's accounts, and a default one would be a
permanently open door.

Three roles can create them. A `CHIEF_ADMIN` does it from `admin.v-menu.uz` under
the Users tab; an `OWNER` from `cabinet.v-menu.uz`; a restaurant `ADMIN` from
`banquet.v-menu.uz/<slug>` at `/admin/users`. A `CATERING_ADMIN` deliberately
cannot, and that restriction is enforced on the server rather than by hiding the
option.

Choose the role **Performer** or **Host**, set a username and password, and
save. The two are separate roles and appear in separate blocks on the Additional
Services page, but they get the identical workspace at `performer.v-menu.uz` —
profile, calendar, booking inbox — so there is nothing extra to set up for a
host. The one difference the host will notice is that their booking requests
carry an event programme, and that a programme field appears on their calendar
entries.

The account will show no restaurant, and that is correct. Neither is staff of the
venue that happened to sign them up — they are platform-wide and bookable from
any restaurant's Additional Services page. The server forces `restaurantId` to
null for both roles no matter who creates them, including when a restaurant ADMIN
does it, so you cannot get this wrong from the interface.

When you hand over the credentials, tell them to sign in at
**`https://v-menu.uz/login`** and not at `performer.v-menu.uz`. Sign-in happens
on the root domain for every role in the system; the login page then forwards
them to their own host with the session attached.

---

## Step 11 — Set the studio contact details

These fill the attribution block at the foot of published pages, and they are
blank until somebody sets them.

For **v-connect**, sign in to the manager portal at `https://manager.v-menu.uz`
and fill in the contacts section. These appear on published NFC plaques.

For **v-invite**, sign in at `https://v-invite.uz` as the SYSTEM_ADMIN account
from Step 8, open **Profile**, and fill in the platform contact card. That card
is only rendered for a SYSTEM_ADMIN, and the server rejects the write from anyone
else, so this genuinely has to be that account. These details appear under the
"developed with love" credit on every published invitation.

---

## Step 12 — Verify end to end

Work through these in order; each one depends on the steps before it.

**Module permissions.** Turn Banquets off for a test restaurant and confirm its
ADMIN is refused at login with a clear message rather than a generic failure.
Turn it back on and confirm they can sign in again. Turn Food service off and
confirm `v-menu.uz/<slug>` stops resolving to that restaurant's site. If you have
an OWNER account, confirm that saving their own restaurant does not let them
enable a module for themselves.

**Additional Services routing.** With Banquets off for a restaurant, visit
`banquet.v-menu.uz/<slug>` and confirm you get the Additional Services page
rather than a login screen you could never get past. Then turn Banquets on and
Additional services on, confirm an event on the tablet Summary page, and check
that the prominent Additional Services button appears on the confirmation screen.
Turn Additional services off and confirm the button disappears.

**Invitation orders.** Submit the invitations form with several photos attached.
Confirm it appears on the v-invite Notifications tab with an unread badge, that
the photos are all visible and open full size, and that marking read and deleting
both work.

**Performers.** Follow the full walkthrough in
[SETUP-PERFORMER.md](SETUP-PERFORMER.md) § Step 6. The assertion that actually
matters is the last one: after the performer accepts a booking request, they must
read **Busy** for that date in the guest-facing performers list. That is what
proves the loop closed, because availability is defined as "has a calendar entry
that day" and accepting a booking is what creates the entry.

**Hosts.** Repeat that same walkthrough with a Host account, and check the three
things that are specific to hosts. First, the Additional Services page shows a
**Hosts** block below Performers, listing hosts only — no performer may appear in
it and no host in the performers block. Second, the booking form will not submit
without an event programme; clear the field and confirm the button stays
disabled, then submit through the API without one and confirm it is refused
server-side rather than only in the browser. Third, accept the request as the
host and confirm the programme is already filled in on the resulting calendar
entry, and that editing it there saves.

**No regressions.** Sign in once as each pre-existing role — CHIEF_ADMIN,
MANAGER, OWNER, RESTAURANT_MANAGER, CATERING_ADMIN and a restaurant ADMIN — and
confirm each still lands on the host it always did.

---

## Nginx configuration

### How traffic actually flows here

This is worth understanding before you copy any config, because the existing
per-host blocks are misleading.

`apps/web/.env` sets `VITE_API_URL="https://api.v-menu.uz/api"` — an **absolute
origin**, baked into the JavaScript bundle at build time. Every API call from
every host therefore goes to `api.v-menu.uz`, cross-origin, regardless of which
hostname served the page. Uploads follow the same path: `getPhotoUrl()` strips
the trailing `/api` from that value and prefixes it to every stored
`/uploads/...` path, so images and videos are fetched from
`https://api.v-menu.uz/uploads/...` too.

The practical consequences:

Every host that serves the SPA needs **nothing but** a document root and an
SPA fallback. It does not need an `/api/` proxy, and it does not need an
`/uploads/` alias. If your older blocks contain them, they are dead config —
harmless, but they will mislead you when debugging, exactly as they misled the
first draft of this document.

There is exactly **one** block that proxies to the Node process on port 4000 and
serves the uploads directory: `api.v-menu.uz`. Anything to do with request size
limits, upload timeouts or CORS headers belongs there and nowhere else.

The API already sends permissive CORS (`cors({ origin: true })`) and sets
`Cross-Origin-Resource-Policy: cross-origin` on `/uploads`, which is what makes
this cross-origin arrangement work without per-host configuration.

### Block 1 — the new host, `performer.v-menu.uz`

Create `/etc/nginx/sites-available/performer.v-menu.uz`:

```nginx
server {
    listen 80;
    server_name performer.v-menu.uz;

    root /var/www/restaurant;
    index index.html;

    # /profile, /calendar, /bookings and /devices are client-side routes. Without
    # this, reloading the page on any of them returns a 404 from nginx, because
    # no such file exists on disk.
    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

That is the entire block. It is deliberately identical in shape to
`rmanager.v-menu.uz`, because the performer workspace has the same needs: no path
slug (a performer is identified by their token, not a restaurant), no API proxy,
no uploads.

Enable it and reload:

```bash
ln -s /etc/nginx/sites-available/performer.v-menu.uz /etc/nginx/sites-enabled/
nginx -t
systemctl reload nginx
```

`nginx -t` must report both `syntax is ok` and `test is successful`. Never reload
on a failed test — a broken config takes down every host on the server, not just
the one you were editing.

Smoke-test it over plain HTTP before certbot exists for this name:

```bash
curl -sI http://performer.v-menu.uz/ | head -1      # expect 200
```

### Block 2 — the change you would not guess: `api.v-menu.uz`

**This is the one that matters for performers, and it is not on the performer
host.**

Performers upload video showreels. The API accepts up to 60 MB per file. Nginx's
default `client_max_body_size` is **1 MB**, and nginx rejects an oversized request
itself — the request never reaches Express, nothing appears in the API log, and
the browser receives a bare `413`. Photos, being small, keep working perfectly.
The result looks like "video upload is broken" rather than a proxy limit.

First check whether a limit is already set globally, in which case you may not
need to change anything:

```bash
grep -rn client_max_body_size /etc/nginx/
```

If that prints nothing, or prints a value below 64M, edit your `api.v-menu.uz`
server block so it looks like this:

```nginx
server {
    listen 80;
    server_name api.v-menu.uz;

    # Uploads are large: performer showreels are capped at 60 MB server-side.
    # Nginx defaults to 1 MB and would reject them with a bare 413 before the
    # API ever sees the request.
    client_max_body_size 64M;

    location / {
        proxy_pass http://localhost:4000/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # A 60 MB upload over a slow connection takes a while; the default 60s
        # would cut it off mid-transfer.
        proxy_read_timeout 300s;
        proxy_send_timeout 300s;
        proxy_request_buffering off;
    }

    location /uploads/ {
        alias /root/Restaurant-system/apps/api/uploads/;
        add_header Cross-Origin-Resource-Policy cross-origin;
        add_header Access-Control-Allow-Origin *;
        expires 1y;
    }
}
```

Serving `/uploads/` directly from disk rather than proxying it to Node is worth
keeping — it means large media never occupies an API worker.

`proxy_request_buffering off` streams the upload straight through instead of
spooling the whole file to a temp directory before forwarding it. On a 60 MB
video that is the difference between a snappy upload and a long stall with no
progress.

Reload and confirm:

```bash
nginx -t && systemctl reload nginx
curl -sI https://api.v-menu.uz/api/health | head -1
```

If your API is not currently on its own hostname and is instead proxied per-host,
then `VITE_API_URL` in `apps/web/.env` does not match your deployment. In that
case put `client_max_body_size 64M;` in the `/api/` location of whichever block
is actually serving the API, and tell me — the routing documentation and this
guide both assume the `api.v-menu.uz` arrangement that the env file describes.

### Block 3 — v-connect hosts, if not already present

Two blocks, both plain SPA hosts for the same reason as above:

```nginx
server {
    listen 80;
    server_name v-connect.uz www.v-connect.uz;

    root /var/www/restaurant;
    index index.html;

    # Serves both /login and the published plaques at /<slug>.
    location / {
        try_files $uri $uri/ /index.html;
    }
}

server {
    listen 80;
    server_name nfc.v-connect.uz;

    root /var/www/restaurant;
    index index.html;

    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

### Checking the whole set

The full list of hostnames this system serves, all from the same
`/var/www/restaurant` build: the root `v-menu.uz` (login, tablet, and path-based
catering sites), `admin`, `manager`, `cabinet`, `rmanager`, `performer`,
`banquet`, `food-admin` and `event` on `v-menu.uz`; `api.v-menu.uz` for the API
and uploads; `v-invite.uz`; and `v-connect.uz` with `nfc.v-connect.uz`.

To see what you currently have configured:

```bash
grep -rh server_name /etc/nginx/sites-enabled/ | tr -s ' ' | sort -u
```

---

## Decisions still open

None of these block the deploy, but they are unresolved and I would rather they
were your choice than my silence.

The public invitation and performer-booking endpoints have **no rate limiting**.
Both are unauthenticated out of necessity — a restaurant's guest has no account —
so both are open to spam. The realistic options are a per-IP rate limit in nginx,
a captcha on the forms, or requiring the request to carry a valid restaurant
slug. This is the only item here I would consider pre-launch.

A restaurant ADMIN can **create** a performer but cannot **delete** one. That
asymmetry is deliberate, since a performer is a platform-wide account and one
venue's admin removing someone other venues book would be worse, but say the word
if you want it symmetrical.

Plaque design templates are **owner-private** to the NFC maker who created them,
rather than shared across all makers.

~~`apps/web/tsconfig.json` has no `"noEmit": true`~~ — **fixed** while building the
food-service site. `"noEmit": true` is set and the 163 emitted `.js` shadows under
`apps/web/src/` were deleted. Nothing under `src/` was hand-written JavaScript; each
had a `.ts`/`.tsx` sibling.


---

## 13. Food-service site — `test.v-menu.uz`

The catering-site overhaul (Phase 1: redesign + cart, ordering not yet built).
**No database migration** — the only backend change is additive: `GET
/api/public/restaurant` now accepts `?slug=` as well as `?restaurantId=`, and
returns the contact/branding fields alongside the theme it already returned.

Three infrastructure steps, in this order:

**DNS.** One A record, `test` on `v-menu.uz`, pointing at the same server as the
rest. No wildcard — the .uz registrar rejects them. The SOA `minimum` is 86400s,
so a cached NXDOMAIN can persist a full day: create the record *before* you first
try the host, not after.

**Nginx.** One block. It needs no `/api` proxy and no `/uploads` alias, because
`VITE_API_URL` is an absolute origin baked into the bundle and `getPhotoUrl()`
derives `/uploads` from it — same reasoning as the v-connect hosts:

```nginx
server {
    listen 80;
    server_name test.v-menu.uz;

    root /var/www/restaurant;
    index index.html;

    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

Then `ln -s`, `nginx -t`, `systemctl reload nginx`.

**TLS.** Reissue the v-menu certificate with **every name it already carries plus
`-d test.v-menu.uz`**. Certbot replaces the SAN list, it does not append — drop a
name from the command and you drop it from the cert.

Afterwards, `./deploy.sh` as normal. One SPA build serves every host, so there is
nothing host-specific to deploy. The service worker cache was bumped to
`vmenu-v5`, so returning visitors pick up the new shell rather than a stale one.

**Verify:** `test.v-menu.uz/<slug>` shows the new dark site with a cart, and
`v-menu.uz/<slug>` is unchanged. If the second is not true, stop — the two are
meant to be completely independent.


---

## 14. Stage 2 — ordering (guest → waiter)

**Two new migrations**, on top of everything already listed above:

| Migration | What |
|---|---|
| `20260803100000_admin_role_catering_employee` | `ALTER TYPE "AdminRole" ADD VALUE 'CATERING_EMPLOYEE'` — alone, because Postgres will not let a new enum value be *used* in the transaction that adds it |
| `20260803100100_orders` | `Order` + `OrderItem`, their indexes, and the **partial unique index** on `(restaurantId, code) WHERE status IN ('PENDING','OPEN')` |

Nothing drops. `./deploy.sh` applies both.

**Verify the partial index landed** — it is the guard against two guests holding
the same code, and it is the one thing here Prisma cannot express, so it is worth
confirming rather than assuming:

```bash
docker compose exec -T postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  -c "\d+ \"Order\"" | grep -i 'Order_open_code_key'
```

Expect a line containing `UNIQUE`, `(restaurantId, code)` and `WHERE status`.

### After deploying

**Create Food Employee accounts.** In the restaurant's admin → Users, the
**Food Employee** role (`CATERING_EMPLOYEE`) is now offered alongside Food Admin.
They sign in at `v-menu.uz/login` and are redirected to
`food-admin.v-menu.uz/<slug>`, landing on Orders. **No new host, DNS record or
certificate is needed** — they share the existing food-admin host.

This is a **different role from the banquet `EMPLOYEE`**, which is unchanged and
still belongs to `moduleBanquet`. Do not swap one for the other when creating
accounts — the names are similar and the products are not.

**`moduleCatering` gates them** exactly as it gates Food Admin, on login *and* on
refresh. Revoking the module ends the session within the 15-minute access-token
window.

### End-to-end check

1. On `test.v-menu.uz/<slug>`, add dishes → checkout → a three-character code appears.
2. The cart button and every dish stepper vanish; the menu stays browsable.
3. As a Food Employee on `food-admin.v-menu.uz/<slug>`, enter that code + a table number → the order appears with its dishes and comment.
4. Back on the guest device (within ~10s), the code screen becomes "Order accepted" with a **Call waiter** button.
5. Press it → their Orders tab badges within ~5s and the card turns amber. "On my way" clears it.
6. Amend the order (add a dish, edit the comment) → the guest's device reflects it on its next poll.
7. Close the order → the guest's device unlocks and the cart works again.

### Known limits

The rate limiter is **in-memory**, so it is per-process. The API runs as a single
pm2 process today; scaling to more would need a shared store.

**Closed orders are retained for one year**, then purged by a sweep that runs 5
minutes after API start and every 24h thereafter. Nothing to schedule — no cron
entry, no systemd timer, and no annual job that a deploy would silently reset.
`OrderItem` rows cascade with their order. `RETENTION_MS` in
`apps/api/src/modules/order/order.retention.ts` is the single knob if you want a
different period.

The sweep logs only when it actually removes something —
`[orders] retention sweep removed N order(s) closed over a year ago` — so
`pm2 logs restaurant-api` staying quiet is the expected state for the first year.

**Statistics** (`/stats`) read only CLOSED orders, so the page is empty until
orders are closed rather than merely placed. A Food Admin sees the whole
restaurant and a per-employee comparison; a Food Employee sees only their own.


---

## 15. v-invite — promotional site moved, template pricing added

**One migration**, `20260805100000_invite_template_pricing`: two nullable columns
(`tier`, `priceCents`) on `InviteTemplateOverride`. Nothing drops, nothing is
backfilled, and no existing row changes meaning.

### The routing change is user-visible

`v-invite.uz` now opens the **sign-in page**. The promotional site moved to
`v-invite.uz/main`. Anyone with the bare domain bookmarked lands on sign-in
rather than the marketing page — intended, but worth knowing before the first
support question.

`main` and `pricing` are now **reserved slugs**, so no invitation can be
published at either. If a project already holds one it would be shadowed by the
static route, so check before deploying:

```bash
docker compose exec -T postgres sh -c \
  'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT id, name, slug FROM \"InviteProject\" WHERE slug IN ('"'"'main'"'"', '"'"'pricing'"'"');"'
```

Expect zero rows. If one comes back, rename it before deploying — it will
otherwise become unreachable.

The promotional site also **no longer offers sign-in or sign-up**. Existing users
still sign in at `v-invite.uz` (the root is now the login page); there is simply
no link to it from the marketing pages.

### After deploying

A SYSTEM_ADMIN gets a new **Settings** tab (`/settings`) listing every built-in
template with a tier (Standard / Premium / Luxury) and a price. Prices are typed
in so'm and stored in tiyin. Leaving a price empty means "not on sale yet", which
is deliberately different from a price of zero.

Nothing on the promotional site reads these yet — that is the next step. Setting
them now is safe and changes nothing a visitor sees.

---

## 16 · Promotional site shows real invitations (`20260809100000_promo_showcase_works`)

**One migration**, on `InvitePromoShowcase`: adds `workSlugs` + `coverSlugs`,
drops `coverIds` + `orderIds`.

The dropped columns held **template ids**, which cannot be turned into invitation
slugs — there is no invitation they could point at. Nothing is lost that could
have been kept: the ordering and cover choices simply have to be made again
against real invitations.

### Right after deploying, the promo site looks unchanged

That is deliberate, not a failed deploy. With no invitations chosen,
`/api/vinvite/promo-works` returns nothing and the landing page falls back to
showing the built-in templates — exactly what it showed before. The section
subtitle is the only visible difference.

### To switch it over

1. Sign in as the SYSTEM_ADMIN at `v-invite.uz` and **publish** the invitations
   you want on the marketing site (only published ones can be showcased, and
   only ones belonging to that account).
2. Go to **Templates → Promotional site**. Under "Our work", add each one, order
   them with ↑↓, and star up to two for the cover.
3. Save. The landing page picks it up without a reload.

Unpublishing or deleting an invitation later removes it from the marketing site
on its own — there is nothing to remember to clean up here.

### Also in this change

- The **price list** section of the same card replaces the old per-template
  show/hide list. `hiddenIds` carried over unchanged, so anything previously
  hidden stays hidden.
- **`/pricing` is now where a design is chosen**: every row previews live (👁)
  and can be selected. The "our work" gallery no longer offers "select" — it is
  showing a customer's finished invitation, which is not on sale.
- Copy: "Ready in minutes" and "5 minutes to launch" are gone from the cover and
  from Why us; the guest-responses tile now describes the **Telegram bot** that
  forwards RSVPs, which is what the product actually does
  (`InviteTelegramLink` / `InviteProject.telegramCode`).

---

## 17. `deploy.sh` now runs the unit tests

`npm test` (vitest, ~15 s, both the API and web projects) runs as part of every
deploy. Nothing to do differently — but two things are worth knowing before the
next release.

**Where it sits, and why.** After `prisma generate`, because the API suite
imports `@prisma/client` for its enums; before `prisma migrate deploy`, which is
the first step of the script that changes something we cannot take back. A
failing test costs a deploy. The same failure one step later would cost a
restore.

**It needs dev dependencies.** vitest is a root devDependency, so a server
running `npm install` with `NODE_ENV=production`, or one that has ever been
installed with `--omit=dev`, will not have it. The script stops with an
explanation rather than skipping quietly; the fix is:

```
npm install --include=dev
```

**Emergency escape hatch:**

```
SKIP_TESTS=1 ./deploy.sh
```

For getting the previous release back up during an incident — it prints a loud
banner saying the code is unverified. Not for getting a red build out.

---

## 18. If the deploy stops at "DATABASE_URL … is not a postgresql:// URL"

That check runs **before** the migrations, the build and the tests, so nothing
was touched and nothing needs undoing. It reads `apps/api/.env` on the server —
a gitignored file, so a `git pull` never changes it and a fresh checkout has no
copy of it at all.

The message now prints what it actually found (with the password masked) and
names the likely cause. To look yourself:

```
grep -n DATABASE_URL apps/api/.env
```

| What you see | What happened |
|---|---|
| `file:./dev.db` | The checkout is carrying a **development** `.env`. Restore the server's own file. |
| line starts with `#` | Commented out. |
| no line at all | Wrong `.env`, or the file was recreated from `.env.example`. |
| empty after `=` | The value was cleared. |

The parser accepts `export` prefixes, leading whitespace, single or double
quotes, CRLF endings and the `postgres://` scheme as well as `postgresql://` —
so a rejection now means the value is genuinely wrong, not merely formatted
unusually.

---

## 19. `apps/api/.env` and `apps/web/.env` are no longer tracked in git

**This is the cause of the `DATABASE_URL … is not a postgresql:// URL` failure in
§18, and it needs one manual step on the server before the next deploy.**

Both files were committed to the repository, holding development values —
`DATABASE_URL="file:./dev.db"` and a placeholder `JWT_SECRET`. The server's real
configuration was therefore a *locally modified tracked file*, one `git reset
--hard`, `git checkout .`, `git stash` or fresh clone away from being replaced
by the repo's dev copy. That is what happened.

### Fix the server first

The running API still holds the correct configuration **in memory**. Do not
restart pm2 and do not re-run `deploy.sh` until `.env` is repaired — see the
warning below for why.

1. Recover the real values from the running process:
   ```
   pm2 env $(pm2 id restaurant-api | tr -d '[] ') | grep -E 'DATABASE_URL|JWT_SECRET'
   ```
   (This prints secrets to the terminal — do not paste the output anywhere.)
2. Write them back into `apps/api/.env`, along with everything else the API
   needs (see `apps/api/.env.example`).
3. Confirm before deploying:
   ```
   grep -n DATABASE_URL apps/api/.env      # must be postgresql:// or postgres://
   ```

If the values cannot be recovered from the process:

- **`DATABASE_URL`** — rebuild it from the Postgres container's credentials,
  which come from the `.env` next to `docker-compose.yml` (`POSTGRES_USER`,
  `POSTGRES_PASSWORD`, `POSTGRES_DB`, defaulting to `vmenu`/`vmenu`/`vmenu`):
  `postgresql://<user>:<password>@localhost:5432/<db>`
- **`JWT_SECRET`** — if it is genuinely lost, generate a new one
  (`openssl rand -base64 48`). Everyone is signed out and has to log in again;
  nothing else breaks.

### Why not to restart first

Starting the API with the dev `.env` does two things, and the second is silent:

- `schema.prisma` is `provider = "postgresql"` while the URL says
  `file:./dev.db`, so the API cannot connect — the site goes down.
- The placeholder `JWT_SECRET` is 42 characters, so it **passes** the `min(32)`
  validation in `config/env.ts` and the API starts happily signing tokens with a
  secret published in this repository. Anyone could forge an admin token, and
  nothing in the logs would say so.

Nothing was leaked by the old tracking itself: every committed version of these
files contained placeholders, never production values.

### What changed in the repo

- `.gitignore` now covers `apps/api/.env` and `apps/web/.env`; the
  `.env.example` files stay committed.
- `deploy.sh` copies both files aside before `git merge` and puts them back
  afterwards. It also discards the local modification first — while the file is
  still tracked *and* modified, `merge --ff-only` refuses outright, so the very
  commit that untracks it could not otherwise be pulled. If a checkout ever
  overwrites one again, the server's copy wins and the script says so.

---

## 20. Bringing the Telegram bots back

`git stash` on the server restored the repository's copy of `apps/api/.env`
(§19) and took **both bot tokens** with it. Nothing failed loudly, because
`registerWebhook()` runs once on boot and returns without a word when the token,
the webhook secret or the public URL is missing — the API starts, the logs look
normal, and the bots never receive another message.

Restore these to `apps/api/.env`, then restart the API:

| Key | What it does |
|---|---|
| `TELEGRAM_BOT_TOKEN` | The main bot — forwards flyer form submissions. |
| `TELEGRAM_WEBHOOK_SECRET` | Guards the public webhook path; also sent as Telegram's `secret_token`. |
| `TELEGRAM_PUBLIC_URL` | Where Telegram POSTs updates, e.g. `https://event.v-menu.uz`. |
| `TELEGRAM_INVITE_BOT_TOKEN` | Optional second bot for invitation RSVPs. Without it, the main bot serves both. |
| `TELEGRAM_BOT_USERNAME`, `TELEGRAM_INVITE_BOT_USERNAME` | Only for building `t.me` deep links; fetched via `getMe` when omitted. |

If the tokens are gone, reissue them from **@BotFather** (`/mytoken`). The
webhook secret is ours — any long random string, as long as it matches what is
registered; `openssl rand -hex 24` will do.

Webhook registration happens **on boot**, so the tokens only take effect after
`pm2 restart restaurant-api` (which `deploy.sh` does at the end). Confirm with:

```
pm2 logs restaurant-api --lines 50 | grep telegram
# → [telegram] main webhook registered at https://event.v-menu.uz/api/telegram/webhook/…
```

No line means the registration was skipped — one of the three above is still
missing.

### This cannot happen quietly again

`apps/api/src/config/envFile.test.ts` reads the real `.env` as part of the test
suite, and `deploy.sh` runs the suite with `VMENU_DEPLOY=1` **before** the
migrations and the pm2 restart. On a deploy it refuses:

- the SQLite development URL, or any non-postgres one;
- any value still carrying an example from `.env.example`;
- a missing key that `.env.example` marks `# required` — which now includes the
  three Telegram variables;
- a bot token with no webhook secret or no public URL (a half-configured bot,
  which is the silent-failure shape);
- `KEY: value` lines (pm2's display format), duplicate keys, and a `JWT_SECRET`
  too short for `env.ts`.

Problems are reported by **key name only** — no value ever reaches the output.

If you deliberately stop using the bots, remove their `# required` markers from
`apps/api/.env.example`. That is a commit somebody can read, rather than a
deploy that fails.

---

## 21. The app shell must not be cached (tab title / stale release)

**Symptom:** a visitor lands on a page showing the *previous* release — old tab
title, old bundle — and only a manual refresh fixes it. Seen after the tab-title
change, where `index.html` still carried `<title>Banquet Admin</title>`.

`index.html` is the only file in `dist/` **without** a content hash in its name.
Every asset beside it is immutable and safe to cache forever; the shell is the
opposite and must be revalidated on every visit, because it is what names the
current bundle.

Two layers were fixed in the repo:

- `apps/web/public/sw.js` — `CACHE` bumped to **`vmenu-v6`** (the `activate`
  handler deletes every other cache, which is what actually evicts the previous
  precached `index.html`), and navigations now fetch with `cache: 'reload'`,
  bypassing the browser's own HTTP cache for the shell.
- The title is applied in `main.tsx` **before the first render**, so it never
  depends on an effect that runs after the first paint, and an inline script in
  `index.html` names v-connect and v-invite before the bundle has even parsed.

**Caches are per ORIGIN.** `v-connect.uz`, `v-invite.uz` and `v-menu.uz` each
have their own service-worker registration and their own HTTP cache, so a hard
refresh on one does nothing for the others. After a shell change, every origin
needs one — which is the argument for fixing the nginx headers below rather than
chasing it by hand.

**The remaining layer is nginx**, and it is not in this repo. Each server block
serving the SPA needs the shell excluded from caching while the hashed assets
keep their long cache:

```nginx
location = /index.html {
    add_header Cache-Control "no-cache, must-revalidate";
}
location = /sw.js {
    add_header Cache-Control "no-cache";
}
location /assets/ {
    add_header Cache-Control "public, max-age=31536000, immutable";
}
location / { try_files $uri $uri/ /index.html; }
```

`no-cache` does **not** mean "do not store" — the browser still keeps the file
and revalidates it, so a 304 costs nothing. Apply it to every SPA host block:
`v-menu.uz`, `banquet.`, `food-admin.`, `test.`, `admin.`, `cabinet.`,
`manager.`, `rmanager.`, `performer.`, `event.`, `v-invite.uz`, `v-connect.uz`,
`nfc.v-connect.uz`.

Verify after a deploy:

```
curl -sI https://v-menu.uz/ | grep -i cache-control
curl -s  https://v-menu.uz/ | grep -o '<title>.*</title>'
```

---

## 22. New rich template — `wedding-chateau` ("Château Gates")

A wedding design built around a **film**: the hero is a video of the estate
gates opening. Registered in `RICH_TEMPLATES`, so it appears in the v-invite
template chooser and on `/pricing` as soon as this is deployed.

**It ships ~10 MB of new static assets** in `apps/web/public/chateau/` — ten
JPEGs (~3.6 MB total, re-encoded from the 10 MB PNGs they arrived as) and
`film.mp4` (6.5 MB). Vite copies `public/` into `dist/` and `deploy.sh` copies
`dist/` to `/var/www/restaurant`, so **no new deploy step is needed** — but the
copy is that much bigger, and the first deploy after this will show it.

Worth doing at the same time:

- **Give it a tier and a price** on `v-invite.uz/settings` (SYSTEM_ADMIN). A
  template with neither set simply does not appear on the `/pricing` list —
  `groupByTier` puts it in `unassigned` rather than dropping it, but nobody can
  buy what is not listed.
- **Check `film.mp4` is served with a long cache header** by the nginx `/`
  block. It is content-static but its name is not hashed, so it will be
  re-fetched on every visit if it lands under the `no-cache` rule added for
  `index.html` in §21. Only `= /index.html` and `= /sw.js` should be no-cache.

---

## 23. New rich template — `wedding-paris` ("An Afternoon in Paris")

The château's city sibling, and the second design built around a **film**: the
hero is a video of French doors opening onto Paris. Registered in
`RICH_TEMPLATES`, so it appears in the template chooser, in the landing
catalog and on `/pricing` as soon as this is deployed.

**It ships ~12 MB of new static assets** in `apps/web/public/paris/` — thirteen
JPEGs (4.2 MB total, re-encoded from the 10 MB PNGs they arrived as) and
`film.mp4` (7.2 MB). As with §22 this needs **no new deploy step**: Vite copies
`public/` into `dist/` and `deploy.sh` copies `dist/` to `/var/www/restaurant`.
The two film-based templates now account for ~22 MB of that copy between them.

Same two follow-ups as the château:

- **Give it a tier and a price** on `v-invite.uz/settings` (SYSTEM_ADMIN).
  Unpriced, it reads as "on request" in the catalog and falls into `unassigned`
  on the price list — visible, but not orderable.
- **Confirm `/paris/film.mp4` is not caught by the `no-cache` rule** from §21.
  Only `= /index.html` and `= /sw.js` should be no-cache; an unhashed 7 MB video
  re-fetched on every visit is the one mistake worth checking for here.

---

## 24. Two more rich templates — `wedding-samarkand`, `wedding-stillvatn`

Both registered in `RICH_TEMPLATES`, so they appear in the chooser, in the
landing catalog and on `/pricing` as soon as this is deployed.

**Static assets: ~11 MB more.** `apps/web/public/samarkand/` holds thirteen
JPEGs (3.5 MB, re-encoded from 10 MB PNGs) and `film.mp4` (5.2 MB);
`apps/web/public/stillvatn/` holds thirteen JPEGs (2.4 MB) and **no video** —
that design opens on a photograph by intent. No new deploy step is needed
(Vite copies `public/` into `dist/`, `deploy.sh` copies `dist/` to
`/var/www/restaurant`), but the running total for bundled template artwork is
now roughly **33 MB** across four designs. If that copy ever becomes the slow
part of a deploy, these directories are why.

Two follow-ups, the same as §22 and §23:

- **Give each a tier and a price** on `v-invite.uz/settings` (SYSTEM_ADMIN).
  Unpriced, they read as "on request" in the catalog and land in `unassigned`
  on the price list — visible, but not orderable.
- **Confirm `/samarkand/film.mp4` is not caught by the `no-cache` rule** from
  §21. Only `= /index.html` and `= /sw.js` should be no-cache; with two
  unhashed films now shipping, a mistake here re-downloads 12 MB per visit.

Also worth knowing: `index.html` now loads **Amiri** and **La Belle Aurore** in
addition to the existing families — the catalog sets each template's name in
that design's own face, and those two were previously loaded only inside the
iframes.

## 25. Banquet rebrand — palette + motion

**No migration, no server change, no nginx change.** This is a frontend-only
release: `./deploy.sh` is sufficient. What follows is what to look at afterwards,
and the one thing that can go wrong.

### The one thing that can go wrong: a stale app shell

The whole release is CSS and bundle content. Returning visitors are served the
old shell from two caches:

1. **The service worker.** `apps/web/public/sw.js` has been bumped
   `vmenu-v6` → `vmenu-v7`. The activate handler deletes every cache that is not
   the current one, so the bump is what evicts the old `/index.html`. Nothing to
   do — but if a tester reports "the colours did not change", this is the first
   thing to check (DevTools → Application → Service Workers → the active cache
   name should read `vmenu-v7`).
2. **The browser's HTTP cache**, which is what §21 is about. If the `no-cache`
   headers on `= /index.html` and `= /sw.js` were never added, a returning
   visitor can hold the old `index.html` — and therefore the old CSS hash — for
   as long as the default `expires` allows. **§21 is a prerequisite for this
   release being visible.** Do it first if it is still outstanding.

### What changed

- **Colours are now tokens.** Each product declares its palette once (see the
  "Brand palettes" section in `CLAUDE.md`). The banquet gold moved from
  `#c9a42c` to `#d8b45f` and the background from `#0f172a` to `#0b1120`. This
  touched ~87 files, but almost every edit is a literal becoming a `var()`.
- **The tablet now defaults to the banquet palette** instead of its own
  gold-on-green. **A restaurant that has saved a tablet accent/background keeps
  it** — those never reach the fallback. Only restaurants that never themed the
  tablet will see a change, and it is the intended one.
- **One scope is excluded**, by re-declaring the tokens rather than by avoiding
  them: `.cadm-theme` (Catering Admin + Food Employee, which stay monochrome).
- **v-invite and v-connect** got the same treatment under their own prefixes.
  One genuine defect was fixed on the way: v-invite's dark theme put white text
  on a light-blue accent at ~2.5:1. There is now an ink token that flips with
  the theme.
- **Motion**: drifting background light, a route-change entrance, button sheen,
  card lift, table-row accent bar, nav underline, staggered card grids. All
  transform/opacity, all behind `prefers-reduced-motion`.

### After deploying, spot-check

1. `banquet.v-menu.uz/<slug>` — new gold, background light drifts slowly,
   switching tabs fades the page in, nav underline follows the active tab.
2. `cabinet.v-menu.uz` (OWNER) — **in scope**, same treatment as the rest.
3. `food-admin.v-menu.uz/<slug>` — **still monochrome**, no gold anywhere.
4. `/tablet` on a restaurant that has **never** set tablet colours → new
   palette. On one that **has** → exactly its own colours, unchanged. Both cases
   matter; the second is the one a customer would complain about.
5. `v-invite.uz` in **both** light and dark (the theme toggle) — check a primary
   button's label is readable in dark, which is the case that was broken.
6. `v-connect.uz/login` and `nfc.v-connect.uz` — warmer beige, bronze accent.
7. Anything with `prefers-reduced-motion: reduce` set (macOS: Reduce Motion;
   Windows: Show animations off) — everything static, nothing half-faded.

`palette.test.ts` guards the legibility of all of this and runs in `npm test`,
which `deploy.sh` already executes.


## 26. Banquet rebrand, part two — the surface treatment

Still frontend-only; `./deploy.sh` is sufficient and §25's cache note applies
unchanged (the service worker is already at `vmenu-v7` from that release — do
**not** bump it again if §25 has not yet shipped, it is the same shell).

### What changed on top of §25

§25 moved the colours into tokens and added micro-interactions. This redraws the
shared primitives themselves, which is what actually changes every page for
CHIEF_ADMIN, MANAGER, OWNER, ADMIN, RESTAURANT_MANAGER, EMPLOYEE, KITCHEN,
PERFORMER and HOST — **no page files were touched**, only `index.css` and the
five layouts. See the "banquet surface treatment" table in `CLAUDE.md` for the
per-primitive detail.

- **The OWNER cabinet is now in scope.** §25 excluded it via `.adm-legacy`; that
  class and its token block are gone. If the owner view was signed off as-is,
  this reverses that.
- **Tablet + Summary** were redrawn to match: layered background, lit cards,
  display-serif headings, and a slow gold sweep on the kiosk hero title.
- **Two kiosk bugs fixed on the way.** A full-screen overlay in `TabletMenuPage`
  was painted with a hardcoded pre-rebrand dark green, so it never matched the
  page and never followed a restaurant's saved theme; and the kiosk's gold
  gradients ended in a fixed `#b8941f`. Both now read `--rg-bg-dark` /
  `--rg-accent-deep`, the latter newly emitted by `tabletThemeVars()`.

### Spot-check, in addition to §25's list

1. A **themed** tablet (one with a saved `tabletAccentColor`) — the whole
   composition should be in that restaurant's colour now, including the page
   background wash and the gold gradients, not just the buttons. This is the
   check that would catch a `--rg-*` token the theme function forgot to emit
   (`palette.test.ts` guards it, but see it once).
2. The **course-replacement overlay** on the tablet (tap a dish → choose
   replacement) — it should sit on the restaurant's background, not on green.
3. Any page with a **table** (Events, Menu) — header band, zebra, hover bar. The
   header is intentionally *not* sticky; if you want it sticky later it needs
   `.adm-topbar`'s measured height as a `top` offset.
4. `food-admin.v-menu.uz/<slug>` — still flat, monochrome, sans-serif, no accent
   tick on section headings. This is `.cadm-theme` opting out of the new
   treatment as well as the new palette.
5. A long page in a **narrow window** — the `.adm-heading` tick and the new badge
   pill should not wrap oddly.

## 27. Additional Services desktop layout + performer profile redesign

Frontend-only again; `./deploy.sh` is sufficient, no migration, no new env var.
The §25 cache note still applies.

- **Additional Services** (`banquet.v-menu.uz/<slug>` without the banquet module,
  and the tablet's confirmed screen) now has a real desktop layout instead of a
  centred phone column. Check it at ≥1024px: hero horizontal, invitation form
  two-up, performers and hosts side by side. Then check it at 390px — this page
  is opened from a phone far more often than from a desktop, and that is the
  layout that must not have regressed.
- **Open a performer, then a host** on a desktop: the profile should take the
  full row, with photos/videos on the left and the booking form on the right.
  For a host, the programme field is still required (server-enforced).
- **The performer/host profile page** (`performer.v-menu.uz/profile`) is now a
  social-style profile. The name is an inline-editable heading — confirm it
  shows a field outline on hover and focus, or nobody will know it is editable.
- **The native "Обзор…" file button is gone** from these pages, replaced by
  styled "＋ Add" controls. Worth one keyboard pass: Tab should still reach each
  upload control and Space/Enter should open the picker (the real input is
  visually hidden, not removed).
- **Three new i18n keys** — `pf_hidden`, `pf_add`, `pf_gallery_empty` — added in
  en/ru/uz. `TranslationKey` derives from `resources.en` only, so a missing ru/uz
  string fails silently at runtime; all three were added together.
- **One more stale colour fixed**: the Additional Services background carried a
  hardcoded green blob (`rgba(60,110,50,…)`) from the kiosk's old palette, so it
  ignored the restaurant's theme. Both blobs are the accent now — check the page
  on a restaurant with a custom `tabletAccentColor`.

## 28. v-connect: plaque auto-save + bundle split

Frontend-only. **No service-worker bump** — `vmenu-v7` from §25 has not shipped
yet and this rides along with it. Asset filenames are content-hashed, so the new
chunks are fetched fresh regardless; only `/index.html` matters, and §21's
no-cache header is what makes that land.

### The bundle split is the headline

The entry chunk went from **736 kB to 207 kB gzip**. Five product roots
(`VInviteApp`, `PublicVInvitePage`, `NfcApp`, `FoodSiteApp`, `CateringSite`) are
now lazy-loaded — an NFC tap was downloading all twelve rich invitation
templates (~1.1 MB of inlined HTML) to render a plaque.

`dist/assets/` now holds several JS chunks instead of one. `deploy.sh` copies the
whole `dist/`, so nothing changes operationally — but if anything in nginx or a
CDN rule assumes a single bundle file, that assumption is now wrong.

**After deploying, hard-reload each host once** and confirm no chunk 404s in the
console: `v-invite.uz`, a published invitation, `nfc.v-connect.uz`,
`test.v-menu.uz/<slug>`, `v-menu.uz/<slug>`. A missing chunk shows as a blank
page, because the Suspense fallback is blank by design.

### Plaque editor

- Open an existing plaque and **change nothing**. It must NOT save. Previously
  the dirty check compared against a stale theme, so every open was "changed" —
  and with auto-save that is a pointless write on every visit.
- Change a block's colour and wait ~1 s → it saves by itself. Reload → the colour
  is there. This is the reported bug, and it had two causes: a cleared value was
  never transmitted (undefined keys are dropped by `JSON.stringify`), and an edit
  made during an in-flight save was marked saved without being sent.
- **Clear** a colour or remove the background image → reload → it stays cleared.
- Type an address already in use → it fails once and stops. It must not retry in
  a loop; editing the address lets it try again.
- Create a new plaque and type quickly through the name → exactly one plaque is
  created, not several.
- Publish/unpublish now just flips the flag and lets auto-save persist it; the
  old `setTimeout(…, 0)` race is gone.

### Not done

The banquet admin app (~40 pages) is still in the entry chunk. Splitting it is
the next lever if the public pages need to get smaller, but it touches routing
for every role and was out of scope here.

## 29. NFC builder: no Save button, per-block colour fix

Frontend-only, no migration, still riding the `vmenu-v7` bump from §25.

- **The Save button is gone** from `nfc.v-connect.uz/plaques/:id`. Auto-save
  (§28) is the only path now, so two backstops were added with it: the pending
  debounce is flushed when the tab is hidden or the editor unmounts, and a
  **Retry** button appears in the error row. Worth exercising once: make a save
  fail (type an address already in use), confirm it fails ONCE, then press Retry.
- **Per-block text colour now works on the solid-pill blocks** — button, Save
  contact, socials, menu header, RSVP submit, map button. They each hardcoded a
  colour over the one the block sets. A block with no explicit colour renders
  exactly as before, so no published flyer or plaque changes.
  - Check one on a **published** plaque, not only in the builder preview.
  - Setting a *dark* colour on one of these flips the pill to a light surface —
    that is deliberate, not a bug: it is what stops the block going blank.
- One new i18n key, `vc_retry`, in en/ru/uz.

### Load speed, re-measured

Measured with headless Chrome against a logging static server (hostnames mapped
with `--host-resolver-rules`), so these are transferred gzip bytes, not
estimates:

| Host | Transferred | Requests |
|---|---|---|
| `v-connect.uz/<slug>` (an NFC tap) | **316 kB** | 8 |
| `nfc.v-connect.uz` (the builder) | 322 kB | 9 |
| `test.v-menu.uz/<slug>` | 330 kB | 11 |
| `v-invite.uz` | 844 kB | 13 |

Before §28's split the plaque page pulled roughly 750 kB. Every host loads its
own chunks with no 404s — that was §28's open verification item and it is done.

**Where the remaining weight is:** 205 kB of the plaque's 316 kB is the entry
chunk, which is the banquet admin app (~40 pages across `RoleRoutes` and the
per-subdomain branches). Splitting it would roughly halve every public page
again. It is a contiguous move — everything from the manager-subdomain branch to
the end of `App.tsx` — but it changes routing for nine roles, so it is not
something to fold into an unrelated fix. Still open, and now the single biggest
item left.

## 30. Per-block element size (flyer builder + NFC maker)

Frontend-only, no migration. `elementScale` is a new key inside the existing
`blocks` JSON, so nothing schema-side changes and old designs are unaffected —
absent means 1, and a block at 1 renders byte-for-byte as before.

**What it is:** a second size slider in the block settings panel, next to the
existing font-size ones. It resizes everything in a block that is *not* text —
photos, videos, the gallery, icons, buttons, the map and save-contact pills, the
divider's gap. The text scales stay separate, so a photo can shrink without its
caption shrinking with it.

The slider's range depends on the block: media that already fills the column can
only shrink (30–100%), fixed-size elements go 50–160%. That is why the slider
looks different on an image than on a button — intended, not a bug.

**After deploying:**

1. Open a flyer and an NFC plaque, pick an image block, drag Element size down →
   the photo narrows and centres, the caption underneath does not move.
2. Same on a button / Save contact / socials block → the pill and its icon
   resize, the label keeps its size.
3. Publish and check the public page, not just the builder preview.
4. Open an existing published flyer that has never been touched → **unchanged**.
   That is the case that matters most; the tests cover it, but see it once.
5. The slider is absent on heading/text/html blocks. Expected.

One new i18n key, `bf_element_size`, in en/ru/uz.

The countdown and the menu item's number badge are deliberately excluded — both
are text-carrying chips, and scaling their container while leaving the text alone
breaks them at the low end of the range. `blockSize.test.ts` documents this.

---

## 31. Fix: some restaurants could not create a booking (**has a migration**)

**The bug.** Staff at certain restaurants got "Failed to create event. Please try
again" on the tablet's Summary screen no matter what they entered, and trying
again never worked.

**The cause.** `Event.eventNumber` is counted **per restaurant** —
`EventRepository.create` reads that restaurant's own highest number and adds one
— but the column carried a **global** `@unique`. Restaurant A booking its 40th
event owns the numbers 1–40 platform-wide, so restaurant B's 13th booking asked
for a number restaurant A already held, Postgres refused the insert, and the API
returned a plain 500. Because the number is recomputed from the same maximum
every time, the failure was permanent for that restaurant, not intermittent.

The client shows the generic message rather than a reason because it only
elaborates on Zod field errors; a unique violation arrives as a 500.

**The fix.**

- `migration 20260828100000_event_number_per_restaurant` drops
  `Event_eventNumber_key` and creates `Event_restaurantId_eventNumber_key`. The
  new constraint is strictly weaker than the one it replaces, so **no existing
  row can violate it** and the migration cannot fail on data.
- `EventRepository.create` now retries (5 attempts) when it loses the read/write
  race to a concurrent booking in the same restaurant — a real race that the old
  global constraint merely disguised as the same generic failure.

Nothing else in the codebase looked events up by `eventNumber` alone; every
query (including `invitation.repository.ts`) was already scoped by
`restaurantId`, which is why the global constraint was pure liability.

**After deploying:**

1. `prisma migrate deploy` runs it — confirm in the deploy output.
2. Sanity-check the index swap:
   `\d "Event"` in psql should show `Event_restaurantId_eventNumber_key` and
   **no** `Event_eventNumber_key`.
3. On a restaurant that was failing, take a booking through the tablet end to
   end → it succeeds, and the event number continues that restaurant's own
   sequence.
4. Two different restaurants may now both hold an event 13. That is correct —
   staff have always said "event 13" meaning their own.

---

## 32. Split excluded dish categories: banquets vs public catering (**has a migration**)

**What changed.** The Settings page had **one** list of switched-off dish
categories applied to every surface, so a restaurant hiding energy drinks from
its banquet packages also stripped them from its public catering menu. There
are now two independent lists, each with its own Save button.

`migration 20260828110000_split_excluded_categories` renames
`Restaurant.excludedCategories` to `excludedCategoriesBanquet`, adds
`excludedCategoriesCatering`, and **copies the old list into it**. That backfill
is what makes the deploy invisible: every surface shows exactly what it showed
before, and the two only diverge once someone edits one of them.

**How the scope is decided.** Every menu read now names its product:

| Surface | Scope |
|---|---|
| Tablet kiosk + summary (`publicData.store`) | banquet |
| Events pages, Employee events | banquet |
| Table categories (banquet price packages) | banquet |
| Banquet arrangement (`AdminArrangementAdminPage`) | banquet |
| Public catering site, food-service site, Food Employee orders | catering |
| Catering arrangement (`AdminArrangementPage`), Subcategories | catering |
| **Menu page, Photos page** | **both** — see below |

`GET /api/public/menu-items` takes `?scope=`, defaulting to **catering**; the
authenticated `GET /api/menu-items` takes it too, defaulting to **banquet**. An
unrecognised or absent value falls back rather than 400ing, so a browser still
running the bundle from before this deploy keeps working.

**The Menu and Photos pages hide only what BOTH products dropped.** They manage
the shared dish table, and a category still on the catering menu has to stay
editable once the banquet side drops it — otherwise its dishes are on sale and
unreachable: invisible to edit, still shown to guests.

A **Food Admin sees only the catering list**; they have no banquet remit.

**After deploying:**

1. `prisma migrate deploy` runs it — confirm in the deploy output.
2. Open Settings as a banquet ADMIN → **two** sections, each with its own Save,
   both showing the same ticks the single list had before.
3. Tick a category under **Banquets** only, save → it disappears from the tablet
   and from table categories, and is **still on** `v-menu.uz/<slug>`.
4. Tick a different one under **Public catering site** only → the mirror case.
5. In both cases the category is **still listed on the Menu page**, so its
   dishes stay editable. It disappears from the Menu page only when it is
   ticked in both.
6. Open Settings as a CATERING_ADMIN → only the catering section.
7. On the Subcategories page, flip the master switch → neither category list
   changes (that page now sends only the switch).

## 33. Menu page: the horizontal scrollbar follows the screen

Frontend-only, no migration.

The dish table is wider than the screen, and its scrollbar sat at the bottom of
the **table** — several screens below the columns it scrolls once a restaurant
has a few hundred dishes. `StickyHScroll` replaces it with a
`position: sticky; bottom: 0` bar: it rides the bottom of the viewport while the
table is on screen, and comes to rest under the last row once the table's end
scrolls into view. A short table therefore still gets an ordinary scrollbar in
the ordinary place, and no scroll listener decides which — CSS does.

The table's own bar is hidden **only once the sticky one is up**, so a
mis-measurement can never leave the columns unreachable. The bar is not rendered
at all when the table fits.

**After deploying:**

1. Menu page on a desktop, with enough dishes to fill several screens → the gold
   bar sits at the bottom edge of the window; dragging it moves the columns.
2. Scroll to the end of the table → the bar settles under the last row rather
   than staying pinned.
3. A restaurant with three dishes → the bar is just under the table, as before.
4. Narrow the window until the table fits → the bar disappears entirely.
5. Toggle the Subcategories / Table categories columns → the bar's length
   re-measures (a `ResizeObserver` watches the table, not just the window).

---

## 34. Fix: `.adm-bg` was unsticking every sticky element

Frontend-only, no migration. **This is a fix to §33, and it also repairs a
pre-existing bug nobody had reported.**

`.adm-bg` carried `overflow-x: hidden`, to clip the two drifting aurora blobs.
`overflow-x: hidden` makes an element a **scroll container**, and
`position: sticky` pins to the nearest scrollport rather than to the window — so
every sticky descendant was pinning to `.adm-bg`'s box, which spans the whole
page, and came to rest at the foot of the document instead.

That is why the Menu page's new scrollbar sat at the bottom of the table. It is
also why **`.adm-topbar` has not actually been sticky in any of the five admin
layouts** — measured at `top: -600px` after a 600px scroll. Nothing failed; the
elements simply stopped sticking.

`overflow-x: clip` clips identically and creates no scrollport. Measured in
headless Chrome against the built stylesheet:

| `.adm-bg` | sticky bar | sticky topbar | horizontal page scrollbar |
|---|---|---|---|
| `hidden` (before) | not pinned | **not pinned** | none |
| removed | pinned | pinned | **appears** |
| `clip` (now) | pinned | pinned | none |

`stickyAncestors.test.ts` guards it: it parses the real stylesheets and fails if
any scope hosting a sticky element declares an overflow value that creates a
scrollport. Reverting the one word fails it.

**After deploying:**

1. Menu page, scrolled into a long table → the gold bar is at the **bottom edge
   of the window**, not below the last row. This is the one to check first.
2. Scroll to the end of the table → it settles under the last row.
3. **The top navigation bar now stays put while you scroll**, on every admin
   page and for every role. It did not before. If that is unwanted anywhere,
   this is the change that caused it.
4. Confirm no page has gained a horizontal scrollbar at the window's bottom edge —
   that is what the old `hidden` was suppressing, and `clip` should still
   suppress it.

---

## 35. Additional page: a "Free" switch beside "Paid" (**has a migration**)

The Additional page had **one** toggle, so Paid and Free were opposites: turning
Paid off forced the dish to Free, and turning it on stripped Free away. They are
now two independent switches, and all four combinations mean something:

| Paid | Free | stored | on the tablet |
|---|---|---|---|
| on | on | `BOTH` | a free substitute **and** a paid Additional item |
| on | off | `PAID` | Additional only — never offered as a free substitute |
| off | on | `FREE` | a free substitute — not sold under Additional |
| off | off | `NONE` | neither; simply included in the table categories that selected it |

**No schema change** — `MenuItem.tabletStatus` is already a plain String, and the
four values map exactly onto the pair of switches, so one column cannot disagree
with itself the way two booleans can.

`migration 20260828120000_tablet_status_none_to_free` rewrites existing `NONE`
rows to `FREE`. Until now the tablet asked only whether a dish was `PAID`, so
`NONE` and `FREE` were indistinguishable — every `NONE` dish has actually been
behaving as free. Without the conversion, dishes guests can pick for free today
would silently disappear from the swap lists on the deploy. `NONE` stays
reachable, but only by deliberately unticking both switches.

The rules moved into [utils/tabletStatus.ts](Restaurant-system/apps/web/src/utils/tabletStatus.ts), shared by the Additional page and
the tablet — the two previously carried their own copy of the fallback.

**After deploying:**

1. Additional page → each dish card now has **two** buttons, plus a line under
   them saying what the current pair means.
2. A dish that was Paid still shows Paid and nothing else; a dish that was not
   still shows Free. Nothing should look changed until you touch a switch.
3. Tick **both** on a dish → on the tablet it appears in the Additional list
   **and** as a free alternative for a package dish of the same category. This
   is the combination that was impossible before.
4. Tick **Paid only** → in Additional, absent from the free-alternative lists.
5. Tick **Free only** → in the free-alternative lists, absent from Additional.
6. Untick **both** → gone from both. It still appears in any table category that
   includes it, which is the point of that state.
7. Flip one switch and confirm the other does not move — that was the whole
   defect.

---

## 36. Block designer: a per-block element colour, and the gallery arrows

Frontend-only, no migration. `elementColor` is a new key inside the existing
`blocks` JSON — absent means "use the page accent", and a block without one
renders byte-for-byte as before. Reaches every builder that mounts `BlockEditor`:
the flyer builder and its template editor, the v-connect plaque builder and its
template editor, and v-invite's block editor.

**What it is.** Every block now has TWO colour pickers. "Text colour" sets the
type; the new "Element colour" sets the surfaces the block paints — the gallery's
arrow discs, the menu badge, the social chips, the contact circles, the button
and Save-contact pills, the map button, the divider's rule and glyph, the promo
code pill, the countdown dots, the RSVP radio. They are independent, so a dark
green pill with cream lettering is now expressible; before, one picker drove
both and choosing a dark colour flipped the pill light to compensate.

Where a block drew its furniture from the page accent, the element colour
replaces the accent **for that block alone**. Where it painted a fixed dark pill
(`button`, `map`, `savecontact`, `rsvp`, `menu`, `socials`) or a fixed disc
(`contacts`), the element colour becomes that surface — those blocks previously
had no colour control at all.

The picker is hidden on `heading`, `text`, `html`, `image` and `video`: they draw
nothing but type or the designer's own artwork, so it would change nothing.

**The gallery arrows — one deliberate visible change.** The round buttons
followed the accent but the chevrons on them were a hardcoded white, so a pale
accent made the arrows invisible. The chevron now takes the block's text colour,
and with none set falls back to whatever contrasts with the disc. **On the
platform's default tan accent that changes published pages: white chevrons
become dark ones.** That is the reported defect being fixed, but it is the one
thing here that alters an existing design without anyone touching it.

**The link block lost its own colour picker.** The generic element colour paints
that bar now; two pickers writing the same bar was the confusing option. Its
legacy `color` prop is still read as the fallback, so every published link block
keeps exactly the colour it was given.

One new i18n key, `bf_element_color`, in en/ru/uz.

**After deploying:**

1. Flyer builder → any block → the settings panel has **Element colour** under
   Text colour, each with its own "reset" link.
2. Gallery block: set an element colour → discs change. Set a text colour →
   **the chevrons change independently**. Set a pale element colour with no text
   colour → the chevrons are dark, not invisible.
3. Button / Save contact / Map: set an element colour → the pill takes it and
   the label stays legible; set a text colour too → both are honoured exactly as
   chosen.
4. Contacts block: the three round icons take the element colour. They were
   fixed near-black before.
5. Open a published flyer and a published plaque that nobody has edited →
   unchanged, **except** gallery chevrons (see above).
6. A link block published earlier keeps its orange bar.
7. Same checks in the NFC plaque builder — it is the same engine.

---

## 37. Remove the public "View tablet menu" mode

Frontend-only, no migration.

**What went.** The login page's "View tablet menu" button, the restaurant-picker
modal behind it, the `viewOnly` URL parameter and every branch it gated (in
`TabletMenuPage`, `IncludedDishesSection`, `ChildrenTableSection` and
`MenuItemCard`), and four now-orphaned i18n keys in all three locales.

**The part that actually closes it.** On the root domain, `/tablet`,
`/tablet/summary` and `/tablet/additional-services` were served with **no session
check** — that route table is what the view-only mode ran on. Deleting the button
alone would have left the mode alive to anyone who typed the URL, so those routes
are now gated on an access token; without one everything falls through to
`/login`.

Nothing legitimate used them. Every real entry point to the kiosk is a link from
an authenticated layout (`AdminLayout`, `EmployeeLayout`, `AdminEventsPage`), and
those run on `banquet.v-menu.uz/<slug>`, where the same routes sit inside the
authenticated tree. An authenticated ADMIN/EMPLOYEE landing on the root domain is
already redirected to the banquet host before the route table is reached.

**What did NOT change, and is worth knowing.** The public menu endpoints
(`GET /api/public/menu-items`, `/restaurant`, `/restaurants`) are still
unauthenticated, because the public catering site and the food-service site are
built on them. The *interface* for browsing a restaurant's banquet menu without
signing in is gone; the underlying JSON is still fetchable by anyone who knows a
restaurant id. Closing that too would mean moving the tablet onto authenticated
endpoints — a separate change, say the word.

**After deploying:**

1. `v-menu.uz/login` → no "View tablet menu" button, no restaurant picker.
2. Signed out, open `v-menu.uz/tablet?restaurantId=<a real id>` → the login page.
   Same for `/tablet/summary`. This is the check that matters.
3. Sign in as EMPLOYEE or ADMIN → you land on `banquet.v-menu.uz/<slug>`; the
   Tablet link in the top bar opens the kiosk exactly as before.
4. In the kiosk: the room/table settings section, the guest-count field, the
   children's-table button, the free-substitute picker on included dishes, the
   dish steppers and the sticky "View summary" button are all present. Those were
   the controls hidden in view-only mode; none should have gone with it.

---

## 38. Fix: exported PDFs carried one restaurant's logo on every tenant's document

Frontend + backend, no migration. **Deletes a file from the repo** —
`apps/api/src/assets/logo.png`.

**The bug.** Three faults compounded:

1. `loadLogoBuffer` fell back to a bundled `apps/api/src/assets/logo.png`
   whenever a restaurant's own logo could not be resolved — and **that file was
   Madinabek's logo**, checked into the repository as the "default".
2. `AdminEventsPage` sent `restaurantLogoUrl: null` outright, so **every PDF
   downloaded from the banquet Events page** hit the fallback.
3. `EmployeeEventsPage` sent no logo and an empty restaurant name, so its
   exports did the same.

Between them, that is nearly every exported document on the platform. Only the
tablet Summary screen ever sent the right logo. The Excel exporter shares the
same loader, so its files were affected identically.

**The fix.**

- **The fallback is gone**, and the asset is deleted. A missing logo now yields
  a plain document. A document with no logo is merely plain; one carrying
  another company's mark is wrong.
- Both Events screens now send the signed-in restaurant's real logo, through a
  new `useRestaurantBranding()` hook — one place that answers "which logo belongs
  on this document", so a fourth export screen cannot quietly ship with `null`.
- `loadLogoBuffer` lost its `uploadsDir` parameter, which existed only to locate
  the fallback.

Measured by generating the PDFs: a restaurant with its own logo embeds **1**
image; no logo and a broken path embed **0** — previously both embedded
Madinabek's.

**After deploying:**

1. As a banquet ADMIN of a restaurant that is **not** Madinabek, download an
   event PDF from the Events page → its own logo, or none. **Never Madinabek's.**
   This is the check that matters.
2. Same as an EMPLOYEE from the employee Events page, and same for the Excel
   download on both.
3. A restaurant that has uploaded no logo → the PDF header shows the name with
   no image, correctly laid out (the title shifts left).
4. Madinabek itself still gets its own logo — it is now coming from its
   restaurant record rather than from the bundled file.
5. Tablet Summary → unchanged; it was always correct.

**If a restaurant now has no logo where it used to show one**, its
`Restaurant.logoUrl` is empty or points at a missing file. Upload the logo on
its settings page — it was never really that restaurant's logo before.

---

## 39. Settings: one category table per role (**amends §32**)

Frontend-only, no migration. §32 split the excluded-category list into two
independent lists and gave the page two sections; this decides **who sees which**
and fixes a way unsaved edits could be lost.

**What changed since §32.**

- A banquet `ADMIN` used to see **both** tables. Now each role sees only its own
  product: `ADMIN` → banquet, `CATERING_ADMIN` → food service. Those are the only
  two roles the page is routed to.
- The mapping is an explicit table (`settingsScopesFor`), not a default. A role
  added later sees no table until someone decides what it should manage —
  inheriting the wrong product's switches silently is the failure worth avoiding.
- **Fixed:** a section was marked clean the moment Save was pressed, not when the
  server confirmed. A failed save therefore left the section willing to adopt the
  server's unchanged list, and the next refetch (the query refetches on window
  focus) discarded the edits with only the error line as a trace.
- The **Subcategories** page is reached by both roles but filtered by the catering
  list alone. It now uses the intersection, like the Menu and Photos pages —
  those manage shared tables and must not hide a category the other product still
  sells. Table categories are unchanged: banquet price packages on a
  banquet-only page, so they keep the banquet list.

**Independence, verified by driving the real service:**

| action | banquet column | catering column |
|---|---|---|
| start | `["ENERGY_DRINKS"]` | `["FIRST_COURSE"]` |
| ADMIN adds ALCOHOL | `["ENERGY_DRINKS","ALCOHOL"]` | unchanged |
| Food Admin clears its list | unchanged | `[]` |
| Food Admin adds SUSHI_ROLLS | unchanged | `["SUSHI_ROLLS"]` |
| Subcategories master switch | unchanged | unchanged |

**After deploying:**

1. Sign in as a banquet `ADMIN` → Settings shows **one** table, "Banquets".
   No catering table.
2. Sign in as a `CATERING_ADMIN` → **one** table, "Public catering site".
3. Switch a category off as the ADMIN and save. Sign in as the Food Admin →
   that category is **still on** in their table. Then the mirror case.
4. Both categories remain listed on the **Menu** page, so their dishes stay
   editable. A category disappears from the Menu page only when both roles have
   switched it off. This is intended — see §32.
5. Tick a category, then reload without saving → the tick is gone (nothing was
   saved). Tick, save while the API is down, switch tabs and back → **the ticks
   are still there** and the error is still shown.

## 40. Banquet: default hall, kiosk field states, and the table price everywhere

**No migration.** Front-end only — three separate changes, all in the banquet
product.

### The only hall is filled in for you

`soleHallId()` ([apps/web/src/utils/soleHall.ts](apps/web/src/utils/soleHall.ts)) answers "is there a hall to
choose?", and both hall pickers — the admin event form and the kiosk — apply it
to an empty field. Most restaurants on the platform have exactly one hall, and
for them that dropdown was a one-item list that still opened blank; an event
saved with no hall is the commonest way that form is got wrong.

Three rules are deliberate and are what the tests hold:

- **Only ACTIVE halls count.** A retired hall is not bookable, so one active hall
  and two retired ones is still no choice. The admin form keeps LISTING the
  retired ones, so an event already assigned to one can still be opened.
- **A missing `isActive` reads as active** — the kiosk's public payload has
  already filtered by it, and reading an absent flag as "off" would make the sole
  hall invisible and silently do nothing.
- **The default is applied once, never re-asserted.** Both effects are keyed on
  the halls alone and check the field is empty first. An effect that also watched
  the selection would put the hall straight back every time someone cleared it,
  and no amount of tapping could undo that.

The admin form's reset paths set the default rather than `''`, or the default
would apply to the first event of a session only. Opening an **existing** event
that has no hall also lands on the default: with one hall there is no wrong
answer to fill in, and saving then attaches it.

### The kiosk says which settings have been answered

Hall, table category and guest count sit at the top of the kiosk and everything
below is derived from them, but they were three identical grey fields — a guest
halfway through could not tell at a glance which they had already given.

Each is now wrapped in `PickField`, which carries `is-set` / `is-empty` on the
wrapper so the caption, the field and a tick all move together. `is-empty` is a
dashed accent frame, not an error colour: nothing is wrong, the guest simply has
not got there yet. Focus still overrides the answered state — a field that looked
the same focused and unfocused would be worse than the grey one it replaces.

The state is painted entirely from `--rg-accent`, so a restaurant that has themed
its kiosk gets its own colour; `tabletSettings.test.ts` fails on a hex literal in
that block. The wrapper is a `<label>` around its control, which is also the
first time these three had a caption association at all.

### A table category is never named without its price

A table category IS a price package — `ratePerPerson × guests` is the whole event
total. The big chooser slide showed the rate and every screen after it dropped
it, so from the moment a guest picked a package the figure they picked it for was
off the screen. `tableCategoryLabel()` / `tableCategoryPrice()`
([apps/web/src/utils/tableCategoryLabel.ts](apps/web/src/utils/tableCategoryLabel.ts)) now supply it in all six places: the
dropdown, the confirmation chip, the table-photos heading, the course and
included-dish section headings, and the summary's event overview (for the
children's table too).

Two things deliberately keep a bare name: the two full-screen chooser slides,
which set the price as their own display element at their own size, and the
**export snapshot** (`tableCategoryName`), which is a data field — the PDF
itemises the rate on its own line, and the invitation request built from it is a
guest's dish list, not a quote.

**After deploying:**

1. A restaurant with **one** hall: open Events → New. The hall is already
   selected. Create the event, and the form comes back with it still selected.
2. Clear the hall back to "Select hall" — it **stays** cleared.
3. A restaurant with **two or more** halls: the field opens blank, as before.
4. Switch all but one hall off in Halls → the event form now defaults to the one
   left, and still lists the switched-off ones.
5. Open the kiosk: the three top fields are dashed until answered, then take the
   restaurant's accent and grow a tick. Tap a caption — it focuses the field.
6. On a restaurant with a saved tablet accent, check the answered fields use
   **that** colour and not the platform gold.
7. Pick a table category: its price appears in the dropdown, the chip, the
   photos heading, the "courses"/"included" headings, and on the Summary page.

## 41. Tablet: confirm without a head count, and a folded-away second contact

**No migration.** Two changes on the kiosk's Summary page, plus the API cap that
made the first of them only half-work.

### Nothing numeric blocks Confirm any more

The rest of the system is explicit that a head count is not needed to take a
booking — the API defaults `guestCount` to 0, and the Events page creates an
entirely blank event for later editing. The tablet contradicted it: Confirm
stayed disabled until someone typed a figure, so a restaurant taking a booking
before the count was known had to invent one. **An invented head count is worse
than a missing one, because it prices the event.**

- `confirmDisabled` no longer mentions `guestCount`, and the red "— required"
  note beside the caption is gone with it (it would otherwise say the button is
  blocked when it is not).
- The guest input's `min={1}` and `max={5000}` are gone. `min` was the same rule
  written twice; `max` mirrored an API cap.
- **The API's `max(5000)` on `guestCount` / `childrenCount` is lifted** to the
  `Int` column's own ceiling. That cap was a guess at "no banquet is bigger than
  this", enforced nowhere but the schema, so a larger figure came back to the
  tablet as a generic *Unable to create event* naming no field — the same failure
  shape as the event-number bug in §31. A number Postgres cannot store is still
  refused, because an overflow is a 500 rather than a 400.

**Deliberately unchanged:** the caller's **name, phone, date and time** are still
required — those are not numbers, and a booking without them is not a booking.
Negative counts are still clamped in the input (the totals read the typed value
before the store does). The **Events page** keeps its own "positive integer, 5000
or less" rule; it is a different page and was not in scope, so it is now the
stricter of the two doors.

Zero guests is now a reachable state, so the two divisions by `guestCount` — the
manual-total per-guest figure and `usePriceCalculator` — matter: both already
guarded, and the tests hold them there.

### The second contact is behind a button

Most bookings have one caller. The second name and phone sat between the caller
and the date as two more fields to skip past; they are now folded behind
**"Add a second person"**.

- Closing it **clears both fields** — otherwise a name typed and then hidden
  would still be submitted, invisible on screen and present in the record.
- It opens **by itself** when the draft handed over from the Events page already
  carries a second contact; an event for a couple must not hide half its contacts
  behind a button labelled "add".
- The submitted payload is unchanged (`.trim() || undefined`), so an event with
  no second contact looks exactly as it did.

**After deploying:**

1. On the kiosk Summary, fill in name, phone, date and time and leave guests
   empty → **Confirm is enabled**, and the event is created with 0 guests.
2. Clear the name → Confirm disabled again.
3. Type 8000 guests → the event is created (previously: "Unable to create event").
4. Type `-5` → the field holds 0.
5. The second-person fields are **not** shown; press "Add a second person", type
   a name, press "Remove second person" → both fields are gone **and empty**.
   Confirm, then check the saved event carries no second contact.
6. Open an existing event with a second contact from the Events page → "Change
   Menu" → the Summary shows both fields already filled in and expanded.

## 42. Fix: the events list only ever returned the first twenty rows

**No migration.** This is the "bookings created on the tablet are not saved — I
cannot find them on the Events page" report. **They were saved.** Nothing ever
asked for them.

`GET /api/events` runs through `getPagination`, which defaults a missing page to
the **first 20 rows**, and the list is ordered by `eventDate` **ascending**. Six
screens list events — the Events page, the calendar, invoices, notifications, the
employee list and the layout's badge — and **not one of them passes a page**, or
has a pager to turn. So past its twentieth booking a restaurant saw the twenty
with the earliest dates, permanently, and each new booking — always the furthest
in the future — fell off the end of a page nothing would ever request.

Nothing about this was tablet-specific; a booking made on the Events page itself
vanished the same way. It shows up on the tablet because that flow ends by
navigating away and coming back to look for it.

**The fix** is `getOptionalPagination` ([apps/api/src/utils/http.ts](apps/api/src/utils/http.ts)): an explicit
`page`/`pageSize` still pages, and their absence now means the whole set.
Truncating is a decision a caller has to make, rather than a default dressed up
as one. `getPagination` itself is unchanged for anything that genuinely wants a
default page.

**The same defect was in three more endpoints**, and they are fixed with it —
this is a deliberate widening, because it is one helper, one rule, and the other
three break the same booking flow:

| Endpoint | What was silently lost past 20 |
|---|---|
| `/events` | every booking after the twentieth |
| `/table-categories` | price packages — missing from the tablet picker and the event form |
| `/halls` | rooms, including from `soleHallId`'s idea of "only one" |
| `/extra-services` | additional services on the Summary page |

`extraService.service.ts` had been sending `pageSize: 100` to work around this;
that workaround is removed, because asking for a page size is now asking to be
truncated at it.

**Known follow-up, deliberately not done here:** these lists are now unbounded,
and the screens that read them hold the complete set in the browser by design
(month filter, calendar mapping, invoice totals). A restaurant with several
thousand events would want server-side filtering by month rather than a page
size. That is a real piece of work; a silent cap is not a substitute for it,
because a cap is invisible and this was the result.

**After deploying:**

1. On a restaurant with **more than 20 events**, open the Events page → the
   newest bookings are listed. Before, the list stopped at the twentieth
   earliest.
2. Create a booking on the tablet, then open the Events page → **it is there.**
3. The month filter offers months beyond the earliest twenty events.
4. The calendar shows bookings in future months.
5. `GET /api/events?pageSize=5` still returns 5 — explicit paging is untouched.

## 43. Kiosk: the answered / waiting fields, made legible at a distance

**No migration.** §40 gave the kiosk's three top settings an answered state, but
the difference lived *inside* the input — a border tint and a slightly warmer
ground — which is not enough for something read across a table, at a glance, by
someone not looking for it.

Each setting is now a **panel** that changes as a whole, and the two states
differ in five ways at once rather than in one shade of border:

| | Waiting | Answered |
|---|---|---|
| panel | neutral, faint frame | accent-tinted, accent frame, soft glow |
| left edge | — | a 3px accent spine |
| field | dashed frame + a slow halo | solid accent frame, accent-lit ground |
| value | dimmed | accent, bold |
| badge | a dashed empty ring | a filled accent disc with a tick |
| caption | muted | accent |

- The badge is now present in **both** states — a ring that fills in. An
  indicator that appears from nowhere reads as decoration; a ring with two
  settings reads as a control.
- The halo is the only animated cue, and it stands down under
  `prefers-reduced-motion` **and on focus**. Everything it signals is also
  carried by the dashed frame, so switching it off loses nothing.
- Still painted entirely from `--rg-accent`, so a themed restaurant gets its own
  colour; `tabletSettings.test.ts` still fails on a hex literal in that block.
- Fields are 48px tall here: these three are tapped with a thumb, from standing.

## 44. Banquet PDF: two tables, merged categories, per-guest hot appetizers

**No migration.** All three changes are in [apps/api/src/modules/public/pdf.service.ts](apps/api/src/modules/public/pdf.service.ts), so both
callers — the tablet Summary and the Events page — get them at once, **including
browsers still running an old bundle**. The Excel export is a pricing sheet that
never listed the included dishes at all, so none of this applies to it.

### A hot appetizer is one per guest

`servedPortions()`. The quantity column took `servings` from the package item,
which is what the package declares for a dish, not a head count — so a banquet
for two hundred asked the kitchen for **one** plate of kebab. Hot appetizers are
plated per head and are the only included dish that is: a salad shared by a table
of ten is one bowl, not ten, so every other dish keeps its declared servings.

The children's table passes its **own** count, so nuggets for twenty children are
twenty, not two hundred. Zero guests gives zero rather than one — the Summary
page no longer requires a head count (§41), so that is reachable.

### Paid dishes sit in the category they belong to

`groupDishesByCategory()`. Included and paid dishes were two separate passes, so
a category with both — the salads the package gives you and a salad the guest
paid to add — was printed **twice, under the same heading, in two different
halves of the document**. Whoever plates the salads now reads one heading and
gets one list: what the package gives first, then what was added.

A category with only paid dishes still gets its own block, where it first
appears.

### What is served leads, in its own table

`SERVED_CATEGORIES` / `splitServedBlocks()`. Hot appetizers, first, main and
third course now print in a table of their own at the top, captioned
`served_dishes`, **in serving order**; everything else follows in a second table
under `other_dishes`. Previously the payload's order put hot appetizers at the
very top and the three courses at the very bottom, with the entire cold table in
between — the four things the kitchen sends out during the evening were the
hardest to find.

`SECOND_COURSE` is the main course; the enum is named for when it is served. A
course nobody chose prints no heading, and a **paid** course joins the top table
too, since it is served the same way.

The children's table keeps its own place as an add-on section, but applies both
rules inside it.

Two smaller things fixed on the way: a category heading now falls back to the
**server's** translation instead of the raw `HOT_APPETIZERS` enum when a caller
omits `categoryLabel` (which is what the paid dishes always did), and each
table's caption, header and first section are kept together so a table cannot
begin with its heading stranded at the foot of a page.

**After deploying:** download a banquet PDF for an event with a chosen table
package, at least one paid Additional dish in a category the package also
covers, and a children's table.

1. The **first table** is captioned "ПОДАЧА К СТОЛУ" and holds only hot
   appetizers → first → main → third, in that order.
2. Hot appetizer quantities equal the **guest count**; salads and pastry keep
   their package servings.
3. The paid dish appears **once**, inside its category's block, after the
   included ones — not under a repeated heading further down.
4. The children's section shows its hot appetizers at the **children's** count.
5. The pricing block, deposit and amount due are unchanged.

## 45. Kiosk: a way back, paid courses in context, and the Extras filter on the left

**No migration.** All three are in [TabletMenuPage.tsx](apps/web/src/pages/TabletMenuPage.tsx).

### The table-category chooser had no way out

`TableCategoryFullscreen` is a `position: fixed` overlay above the menu page, so
the page's own "← events" button is **behind it**. Its only back button appeared
on the second step of a *gated* chooser (event type → tables) — so on a
restaurant whose tables are all one event type there was none at all, and
choosing a table was the only way out of the kiosk.

There is now one Back button, always present, that undoes the last step: from the
table list back to the event types, and from the first step out of the chooser
(`navigate('/')`, the same destination as the header). Every other overlay on the
page — both dish modals and the lightbox — already closed; the chooser was the
only gap.

### A paid course is offered where the course is chosen

`CourseChoiceSection` now takes `paidOptions` / `paidSelectedIds` /
`onTogglePaid`, and renders the paid dishes of each course category **in the same
grid** as the complimentary ones, with `+ <price>` under the name. They are the
same rows the Additional section sells — one selection shown in two places, so
adding a premium main here ticks it there too.

Four rules make it an addition rather than an alternative:

- it toggles as a paid extra (`setQuantity`) and **never touches the free course
  choice**;
- it draws a **checkbox**, not a radio, even inside a single-select course;
- it does not count toward `full`, so buying one does not collapse the list as
  though the guest had chosen;
- a chosen paid dish **stays visible when the list collapses**, or it would look
  as though the dish just paid for had been dropped.

A dish the package already includes is not also sold. The **children's table
passes none** — `CourseChoiceSection` is shared, and a paid adult extra is not a
children's course.

### The Extras category filter runs down the left

The list runs to thirty-odd categories and was a horizontal scroller above the
dishes whose far end nobody found. It is now a 190px column on the left with the
dish grid beside it. **Below `sm` it stays a strip** — a rail that width beside a
phone-width grid leaves one dish per row.

**After deploying:**

1. Open the kiosk on a restaurant with **one** table event type → the chooser
   shows a **Back** button that returns to the login/events page.
2. On a restaurant with two event types → Back goes to the event-type list
   first, and only then out.
3. Pick a table whose second-course category also has paid dishes → they appear
   in the same grid with their price. Tick one: the free course stays chosen,
   and the dish appears ticked in Additional too.
4. Choose the free course → the list collapses to the chosen dish **plus** any
   paid dish that was ticked.
5. The Extras filter is a column on the left on a tablet/desktop, and a strip
   across the top on a phone.

## 46. Kiosk: remove an included dish, a running total, and a required hall

**No migration** — `menuConfig` is a free-form JSON column, so the new
`removedPackageItemIds` field needs no DDL and an old booking without it reads as
an empty list.

### Taking a dish off the table takes its price off the rate

A table package is sold at a flat `ratePerPerson` covering everything in it. A
guest who does not want one of those dishes should not pay for it, so each
included dish now carries a **Remove** button showing what it saves, and the
per-person rate drops by that dish's own menu price.

`effectiveRatePerPerson()` ([apps/web/src/utils/tablePricing.ts](apps/web/src/utils/tablePricing.ts)) is the only copy of
that arithmetic, because **four screens have to agree on it**: the kiosk's
running total, the Summary's pricing block, the exported PDF and the Events page
rebuilding an old booking. The last two recompute from the stored `menuConfig`
rather than from anything the tablet sent, so a second copy would quote a
different figure on the invoice than the guest agreed to.

Rules worth knowing:

- **Floored at zero.** A package is normally priced *below* the sum of its dishes
  — that is the point of a package — so removing enough of them would otherwise
  turn the rate negative and hand the guest money.
- **Keyed on the package ITEM, not the dish.** The same dish can sit in two
  slots; removing one is not removing both.
- Removing a dish **drops any free swap made on that slot**, and hides the swap
  button: choosing a replacement for a dish nobody is serving prices nothing.
- The card is **dimmed and struck through, not hidden** — the guest has to see
  what they took off in order to put it back.
- The removal is **cleared when the table package changes** (the ids belong to
  one package), and a removed dish is **left out of the PDF**: it has been
  deducted, so listing it would tell the kitchen to cook something unpaid for.
- The **children's table does not offer it** — shared component, separate rate.

Verified by driving the real store and the real export builder end to end:

| action | rate / person | × 100 guests |
|---|---|---|
| start | 250 000 | 25 000 000 |
| − Achichuk (30 000) | 220 000 | 22 000 000 |
| − Somsa (12 000) | 208 000 | 20 800 000 |
| + Achichuk back | 238 000 | 23 800 000 |
| **rebuilt from the stored config** | **208 000** | **20 800 000** |

### A running total beside the music toggle

`RunningTotal` — fixed at `bottom: calc(84px + safe-area); right: 82`, sharing
the music toggle's row (the toggle is 52px at `right: 18`) and clearing the
"View summary" bar. It shows the per-guest price and the order total, and moves
with every dish added or removed. Every price on this page used to live a page
away on the Summary, so a guest choosing a premium main or dropping a salad could
not see what it did until they had finished.

It appears only once a table is chosen (before that there is no rate), and the
**total half is dropped when the head count is zero** — reachable since §41, and
a "total" equal to the per-guest figure would be a lie rather than a blank.

### The hall and the table package are required — in the kiosk only

An event with no hall is not schedulable and one with no package is not
priceable. `confirmDisabled` on the Summary now requires both, and the kiosk's
**"View summary" button is disabled until a hall is chosen**, reading
"Choose a room to continue" — the Summary has no hall picker (it is in the
settings block on the menu page), so blocking only at Confirm would strand the
guest a page away from the field they need.

**The Events page is deliberately NOT gated.** Staff pencil a date in and fill
the rest in later; a blank event is documented behaviour there and the API
defaults every core field.

**After deploying:**

1. Pick a table, then Remove an included dish → the card dims and strikes
   through, and the panel's per-guest figure drops by that dish's price.
2. Put it back → the figure returns exactly.
3. Remove several, confirm the booking, then download the PDF from the **Events**
   page → the removed dishes are absent and the price matches what the kiosk
   showed.
4. Reopen that event via "Change Menu" → the removals are still ticked.
5. Switch to a different table package → the removals are cleared.
6. Clear the hall → "View summary" is disabled and says so. Confirm on the
   Summary is disabled too, naming what is missing.
7. Create an event on the **Events** page with no hall and no table → still
   allowed.

## 47. Autosave groundwork, drafts that survive a reload, and three kiosk fixes

**No migration.** Front-end only.

### The number field you could not empty (§Table categories)

The Hot Appetizers count was a raw `<input type="number">` bound straight to a
number and **clamped on every keystroke**. Clearing it gave `Number('') || 1`,
so the pre-filled "3" survived every backspace and typing 5 produced 35.

`NumberField` ([components/ui/NumberField.tsx](apps/web/src/components/ui/NumberField.tsx)) already existed for exactly this and
was only used in the invitation editors; both hot-appetizer fields now use it,
and the clamp moved to `clampHotAppetizers()` — applied on **commit**, not on
each keystroke. A partially typed number is not an invalid number, it is an
unfinished one.

**I audited the other 15 number inputs in the app: none has this bug.** They all
hold a text draft (`capacityText`, `priceText`, `paymentDrafts`) or bind
`value={x || ''}`. This was the only one.

### A removed dish greys its photo

§46 dimmed the whole card to 45%, which also dimmed the name and the saving. The
card now stays at full contrast and the **photo** goes
`grayscale(1) brightness(0.45)` — "not being served" reads from across the room,
while what the guest needs in order to put it back stays legible. The
no-photo placeholder greys too.

### Hall, table AND head count required — kiosk only

§46 required the hall and the package; the head count joins them. The package is
a **per-person price**, so a kiosk booking without one has no total, and quoting
one is what the kiosk is for.

The kiosk's "View summary" button now names the missing field
(`settingsMissing`) rather than only going grey, since neither field can be set
from the Summary. **The Events page is still ungated and the API still defaults
`guestCount` to 0** — §41's finding holds one level down: the requirement belongs
to this screen, not to the record.

### The booking survives a reload and a browser Back

Two mechanisms, deliberately different:

**The kiosk** persists its store to **session storage**
([store/tabletDraft.ts](apps/web/src/store/tabletDraft.ts)). The menu page has always cleared the table selection
on mount, because a shared device must not hand the next guest the last one's
order — but that threw away the *current* guest's work on a reload, which React
cannot tell apart from a new visit. `shouldKeepSelection()` is that distinction:
a draft in session storage means a reload or a Back **within one visit**, since
session storage dies with the tab. A draft from another restaurant's kiosk is
refused; an explicit handoff (`prefill`, `fromSummary`) always wins.

The Summary's fields moved **out of that page's `useState` and into the store**,
which is what makes them survive at all — component state does not. The deposit
keeps a local text draft over the stored number, for the same reason
`adminMenuDraft` does: "1" on the way to "150" is an unfinished number.

**Leaving the kiosk clears it** — "← events" and the chooser's Back are the "I am
done" gesture, as is confirming. An accidental tap costs the guest their picks;
a draft that outlives the guest who made it hands the next guest somebody else's
order, which is worse.

**The Events form** gets `useSessionDraft` instead: it is a *create* form, so it
must not write on a keystroke. One effect mirrors all 19 fields as a unit
(including `editingId`, or restoring an edit's fields into a closed create form
would silently retarget the save), and the draft is cleared whenever the form
closes.

### Autosave: the mechanism, and the first two pages

`autosave.ts` + `useAutosave.ts` + `AutosaveStatus.tsx`. Removing a Save button
removes the moment the writer said "now", so the hook recovers what that moment
guaranteed — the same four rules `adminMenuDraft` and `plaqueDraft` each reached
separately, now written down once and tested pure:

1. don't write when nothing changed;
2. don't write bytes already in flight;
3. **mark saved the signature the REQUEST carried**, never the one on screen —
   otherwise everything typed during the request is silently discarded under a
   "Saved" label;
4. **don't retry a refusal** until the writer changes something — a taken name
   would otherwise be retried every 900 ms for as long as the tab is open. The
   status carries the Retry, which is the only way back.

Plus: flush on unmount and `pagehide`/`visibilitychange` (`beforeunload` is
unreliable on mobile Safari), read the value from a ref rather than the render
that scheduled the write, and write nothing when `enabled` is false.

**Converted: `AdminHallsPage` and `AdminExtraServicesPage` edit forms.** Their
Save button is gone, replaced by "Done" plus a live status. Their mutations no
longer close the editor — saving and being finished with a row stopped being the
same event — and each computes a payload that is **null while invalid**, because
autosave sees every keystroke on the way to a value where a button only ever saw
the finished one.

**Not converted, and why.** This is the part of the request I have not finished:

| Page | Status |
|---|---|
| Halls, Extra services | **done** |
| Menu page, NFC plaque builder | already autosaved (§ earlier) |
| Table categories, Subcategories, Performer profile/calendar | mechanical — same shape, not yet done |
| **Create forms everywhere** | deliberately keep their button; a create form writing on a keystroke leaves a trail of half-typed rows. They get session drafts instead |
| **Settings (excluded categories)** | deliberately kept — §39 built it around an explicit Save because switching a category off hides dishes across a whole product |
| **Users / credentials / module entitlements** (`EditCredentialsForm`, Owner cabinet, Chief admin) | deliberately kept — a half-typed password or a role autosaved mid-edit is a security event, not a convenience |

**After deploying:**

1. Table categories → Hot appetizers: select the field and type `5` → it reads 5,
   not 35. Backspace empties it.
2. Halls → Edit a hall, change the capacity, wait a second → "Saved". Reload:
   the change is there. No Save button.
3. Kill the API, edit a hall → "Not saved" with **Retry**; it does not hammer.
4. Kiosk: pick a table, choose dishes, **reload** → everything is still there.
   Press "← events" then return → clean.
5. Events page: half-fill the create form, reload → still there. Submit or
   cancel → the draft is gone.
6. Kiosk with no head count: "View summary" says so; Confirm on the Summary is
   disabled and names it.

## 49. Invoices: two debt filters, a close that needs the money, grouped amounts

**No migration.** Front-end only.

### "With outstanding balance" becomes two filters

It listed every non-cancelled invoice with a balance — a wedding six months out
beside a bill overdue by a fortnight, in one list, with no way to tell them
apart. It is now **Debt** (past its settlement date) and **Not overdue** (the
date is still ahead, or nobody set one).

The two are a **partition of the debts**: `isOverdueDebt` and `isPendingDebt` in
[utils/invoice.ts](apps/web/src/utils/invoice.ts) cover each debt exactly once and never both, and
`debtFilters.test.ts` asserts that rather than trusting it.

**Deliberate behaviour change:** a FUTURE event with an unpaid balance no longer
appears. That is a deposit not yet taken, not a debt — `isDebt` requires the
event to have happened — and chasing it under a heading that says "Debt" has a
manager ringing a customer who owes nothing yet.

### Debts with no deadline finally appear somewhere

**A debt nobody had put a date on was on no screen at all.** Notifications asks
for overdue debts, and `isOverdueDebt` needs a date to compare against, so such
a debt could never become overdue and never surfaced — and it is exactly the
debt most likely to be forgotten.

The Notifications page now has a second, amber block below the red one: debts
still within their deadline **and** debts with none set, which say so in place of
the date. The empty state appears only when both groups are empty.

The bell badge in the layout still counts **overdue only** — it is the "act now"
number, and inflating it with debts that are not late yet would make people stop
reading it.

### An invoice can only be closed once it is paid

Closing was a button that set `status: COMPLETED` and nothing else, so an invoice
could be marked settled with the balance outstanding — after which the debt
**disappeared from every debt filter and from Notifications**, because all of
them skip completed events. The money was still owed; nothing in the system said
so any more.

`tryClose` refuses unless `isFullyPaid`, and the button **stays pressable** on
purpose: a disabled control with no explanation is the same dead end. Pressing it
shows what is missing and how much. The deposit and every instalment count
towards the total, so it can be settled in one payment or in parts.

Enforced on this page, not in the API: `status` is a general event field that the
kiosk and the Events page also set, and gating it in the schema would block
paths that have nothing to do with invoicing.

### Amounts group their digits

`MoneyInput` ([components/ui/MoneyInput.tsx](apps/web/src/components/ui/MoneyInput.tsx)) — `250 000`, not `250000`. Six or
seven digits with no separators cannot be read at a glance, and the difference
between 250000 and 2500000 is one character in the middle of a blur, on a price
or a payment. The expense ledger already did this inline; every other amount
field was a bare number box.

It is `type="text"` with `inputMode="numeric"`, because **a `type="number"` input
rejects the space outright** — the grouping cannot exist inside one. Applied to:
the event deposit and guest count, both extra-service prices, both table-category
rates, both hall capacities, the kiosk's manual total and deposit, and the
invoice payment box.

**The parsers had to move with the fields**, and this is the half that fails
silently: `Number('250 000')` is NaN, so the table-category rate validation would
have called every real rate invalid — and, with that editor now autosaved (§48),
refused to save the row at all. `parseWholeSum` and the two `parsePositiveInt`
helpers strip spaces; `parseSumToTiyin` already did.

Left alone deliberately: **servings** (1–20), the **discount percent** (0–100)
and the event-id search box — a separator gains nothing on two digits, and an id
is not a quantity.

**After deploying:**

1. Invoices → the filter row reads All · Open · **Debt** · **Not overdue** · Paid.
2. An event that has passed with a deadline last week appears under Debt; one
   with no deadline, or a future deadline, under Not overdue.
3. Press "Close invoice" on an unpaid one → it stays open and says how much is
   missing. Pay the rest in one go or in parts → it closes.
4. Notifications shows the amber "Debts not yet overdue" block, including debts
   with no settlement date.
5. Type `2500000` into any price, rate, deposit, capacity or payment box → it
   reads `2 500 000`, and saving stores 2 500 000.

## 50. Closed invoices are not debts; a payment cannot exceed the balance

**No migration.** Amends §49.

### "Not overdue" was listing closed invoices

`isDebt` excluded CANCELLED but not COMPLETED, while the Invoices page's own row
badge had always added `&& event.status !== 'COMPLETED'` on top of it. The two
disagreed, and §49's new filters used the looser one — so every invoice closed
before §49's "pay in full first" rule existed, and still carrying a stale
balance, turned up under **Debt** and **Not overdue**, and on Notifications.

The COMPLETED exclusion moved into `isDebt` itself and the page now just calls
it. The filter is what it was asked to be: **the event date has passed, the
invoice is still short, and its deadline is either unset or still ahead.**

### A payment is capped at exactly what is left

Nothing stopped a payment larger than the balance, which pushes an invoice past
its total and leaves it at a **negative** balance — money the restaurant appears
to owe the customer, arrived at by a typo.

Refused in **two** places, deliberately:

- **The page** checks first, so the operator gets a sentence naming the maximum
  rather than a raw 400. It also gains a **"Pay the rest"** button that fills the
  box with the exact figure printed two lines above — settling up is the
  commonest payment there is, and it should not be a number copied by hand.
- **`EventService.addPayment`** enforces it too, computed from the **stored**
  event. A client that reports its own total is a client that sets its own limit,
  and this page is not the only thing that can reach that endpoint.

That means the invoice total is now computed on both sides
([apps/api/src/utils/invoice.ts](apps/api/src/utils/invoice.ts) mirrors the web copy). The duplication is
forced — the API cannot import from the web app — so
`invoiceAgreement.test.ts` **imports both implementations and runs one set of
cases through each**, the same guard the web suite already puts on
`toSubdomainSlug`. If they ever drift, a payment the page shows as valid gets
refused by the server, which is a worse failure than the overpayment being
prevented.

Both copies read the same inputs — table package plus `EventMenuSelection` rows —
and **neither reads `menuConfig`**, so a kiosk booking's paid extras sit outside
the invoice total on both sides. That is a pre-existing question about what an
invoice totals, not about this cap; changing it on one side alone would break the
agreement and start refusing valid payments.

**After deploying:**

1. An invoice closed earlier with a stale balance no longer appears under Debt,
   Not overdue, or on Notifications.
2. Not overdue lists only past events that still owe money and whose deadline is
   unset or in the future.
3. Try to pay 1 so'm more than the balance → refused, with the maximum named.
   Exactly the balance → accepted, and the invoice can then be closed.
4. Press "Pay the rest" → the box fills with the exact outstanding figure.
5. `POST /api/events/:id/payments` with an over-large amount → **400**, even
   though the page would not have sent it.

## 51. Fix: "Add payment" did nothing above ~21.5 million (**has a migration**)

**`20260906120000_money_bigint`** — and it must run before this deploy is any
use.

### The ceiling

`Event.depositCents` and `EventPayment.amountCents` stored **tiyin** in a 32-bit
integer. `2 147 483 647` tiyin is **21 474 836 so'm** — precisely the
"20 000 000–30 000 000" that was reported.

A 200-guest banquet at 250 000 a head is 50 000 000 so'm, so these are not
outlying amounts: **any payment or deposit big enough to matter was refused by
Postgres outright.** They are the only two money columns in the schema that hold
a whole invoice rather than a unit price, which is why nothing else hit it — a
dish price or a per-person rate is nowhere near the limit.

Both are `BIGINT` now. Widening is lossless (every existing value fits), but
int4 → int8 changes the on-disk width, so **Postgres rewrites each table under an
ACCESS EXCLUSIVE lock**. One row per event and a handful per invoice, so it is a
moment rather than an outage — worth knowing rather than assuming.

**The second half of that fix:** Prisma hands a `BIGINT` column back as a
JavaScript `bigint`, and `JSON.stringify` **throws** on one. Left alone, that
would turn every event response into a 500 — a worse bug than the one being
fixed. `mapEventToExternalId` converts both on the way out, and the invoice math
accepts either (a row straight from Prisma carries bigints; one that has been
mapped carries numbers). A Number is exact to 2^53 tiyin — ninety trillion so'm —
so nothing is lost at that boundary.

### Why it looked like a dead button

`addPaymentMutation` **had no `onError`**. The request failed, and the page said
nothing at all: no message, no spinner change, the amount still sitting in the
box. That is the whole of "clicking the button simply doesn't work".

It now shows what went wrong, preferring **the server's own message** when there
is one — the payment cap from §50 names the maximum, which a generic string
cannot — and falling back to `payment_failed`.

**After deploying:**

1. `prisma migrate deploy` must have run. Check:
   `\d "EventPayment"` shows `amountCents | bigint`.
2. Add a payment of **25 000 000** to a large invoice → it saves.
3. Add one of 50 000 000 to an invoice that big → it saves, and the invoice can
   then be closed (§49).
4. Set a deposit of 30 000 000 on the Events page → it saves.
5. Open any event, and the Invoices page: no 500s. (This is the bigint
   serialisation check — it fails loudly if `mapEventToExternalId` missed a
   field.)
6. Try to overpay → the refusal from §50 appears **as a message**, not as
   silence.

---

## §52 — Small Banquets: the third section (Part 1, the foundation)

A new section of the v-menu product beside Banquet and General Dining, run by a
new **SUPERVISOR** role at **`supervisor.v-menu.uz/<slug>`**. It offers the same
pages and capabilities the banquet admin app does — including the Tablet and
Summary pages and taking bookings — over **separate data**, in a look of its own.

### What is separate, and what is not

Separate: **halls, table packages, extra services and events**, plus the
section's own list of switched-off dish categories. Shared: **the dishes
themselves** — one `MenuItem` table, as before.

Every one of those four models gained a `section` column (`BANQUET` |
`SMALL_BANQUET`, defaulting to `BANQUET`), every query in those modules filters
on it and every write stamps it.

### Where the boundary is enforced

**On the server, from the caller's role.** `requireRestaurant` sets
`request.section` via `resolveSection(admin.role, …)`, and a role that is pinned
to a section keeps it whatever the request asks for — a supervisor sending
`?section=BANQUET` gets Small Banquets anyway. Only the platform roles
(CHIEF_ADMIN, MANAGER, OWNER), who already reach every restaurant, may name a
section. The rule sits in `requireRestaurant` rather than in a middleware of its
own precisely because a second middleware is one somebody forgets to mount on a
new route.

The detail / update / delete paths address a row by **id**, and an id is all the
caller supplies, so each re-checks the section and answers **404, not 403** — "not
yours" and "not there" have to look identical, or the status code enumerates the
other section's ids.

The three **unauthenticated kiosk endpoints** (halls, table packages, extra
services) have no role to derive a section from, so the kiosk names one. That is
a display choice, not a boundary: those lists are the restaurant's own public
menu furniture either way, and the bookings the kiosk creates are still stamped
by the server.

### Event numbers

Deliberately **not** re-sequenced per section: `eventNumber` stays unique across
the whole restaurant. Two bookings both called "13" in one venue is an
operational hazard — it is the number staff say out loud — and the unique
constraint is `[restaurantId, eventNumber]`, so allocating within one section
would collide with the other's numbers on every insert.

### The look

`.svr-theme` on the layout root redeclares **every** `--adm-*` token and restates
the shared primitives — jade on a deep forest ground, squared corners, a rail
down the leading edge of a card, an uppercase grotesque for titles, no aurora
blobs. Same mechanism `.cadm-theme` uses for food service, and it is what reaches
~40 unmodified pages at once. The layout adds a **vertical rail** of grouped
sections in place of the banquet app's horizontal tab bar with its "⋯" overflow.

It stays a **dark** theme on purpose: the admin pages carry a few hundred inline
light-on-dark literals no token reaches, so a light ground would have been
illegible in dozens of places and the fix would have churned the banquet product
too. The identity comes from hue, geometry and surface language instead.

### Two pages the section does NOT have

- **`/admin/users`** — the section has exactly one role at this stage, so there
  is nobody for a supervisor to create; and the roles a banquet ADMIN can create
  (EMPLOYEE, KITCHEN) are the *other* section's staff, which this one must not be
  handed. The page returns when the section gets staff of its own.
- **`/admin/restaurants`** — a tenancy screen, not part of running a section.

Both are asserted as deliberate omissions in `supervisorRoutes.test.ts`, so
adding either back is a one-line change there too.

### Who may create a Supervisor

**CHIEF_ADMIN and OWNER only** (`canManageSupervisors`), and an account is
refused without a restaurant — every page would fail on `requireRestaurant`
otherwise. The same rule **hides** the account from everyone else's user list: a
banquet ADMIN sharing a restaurant with a supervisor does not see it at all,
rather than seeing a row every action on returns 403 for.

There is **no module entitlement** for the section. Small Banquets ships
unqated; when it is sold separately, `MODULE_BY_ROLE` is the line that changes.

**Prerequisite — DNS, nginx and TLS.** `supervisor.v-menu.uz` needs an A record,
a server block, and the name added as a SAN on the `v-menu.uz` certificate.
**Nothing below works until that block exists** — the host 404s at the edge.

The block needs **nothing but** a document root and an SPA fallback: no `/api`
proxy and no `/uploads` alias. `VITE_API_URL` is an absolute origin baked into
the bundle and `getPhotoUrl()` derives `/uploads` from it, so this host never
proxies the API — it calls `api.v-menu.uz` cross-origin, which the API's
`cors({ origin: true })` and its `Cross-Origin-Resource-Policy: cross-origin`
header on `/uploads` already allow. `api.v-menu.uz` is the ONE block that talks
to port 4000; anything about body limits or CORS belongs there and nowhere else.

Create `/etc/nginx/sites-available/supervisor.v-menu.uz`:

```nginx
server {
    listen 80;
    server_name supervisor.v-menu.uz;

    root /var/www/restaurant;
    index index.html;

    # /<slug>, /<slug>/admin/halls, /<slug>/tablet … are all client-side routes
    # under a cosmetic slug. Without this, reloading on any of them returns a
    # 404 from nginx, because no such directory exists on disk.
    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

```bash
ln -s /etc/nginx/sites-available/supervisor.v-menu.uz /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx
curl -sI http://supervisor.v-menu.uz/registon | head -1   # expect 200, before TLS
```

Then reissue the certificate with **every name it already carries plus
`-d supervisor.v-menu.uz`** — certbot replaces the SAN list, it does not append,
so a name left out of the command is dropped and that host starts failing TLS
immediately. `certbot certificates` is the authority for what is currently
covered; take its `Domains:` line verbatim.

**After deploying:**

1. `prisma migrate deploy` must have run. Check:
   `\d "Hall"` shows a `section` column, and `\d "Event"` likewise;
   `\dT+ "AdminRole"` lists `SUPERVISOR`.
2. Every existing hall, package, extra service and event reads `BANQUET`:
   `SELECT section, count(*) FROM "Event" GROUP BY 1;` → one row.
3. **The banquet side is unchanged.** Sign in as a banquet ADMIN: the same halls,
   the same packages, the same bookings, the same gold. This is the regression
   that matters most — the section column touched four tables the banquet
   product lives on.
4. Chief Admin → create a SUPERVISOR, assigning a restaurant. Creating one
   *without* a restaurant must be refused.
5. Sign in as that supervisor → lands on `supervisor.v-menu.uz/<slug>`, in jade
   on forest, with the vertical rail.
6. Its Halls, Table categories and Extra services pages are **empty** — the
   banquet section's are not visible. Create one of each.
7. Name a hall exactly what a banquet hall is called → it saves. (This is the
   unique-key change.)
8. Take a booking through the supervisor's Tablet → Summary → Confirm. It appears
   on the supervisor's Events page and **not** on the banquet ADMIN's.
9. The dish list is the same on both sides — that is the one shared table.
10. Settings shows the supervisor **one** list, "Small banquets". Switch a
    category off there; confirm it is still on for banquets.
11. Sign in as a banquet ADMIN → the supervisor account is absent from Users.

## §53 — v-invite: orders from the price list, promo codes, Telegram inbox (**has a migration**)

Migration `20260913100000_invite_orders` — three new tables (`InviteOrder`,
`InviteOrderInbox`, `InviteOrderTelegramLink`). Additive; touches nothing existing.

**Before deploying — the new bot (optional):** in `apps/api/.env` add
`TELEGRAM_ORDER_BOT_TOKEN` (and optionally `TELEGRAM_ORDER_WEBHOOK_SECRET`,
`TELEGRAM_ORDER_BOT_USERNAME`). Without it, the **main** bot carries the order
inbox. `TELEGRAM_PUBLIC_URL` must be set either way or no webhook is registered —
`envFile.test.ts` refuses the deploy if an order token has no URL or no secret.

**After deploying:**

1. `\dt "InviteOrder*"` lists the three tables.
2. pm2 logs show `[telegram] order webhook registered at …/api/telegram/order-webhook/…`
   (only when a dedicated order token is set).
3. As SYSTEM_ADMIN open `v-invite.uz/settings` → "Telegram inbox for website
   requests" shows a code. Press **Open the bot** from the studio's group/phone →
   the bot replies "Connected to the v-invite studio inbox"; the chat appears in
   the list.
4. On `v-invite.uz/main#pricing` pick **Premium**, type `emir` in the promo code →
   it shows `EMIR`, "Code accepted", 800 000 struck, −200 000, **600 000**.
5. Type `NOPE` and leave the field → "We do not recognise that code"; Send does not
   submit.
6. Submit a real test with a code → confirmation shows the same figures; the
   Telegram message arrives with name, phone, category, code, price, discount,
   total; Notifications → "Website requests" shows it and the badge counts it.
7. Check Standard + code = 450 000 and Luxury + code = 1 100 000.
8. Delete the test order from Notifications.

## §54 — v-invite promo site: still covers, folded tier details, optional category (**has a migration**)

Migration `20260914100000_invite_order_optional_tier` — widens `InviteOrder`:
`tier`, `listCents`, `discountCents`, `totalCents` all become nullable. Existing
rows keep their values. Deploy it together with §53, which it builds on.

**After deploying:**

1. `/main` on a **phone** (or a 390px window): in the price carousel the cards on
   either side of the chosen one are visibly there (~30px each).
2. Each category card shows only marks, name, price and the choose button.
   **Show details** opens the description and the benefit list; the label becomes
   **Hide details**. Two cards can be open at once.
3. "Our work": each card shows the REAL cover of the invitation it opens — the
   gates, the doors, the lantern — not a name on a gradient. Nothing plays: no
   intro, no fade-in, no lift or veil on hover. The way in is the static 👁
   label in the footer. A card still shows its poster for the instant before the
   cover arrives, which is expected; it must not stay blank.
   Watch the network panel: `/main` must fetch NO template markup until you
   scroll to the gallery.
4. Leave the category unchosen, fill in **only** a name and a phone, and send.
   It goes through. The summary line says the category is not chosen and shows
   **no** price.
5. The Telegram message for that request reads `🏷 Категория: не выбрана` and
   `💬 Категорию и цену уточнить при звонке`, with no figures.
6. Clear the phone and press send → refused with "fill in your name and phone".
7. Type `EMIR` with no category → "code saved, discount applied once we agree a
   category", and still no figures.
8. Notifications → "Website requests": that request shows the category as not
   chosen and carries no price row. Delete the test rows.

## §55 — v-invite: the "on the cover" star retired, and silent covers (**has a migration**)

Migration `20260914110000_drop_promo_cover_slugs` — drops `InvitePromoShowcase.
"coverSlugs"`. Nothing else changes; the gallery order lives in `workSlugs`.

**After deploying:**

1. Open `/main` with the sound up. **Nothing plays.** Previously the gallery's
   invitations started their music on arrival, several at once.
2. Open one invitation from the gallery → its music still works there, on the
   tap, exactly as a guest gets it. (This is the half that must NOT have been
   broken by the fix.)
3. SYSTEM_ADMIN → the promo showcase screen: the ★ / ☆ "В начало" button is gone
   from every row, as is the "Shown first" panel above the list. The ↑ / ↓
   arrows remain and are now the only thing deciding order.
4. Drag a row to the top, save, reload `/main` → the gallery leads with it.
5. `\d "InvitePromoShowcase"` no longer lists a `coverSlugs` column.
6. A previously starred invitation is no longer pulled to the front — it sits
   wherever the list order puts it. Re-order with the arrows if wanted.

## §56 — Small Banquets: the SMALL_KITCHEN role (**has a migration**)

Migration `20260915100000_admin_role_small_kitchen` — one statement,
`ALTER TYPE "AdminRole" ADD VALUE IF NOT EXISTS 'SMALL_KITCHEN'`. No table is
touched and no row changes; which section a request belongs to is derived from
the role in `utils/section.ts`, so the whole feature is one enum value plus code.

The role is the banquet `KITCHEN`'s counterpart inside Small Banquets: the same
three pages (events, calendar, devices), no kiosk, over the section's own
bookings. It signs in at `supervisor.v-menu.uz/<slug>`, beside the supervisor.

**After deploying:**

1. Chief Admin → Users → create a `SMALL KITCHEN (SMALL BANQUETS)` account and
   assign it a restaurant. The restaurant picker must appear; creating one
   **without** a restaurant is refused.
2. Sign in as it on `v-menu.uz`. You land on `supervisor.v-menu.uz/<slug>`, NOT
   on the banquet app.
3. The shell is the **jade** Small Banquets theme, the badge reads "Малая кухня"
   / "Small Kitchen" / "Kichik oshxona", and there is **no Tablet link** — the
   same three links a banquet Kitchen has.
4. The events list shows the section's bookings **only**. Cross-check against a
   `SUPERVISOR` on the same restaurant: same list. Then open the banquet ADMIN
   for that restaurant — its events must be a different set, and none of them
   may appear for the small kitchen.
5. Open a booking: the dish breakdown is the Kitchen's view (the package's own
   dishes listed), matching what a banquet KITCHEN sees on its side.
6. As a **banquet ADMIN** for that restaurant, open Users: the small-kitchen
   account (and the supervisor) are **not listed**, and `SMALL KITCHEN` is not
   offered in the create dropdown. Both are the other section's staff.
7. A restaurant with `moduleBanquet` **off**: the small-kitchen account still
   signs in. (It must not borrow the banquet module's entitlement — that is the
   one gate deliberately not copied from KITCHEN.)
8. The account cannot delete users or reach any admin page: typing
   `/admin/menu` on that host lands back on the events list.

## §57 — Small Banquets: the floor map (**has a migration**)

Migration `20260917100000_floor_map`:

- `Hall` gains `kind` (`'HALL'` default, or `'OUTDOOR'`) and four nullable map
  columns (`mapX`, `mapY`, `mapWidth`, `mapHeight`). Every existing hall stays a
  hall with no position; the map lays unplaced halls out by itself.
- New table `FloorTable` (number, seats, shape, position, rotation), hanging off
  a hall with `ON DELETE CASCADE`. It carries no restaurant or section of its
  own; both are reached through the hall.

The supervisor's main page (`supervisor.v-menu.uz/<slug>/`) is now the **map**,
and the events list moved to **`/events`**. New API: `/api/floor-map`, limited
to SUPERVISOR, CHIEF_ADMIN and OWNER.

The real floor plan (restaurant and hall names on a photo) is still to come.
Until then, what gets drawn is whatever the supervisor sets out.

**After deploying:**

1. Sign in as a SUPERVISOR. You land on the **Map**, first in the rail;
   **Events** is directly under it and still lists the section's bookings.
2. Every Small Banquets hall that already existed is on the map, laid out in a
   row. No banquet-section hall appears (cross-check the names against the
   banquet ADMIN's Halls page).
3. Press **Edit map**, then **Add area** → type **Outdoor area**, name and
   capacity → Create. It appears with a dashed outline, clear of the others,
   and is now also listed on the section's Halls page.
4. Select an area → **Add a table here**. A table "1" with four chairs appears.
   Press **+** on Seats: a chair is added on the map at once, and at six seats a
   chair appears at each end.
5. Drag a table: it moves and **stays there after a page reload**. Drag it onto
   another area: it moves there (the Area picker in the panel follows). Drag it
   off the map: it stops at the edge of its own area.
6. Drag one table onto another: both are outlined **red** and the panel explains
   why. That is a warning, not a refusal.
7. Rename a table to a number already used in the same area: the change is
   refused with a message and the old number comes back. The same number in a
   different area is accepted.
8. Drag an area by its name strip, and resize it from the corner. It will not
   shrink smaller than the tables standing in it. Reload: the positions hold.
9. Delete an area from the panel: it disappears from the map **and** from the
   Halls page, taking its tables with it.
10. Calendar → open a day → **edit** on a booking: it opens the booking on
    `/events`, not the map.
11. As a SMALL_KITCHEN and as a banquet ADMIN, `GET /api/floor-map` answers
    **403**. Neither app shows a map.
12. On a phone: the map opens zoomed in and scrolls inside its frame, and the
    page itself does not scroll sideways. A table can be dragged by touch in
    edit mode, while in view mode a swipe scrolls instead of moving tables.

## §58 — Floor map: one map per area, resizable tables, Sangizar's "Street" (**has a migration + a one-off script**)

Migration `20260919100000_floor_map_per_area` (after §57's `20260917100000_floor_map`):

- `Hall` loses `mapX` / `mapY` (positions on the old shared canvas — meaningless
  now that each area has its own map) and gains `mapFeatures JSONB DEFAULT '[]'`
  (the drawing under the tables).
- `FloorTable` gains nullable `width` / `height`. Null keeps the size derived from
  the seats, so every existing table looks exactly as before.

**Then load Sangizar's plan** on the server, from `Restaurant-system/`:

```
# 1. Check it finds the right restaurant — writes nothing:
npm run import:floor-plan -w @banquet/api -- --restaurant "Sangizar" --dry-run
# 2. Load it:
npm run import:floor-plan -w @banquet/api -- --restaurant "Sangizar"
```

- If the name does not match, the script lists every restaurant; copy the exact
  name, or pass the id. Two matches → it lists both and stops.
- The area is created as **"Street"**, an outdoor area in the **Small Banquets**
  section. `--name "Улица"` names it differently.
- Running it again is safe: an area that already has tables is left alone unless
  `--replace` is given (which replaces its drawing and ALL its tables, including
  any the supervisor moved since).

**After deploying:**

1. As Sangizar's SUPERVISOR, open the Map. There is a tab per area; **Street** is
   one of them. Open it: the Terrace, Stage, Bungalow, pool, Dessert bar, New hall
   and the two labels are drawn, with 73 numbered tables — none outlined red.
2. The URL now carries `?area=…`; reload — still on Street.
3. **Edit map** → select a table: a handle appears at its corner. Drag it — the
   table resizes, its chairs spread along it, and it cannot be dragged smaller
   than its chairs need. **Automatic size** in the panel puts it back.
4. On a resized table press **+** several times: chairs are added and the table
   grows to take them.
5. Drag a table; **Add table** (placed clear of the pool); delete one. Reload —
   everything holds.
6. Drag the map's bottom-right corner: the area gets bigger. Reload — it holds.
7. **+ Add area** (at the end of the tabs, in edit mode) → it gets its own tab
   and opens on it, empty, at the default size for its kind.
8. Any hall made on the Halls page appears as a tab too, with a map of the
   default size.
9. On a phone: the tabs scroll sideways, the map opens zoomed and scrolls inside
   its frame, and the page itself does not scroll sideways.

## §59 — Shell settings: the tablet's and the catering site's effects (**has a migration**)

Migration `20260920100000_shell_settings` adds seven columns to `Restaurant`:
`tabletAnimations` · `tabletMusic` · `tabletTrail` and `cateringAnimations` ·
`cateringMusic` · `cateringTrail` (all `DEFAULT true`) plus `cateringParticles`
(null = none). The defaults are what both surfaces already did, so **nothing
looks different after the deploy** until somebody saves a setting.

New API: `GET/PUT /api/shell-settings`. The main admin reaches the tablet's
settings, the food admin the catering site's — decided from the role on the
server.

**After deploying:**

1. As a banquet ADMIN, open **Settings**: below the category list is **Shell
   settings → Tablet**, with four options, all on and particles "None".
2. Switch **Music** off → Save. Open the tablet: the welcome screen no longer
   starts music and there is no music button.
3. Switch **Block appearance animations** off → Save. On the tablet, dishes and
   panels appear at once instead of fading and rising in — and **every card is
   visible** (nothing blank).
4. Switch **Cursor trail** off; choose **Snow** for particles → Save. The tablet
   has no trail and snow falls.
5. As the **Food Admin** of the same restaurant, open Settings: the block reads
   **Catering site**, and it is still all on — the tablet changes above did not
   reach it. Turn its music off and pick particles; check `v-menu.uz/<slug>` and
   `test.v-menu.uz/<slug>` follow — and that the tablet has not changed back.
6. As the Supervisor, Settings shows **no** shell block (their kiosk follows the
   main admin's tablet settings).
7. A restaurant whose manager portal set a custom particle image: the tablet
   block shows "Custom image" as the current choice, and keeps it until another
   kind is chosen.

## §60 — Dishes per system: categories that really switch off, single dishes, separate prices (**has a migration**)

Migration `20260921100000_menu_per_system` on `MenuItem`:

- adds `priceCentsSmallBanquet` and `priceCentsCatering`, **filled from today's
  `priceCents`** (which stays as the banquet price), so every price is unchanged
  on the deploy;
- adds `disabledBanquet` · `disabledSmallBanquet` · `disabledCatering`, all false.

**After deploying:**

1. As the banquet ADMIN, Settings → switch off a category (e.g. Desserts) →
   Save. It is gone from the Menu, Additional and Table categories pages, and
   from the tablet — including from inside table packages on the tablet.
2. As the Food Admin, the same category is still on the Menu page and on the
   catering site. Switch one off there; the banquet side is unaffected.
3. Settings → open a category's "N dishes" chip → tick one dish → Save. That
   dish is gone from the banquet pages and tablet; its category and the other
   dishes remain. Untick → Save → it is back.
4. As the Supervisor, switch off a category → Save → reload Settings: it
   **stays** switched off (it used to be dropped silently on every save).
5. As the banquet ADMIN, change a dish's price on the Menu page. The catering
   site and the Food Admin's Menu page still show the old price; the tablet and
   the banquet PDF show the new one. Then change it as the Food Admin: the
   tablet does not change.
6. A catering order priced after step 5 uses the catering price; a small-banquet
   booking uses the supervisor's.
7. Opening a table package in the banquet admin still shows every dish it had,
   switched off or not — saving it does not drop them.

## §61 — The floor map remembers how each area is meant to stand (**has a migration**)

Migration `20260922100000_floor_map_default_layout` adds two **nullable**
columns to `Hall`: `defaultLayout` (JSONB — the saved snapshot) and
`defaultLayoutAt`. Nothing has a default until somebody saves one, so the
deploy changes nothing on screen.

**After deploying**, as the SUPERVISOR at `supervisor.v-menu.uz/<slug>`:

1. Open the map → an area → **Edit map**. The panel now has a *Default layout*
   block reading "No default saved yet".
2. Arrange the area the way it should normally stand → **Save this layout as
   the default**. The block shows the date and time; the view-mode facts list
   shows it too.
3. Move a table, resize another, add a third, delete a fourth. Then **Revert to
   the default** → confirm. The area comes back exactly as saved, and the table
   added in this step is gone.
4. Resize the area's map (corner handle) and revert again: the map size comes
   back too, and so does the drawing on a venue that has one.
5. Switch to another area: its own block still says nothing is saved, and
   **Revert to the default** is disabled there. Reverting the first area did
   not touch the second one's tables.
6. Saving again over an existing default asks first, and the new layout is what
   a revert then restores.
7. Sangizar's "Street": after importing the plan (§58), save it as the default
   straight away — that is the layout the venue goes back to after an evening.

## §62 — The Small Banquets kiosk: its own look, and a General Dining session (**no migration**)

Web only. Nothing on the banquet kiosk (`v-menu.uz/tablet`) changes, and no
existing booking is affected.

**After deploying**, signed in as the SUPERVISOR at `supervisor.v-menu.uz/<slug>`:

1. Open the kiosk. Past the welcome screen it now asks **"What kind of evening
   is this?"** — two cards. The whole kiosk is jade on forest, with squared
   cards and tracked headings, not the banquet gold. Check it on a phone too:
   the two cards stack.
2. The chooser appears only when the restaurant has **moduleCatering** on. With
   it off, the kiosk opens straight into the banquet flow as before.
3. **Banquet** → the section's existing flow, unchanged: area, table package,
   courses, Additional dishes, running total, prices on the summary.
4. **General dining** → straight to the summary. It has **no** pricing block,
   no event type, no Additional Services section and no dish list — only the
   contact fields, date, time, head count and notes. Confirm is disabled until
   the name, phone, date, time and head count are filled, and it names which is
   missing; it never asks for an area or a package.
5. Confirm a dining booking → the confirmed screen shows **no Additional
   Services button**, even on a restaurant that has `moduleAddons`.
6. "Start again" from there, or Back from a dining summary, returns to the
   chooser rather than to a menu.
7. On the Events list the dining booking appears as a normal **Reservation**
   with no hall and no package; `menuConfig.sessionKind` is `"dining"`.
8. Sign in as a banquet `EMPLOYEE` at `v-menu.uz/tablet`: no chooser, gold
   palette, everything exactly as before.

## §63 — Bookings on the floor map (**has a migration**)

Migration `20260923100000_floor_bookings`: adds `Event.wholeHall` (default
false) and the `EventFloorTable` join. Both additive — every existing booking
holds no tables, so no map shows anything as taken until somebody books one.

**After deploying**, as the SUPERVISOR at `supervisor.v-menu.uz/<slug>`:

1. **The kiosk, banquet session** → past the table package, a *Where will you
   sit?* section: indoor/outdoor chips, a tab per area, the plan. Tap a table →
   it fills in the section's jade and shows `6/6`; the stepper below adjusts
   the guests. The summary's head count becomes a readout of the total.
2. **The kiosk, general-dining session** → the same section on the summary.
3. Confirm. On the Events list the booking carries that head count, and the
   hall it is in.
4. **The admin map** (`/`) → the date bar above the plan. On the booking's day
   the table is grey with the customer's name on it; on any other day it is
   free. Click it → the booking's details in the panel, with **Open the
   booking**.
5. Take a second booking on the **same table and day** from the kiosk: refused,
   naming the booking that holds it (`#7 (Karimov)`).
6. **Whole venue**: on a day with nothing booked, *Reserve the whole area* is
   offered; with one table held it is disabled and says why. Reserve it, then
   try to book a table there the same day — refused.
7. **Cancel** that booking on the Events page → the map shows the tables free
   again the same day.
8. **Schedule** → a month either side of the chosen day, past bookings greyed.
   Picking one jumps the map to its day and area.
9. **New booking** → pick tables on the plan, fill in the name and time, create.
   It appears on the map at once. With no tables picked it takes the whole area.
10. **Download the plan (PDF)** → a landscape sheet: the area's map for that
    day, taken tables filled with `seated/capacity`, the day's bookings beside
    it with time, name, tables and phone, and a Free/Reserved legend. Check it
    photocopies legibly in black and white.
11. **Edit map** → the occupancy colouring disappears while the furniture is
    being arranged, and comes back on Done.

## §64 — Seating cap, nightly layout reset, kiosk fixes (**has a migration**)

Migration `20260924100000_floor_daily_reset`: adds `Hall.lastLayoutResetDay`,
nullable. Every area reads as "never reset", so the first sweep after the
deploy puts each area **with a saved default** back to it — areas with no
default saved are untouched. Save the defaults you want before deploying, or
expect the first reset to do nothing.

**After deploying:**

1. **Back** — on the Small Banquets kiosk, pick Banquet, reach the event-type
   step, press Back: it returns to the "what kind of evening" question, not out
   to the floor map. On a restaurant with one event type, Back from the table
   list does the same. The banquet kiosk is unchanged (Back still leaves).
2. **The dining map is large** — in a general-dining session the plan takes
   most of the screen and is scaled up; the banquet session's stays a card.
3. **The seating cap** — set a guest count of 10 on the summary, then seat
   tables on the map: the steppers stop at 10 in total, tapping a further table
   seats it only up to what is left, and at 10 the section says every guest is
   seated. Confirm is blocked while the tables seat more than the count.
4. Confirm that a request seating more than the count is refused by the API
   too (a stale tab): the message names how many over it is.
5. **With no guest count typed** (a dining booking), the tables supply the
   figure exactly as before.
6. **The nightly reset** — save a default for an area, move some tables, then
   wait for the sweep (or restart the API and wait a minute). The area is back
   to its default, and `pm2 logs` shows `[floor-map] put N area(s) back`.
7. **It does not cancel bookings** — book a table for tomorrow, move it, add an
   extra table and book that too, then let the reset run. The booked tables are
   still booked; an extra table that is booked is KEPT and named in the log
   (`kept booked table(s): 9`); an unbooked extra is removed.
8. It runs **once a day**: a second sweep the same day changes nothing.
9. **Admin spacing** — the floor map's day bar is a bordered strip with the
   legend at its end, dropping to its own line under 900px.

## §65 — Bookings without tables on the map, the map on the Summary, the printed sheet in three languages (**no migration**)

Web + API code only. Nothing to migrate and no script to run.

**What changed, in one line each:** a booking that names a hall and no table —
which is every booking made on the Events page — is now ON the map instead of
invisible; the floor plan has moved to the Summary page for banquet evenings
too and fits its section; every time on the map and on the sheet is the
restaurant's own rather than UTC; the printed plan embeds a Cyrillic font, is
translated whole, and distinguishes a part-filled table from a full one; and the
Small Banquets kitchen sees the dishes and the tables its cooks are plating for.

**After deploying:**

1. **A booking with no tables shows up.** On the Events page (as the supervisor)
   create a booking for today naming a hall, with no tables. Open the floor map
   on that hall: an amber strip says "Bookings here with no tables yet: 1" and
   lists it with its time and head count. Every table in the room is still free
   and still bookable — it holds none.
2. **Assign its tables.** Click the row, press "Assign tables", pick tables on
   the plan, Save. The strip goes, the tables draw as taken with that party's
   name, and the booking on the Events page is otherwise untouched — same head
   count, same phone, same notes.
3. **The steppers stop at its head count.** A booking for 10 cannot be seated
   past 10 from the map; the API refuses it too.
4. **The whole area is refused over one.** While a hall-only booking stands for
   that day, "Take the whole area" is unavailable on the kiosk, and creating a
   whole-area booking from the map is refused by name (`#N (Customer)`). One
   individual table in the same room still books fine.
5. **Times read correctly.** A booking made for 19:00 shows 19:00 on the map's
   booking card, in the Schedule and on the printed sheet. Before this it read
   14:00 — five hours early, in the middle of lunch.
6. **The map is on the Summary, for both sessions.** On the Small Banquets
   kiosk pick Banquet: the menu page no longer has a floor plan, and the Summary
   has one directly under the date and time. With no date entered it says to
   enter one rather than drawing a plan of today.
7. **It fits.** The plan fills the width of its section and is not dragged
   sideways to find a table. On a phone (under 700px) it is deliberately wider
   than its frame and scrolls — a fitted plan draws a four-top 28px wide there.
8. **Pricing has moved down.** The Summary is one column: customer details, the
   map, the event overview, dishes, services, then pricing, then the actions
   last. Nothing is sticky.
9. **The printed sheet.** With the admin in Russian, download a hall's plan:
   the heading, legend, list and every Cyrillic name are readable text, not
   random glyphs. Switch to Uzbek and English and download again — the whole
   sheet changes language each time.
10. **Part-filled tables.** Seat 3 guests at a table for 10 and print: that
    table is shaded rather than solid, carries `3/10`, its booking line says
    "7 seats free", and the legend has three entries. Photocopy it in black and
    white — the three tones still read apart.
11. **A booking with no tables is on the sheet**, under "No tables assigned
    yet", with its time, head count and phone.
12. **The Small Banquets kitchen.** Sign in as a `SMALL_KITCHEN` account: each
    booking card lists the table package's dishes and heads the rest
    "Additional dishes", exactly as the banquet Kitchen does, and names the
    tables the party sits at (or says they are not assigned yet). Check the
    banquet `KITCHEN` is unchanged.

## §66 — The kitchens' list, and part-filled tables on the map (**no migration**)

Web-only. Nothing to migrate and no script to run.

**After deploying:**

1. **The room, on every kitchen card.** Sign in as `KITCHEN` (and again as
   `SMALL_KITCHEN`): each booking's hall is a badge beside its number, and a
   booking with no hall says "not selected" instead of showing nothing.
2. It is read off the booking, so it is still named if the halls request is slow
   or the hall has since been deactivated.
3. **Dishes in collapsible categories.** Both kitchen roles: the package's
   dishes and the additional ones are grouped, closed to start, each row showing
   "N dishes · M portions". Pressing one opens it; "Expand all" / "Collapse all"
   does the block. Open a group, change a filter, and confirm it stays open.
4. **Served courses first** — hot appetizers, first, main, third — in that order,
   marked with a spine, matching the order of the PDF from the same card.
5. **Portions, not servings.** On a banquet for 200, a hot appetizer reads
   × 200, and a salad reads the servings the package declares. Download the PDF
   from the same card: the two figures agree.
6. **Search by booking number.** Type `12`: the list narrows to 12, 120, 1234…
   `#12` and ` 12 ` work the same. The count above the list reads "N of M
   bookings" while anything is narrowing it, and "Clear" appears.
7. **Filters and sorting.** "Today" shows only today's bookings — check one
   booked for 23:30 tonight is in it, not tomorrow. "Today and later" includes
   today. Status and hall narrow as expected; the hall picker lists only halls
   that bookings actually use, and is hidden when there is only one. All five
   sort orders work.
8. **Nothing matching** says so, and differently from an empty restaurant.
9. On a phone the filter bar is two fields per row, not five stacked.
10. **Part-filled tables on the supervisor's map.** Book 3 guests onto a table
    for 10 for today. On the floor map that table is a LIGHTER fill than a fully
    seated one, its caption reads `3/10`, the legend has three swatches and the
    day bar says "part-filled: 1".
11. **Clicking it** opens the booking with "3 of 10 seats taken" and "7 seats
    still free" at the top of the panel. Click a fully seated table: no spare
    seats are offered. Click a free one: the panel says Free, not "0 of 10".
12. A whole-area booking's tables read as full, and offer no spare seats.

## §67 — The owner's Reports page (**no migration**)

New: a fourth tab in the owner's cabinet with profit and loss, dining areas, the
dish table and staff, plus five read-only endpoints under `/api/reports`. No
schema change — everything is read from tables that already exist.

Sign in as an **OWNER** at `cabinet.v-menu.uz` and open **Reports**.

1. **The restaurant picker** lists every restaurant that owner owns, and "All my
    restaurants" rolls them together. Pick one: every figure on every tab changes.
2. **The window.** 30 / 90 / 365 days and a custom range. Set a custom range
    ending today and confirm **today's** takings are in it — a window that stopped
    at midnight would drop the day. Reverse the dates: the report swaps them
    rather than going blank.
3. **The headline** is net profit, green, with the margin beneath. Force a loss
    month in the ledger and confirm the figure goes red and reads "Net loss" —
    it must never be floored at zero.
4. **Revenue and spending by month** shows two bars per month, and every month in
    the window has a column even if the restaurant was shut. Hover one: the
    tooltip names the month and both figures.
5. **Profit and loss by month** draws losses BELOW the zero line in red. Check a
    small loss beside a large profit: the loss bar must be short, not half the
    chart — both arms share one step.
6. **Bookings are NOT in the profit figure.** Add up a month's bookings and
    confirm the revenue figure is not that plus the ledger. The panel says why.
7. **"N bookings cannot be in the ledger"** appears when a day has two bookings
    in the same sitting (morning / afternoon / evening). Make two evening
    bookings on one day to see it.
8. **A restaurant with no Restaurant Manager** shows the amber "no expense
    ledger" notice and no profit — not a flat zero. Create a manager for it and
    the notice goes.
9. **Day expenses.** Enter a day-level additional expense in the ledger. It
    appears under "What was spent on" and LOWERS the owner's profit — the
    Restaurant Manager's own day total will still not include it, and the note on
    the panel says so. Confirm the two figures differ by exactly that amount.
10. **Dining areas.** Each hall shows bookings, guests, fill %, invoiced,
    collected and still owed, in both sections. The blue notice states that
    spending is not recorded per area — check no per-area profit is shown
    anywhere. Bookings with no hall appear as a "No room named" row.
11. **Menu.** Every dish with all three prices side by side; a price switched off
    for one system is struck through with "off" beside it. Change the banquet
    price of a dish in the admin app and confirm only the banquet column moves.
    The page is read-only — there must be no way to edit a price from here.
12. Search a dish by name, filter by category, and try all four sort orders. The
    count reads "Showing N of M".
13. **Staff.** Waiter rows show orders, revenue, average order, tables and the
    last order. Close an order as a Food Employee and confirm it appears. Delete
    a waiter account: their closed orders stay, as one "Former staff" row — the
    per-waiter figures must still add up to the restaurant total.
14. **A phone (390px).** All four sub-tabs are visible as a 2×2 grid — none
    hidden behind a scroll. No chart is cut off at the right edge, no month label
    is clipped, and the wide tables scroll sideways within their panel while the
    page itself does not scroll sideways at all.
15. **A CHIEF_ADMIN** can open the same endpoints; any other role gets 403. An
    owner asking for a restaurant they do not own gets **404**, not 403.
16. The Reports chunk is fetched only when the tab is pressed, and the four
    sections each fetch only when opened (check the network tab).
17. **The cabinet's own navigation on a phone.** At 390px the row of four tabs
    (Companies / Reports / Users / Devices) is replaced by a menu button at the
    top left. Press it: a panel lists all four, with a tick on the one you are
    on. Pick another and confirm the page changes AND the panel closes.
18. The button's label is the page you are on — check it changes to "Users"
    after picking Users. Switch the language to **Uzbek** (the longest labels)
    and confirm nothing is clipped.
19. **Dismissal.** The panel closes on Escape, on a tap outside it, and on
    picking a page. Pressing the button while it is open closes it — it must not
    close and immediately re-open.
20. **Above 720px the tabs come back** and the button disappears; there must be
    no width that shows both or neither. Check at 700 and 760.

## §68 — HEIC photos (**no migration**)

An iPhone photographs in HEIC and no browser but Safari draws one, so those
uploads have been landing on disk and showing as broken images. New uploads are
now re-encoded to JPEG; the ones already uploaded are converted when served.

**One new dependency** — `heic-convert` (pure JS/wasm, no native build, no system
package). `deploy.sh` runs `npm install`, so nothing extra is needed on the
server; just confirm the install picked it up.

1. **Upload a HEIC from an iPhone** on the Menu page's photo picker. It appears
    immediately — not as a broken image — and the stored URL ends in **`.jpg`**.
2. Check the file on the server: `ls apps/api/uploads/<restaurantId>/menu/` shows
    a `.jpg`, and `file <name>` says `JPEG image data`.
3. **The same photo through every other picker**: Halls, Table categories, the
    Photos page, a restaurant/company logo, a performer's avatar and gallery,
    extra-service photos, the Additional Services invitation form, and the guest
    **review** form on the catering site. All display.
4. **An already-uploaded HEIC now displays.** Find a photo that was broken before
    this deploy and open the page it is on — it draws. Its URL still ends in
    `.heic`; that is expected, the bytes come back as JPEG.
5. The first load of such a photo takes about 1.5 s; **reload and it is instant**
    (a `.jpeg-cache` directory appears beside the original). Confirm the photo
    picker still shows **one** copy of each photo, not two.
6. **JPEG and PNG uploads are untouched** — upload one of each and confirm the
    bytes on disk are identical to the file you chose.
7. **An AVIF still uploads and displays.** This is the regression to watch: AVIF
    is the same container as HEIC and must not be sent to the HEIC decoder.
8. **A damaged HEIC is refused with a clear message** ("This HEIC photo could not
    be read…"), not stored. Truncate a HEIC to a few hundred bytes to test.
9. **The server stays responsive during a big upload.** Send ten HEICs at once
    and load another page meanwhile — it must not hang. (The decode runs on a
    worker thread; on the main thread this froze everything for ~13 s.)
10. Check the API logs after step 8: there must be **no `Could not parse HEIF
    file` noise** — libheif prints that on stdout and the worker detaches it.
11. On a phone, confirm the file dialog actually OFFERS HEIC from every picker
    listed in step 3 — the four that used to send a bare `image/*` are the ones
    to check (performer avatar/gallery, extra services, Additional Services).

## §69 — Table status colours on the map and the printed sheet (**no migration**)

The three table states were two shades of the same blue-grey and a white. They
are now **taken = red, part-filled = yellow, free = unchanged**, on the
supervisor's floor map and on the PDF it prints.

1. **The map** (`supervisor.v-menu.uz/<slug>/`). Pick a day with bookings on it.
    A fully seated table is **red** with its number in white; a part-filled one
    is **yellow** with its number in dark ink; a free one is unchanged — dark
    with a gold outline.
2. **The legend in the day bar matches the plan.** Compare each swatch against a
    table of that state: they are drawn from the same values, so any difference
    means something has been hard-coded again.
3. **A table being picked for a new booking is still clearly its own colour.**
    Press "New booking", pick a free table, and check the gold it turns is not
    mistakable for a part-filled table's yellow with both on screen.
4. **Edit the map.** In edit mode no table is red or yellow — occupancy is not
    drawn there. Drag two tables until they overlap: the overlap warning outlines
    them in red, and that must be the only red on the screen.
5. **The PDF** ("Print the plan" for the same day). Taken tables are red with
    white numbers, part-filled yellow with dark numbers and a heavier outline,
    free ones open. The legend under the plan matches.
6. **Photocopy it, or print it on a mono printer.** The three states must still
    be three different shades — dark, light, white — and the number on the dark
    one still readable. This is the check that matters most; the colours were
    chosen so the copy survives.
7. Print in all three languages and confirm nothing about the legend shifted.
8. **The guest kiosk is deliberately unchanged** — its plan has no part-filled
    state and a guest-facing grid of red tables was not what was asked for. If it
    should follow, that is a separate change to `FloorPlanView`'s `--fp-*`.

## §70 — Several photos per hall, in both sections (**no migration**)

`Hall.photos` has existed for a while and **only the manager portal could ever
write it**, so a restaurant's own admin could attach exactly one photo to a room
while both public sites already drew a gallery from the column. The Halls page
now takes as many as thirty, in an order, and `photoUrl` is kept as a mirror of
the first — the cover — so every single-photo screen still shows the room.

1. **Banquet** (`banquet.v-menu.uz/<slug>` → Halls). In "Create hall", press
    **Upload from device** and pick **several files at once**. All of them must
    appear in the chosen strip, numbered, the first badged "Cover" — before this
    the picker kept one and dropped the rest.
2. Tick a few more from the library below. The tiles carry their **position**,
    not a tick, and the strip and the library agree about the order.
3. Press the **‹ ›** arrows on a photo. Moving one to the front changes which is
    badged "Cover". The arrows are dead at the two ends.
4. Create the hall, then confirm the create form's gallery is **empty** — eight
    photos of the room just made, still attached to the next one, is a mistake
    waiting to be saved.
5. **Edit** that hall. The editor opens with every photo it has. Add and remove
    some: there is no Save button here, so watch the autosave status go to saved.
6. **Remove every photo** and reload. The hall must come back with none — this
    is the one that used to fail silently (the payload left the key out, so the
    server kept the old photo).
7. **Small Banquets** (`supervisor.v-menu.uz/<slug>` → Halls): repeat steps 1–6.
    It is the same page over the section's own halls, so the behaviour must be
    identical. The **photo library is shared** with the banquet side — it is one
    restaurant's folder, not a per-section one, and that is pre-existing.
8. **The cover reaches the single-photo screens.** Check the hall row's thumbnail
    in the list (with a "+N" badge for the rest), the kiosk's hall picker and the
    booking form: each shows the cover, not a blank.
9. **The public gallery.** On `v-menu.uz/<slug>` → Halls, the card shows the
    cover with a count and the hall's own page lists every photo in the chosen
    order. Same on `test.v-menu.uz/<slug>`.
10. **The limit.** Choose thirty photos: the upload button goes dead and a line
    says why. A 31st tick is refused rather than evicting one already arranged —
    the API refuses the write at the same number.
11. **The manager portal** (`manager.v-menu.uz` → a restaurant → Halls) still
    works as before; it now writes the pair through the same helper.
12. **An iPhone HEIC still converts** (§68) when uploaded here — several at once.

## §71 — Two editors on the floor map: the table layout, and the drawing (**no migration**)

The map's one "Edit map" button is now two. **"Change table layout"** is
everything that button used to do — moving, resizing, adding and deleting
tables — and **"Edit map"** is a new drawing editor for the zones, the water,
the stage, the walkways and the standing text under them. Nothing on the API
changed: `Hall.mapFeatures` already had a schema, a PATCH, a place on the
printed sheet and a place in the default-layout snapshot, and no editor.

1. **The day view is unchanged** (`supervisor.v-menu.uz/<slug>/`). Pick a day
    with bookings: taken tables red, part-filled yellow, the legend, the
    schedule, "New booking" and the amber strip of bookings with no tables all
    behave as before. There are now **two buttons** in the top right.
2. **"Change table layout"**: drag a table, resize it by its corner, add one,
    delete one, change its seats, shape and area, rotate it, and drag the
    corner of the map. All as before. No table is red or yellow in here.
3. **"Edit map"**: the panel shows "Add a shape" with five buttons. Press
    **+ Zone** — a rectangle appears in the middle of the map and is selected.
4. Drag it. Drag its corner handle. Give it a **name** in the panel and drag the
    name itself somewhere else; press "Centre it" to put it back.
5. Pick a **colour**, both from the swatches and from the colour input. Confirm
    the input actually opens and takes a colour — it was read-only once.
6. Press **Outline**, then drag the corners where the walls really run. Press
    **+** and **−** beside "corners" and watch a corner appear on the longest
    edge and the last one go.
7. **+ Water** and **+ Stage**: the panel says no table is put there
    automatically. Then in the layout editor press "Add table" repeatedly and
    confirm none lands in the water. **Drag** a table onto a zone — that must be
    allowed, and the table must draw on top of the zone.
8. **The press goes to the right thing.** In "Edit map", press a spot where a
    table sits on a zone: the **zone** is selected. Leave the editor and press
    the same spot: the **table's booking** opens.
9. **Send back / bring forward**: draw a zone over a walkway, send the zone
    back, and confirm the walkway is visible again. The shape list in the panel
    is in that same order; press a row to select a shape the plan has covered.
10. **Clear a shape's name** and reload: the name must be gone, not blank. (An
    empty name is refused by the server, and the whole drawing is written at
    once, so this is the one that would have refused everything.)
11. **Delete a shape** — it asks first, naming it.
12. **The drawing reaches everything that already drew it.** Print the plan for
    the day: the new zones, their colours and their names are on the sheet.
    Open the Small Banquets kiosk and confirm the same shapes are under the
    tables there. Save the area's default layout, move things about, revert —
    the drawing comes back with the tables.
13. **Add an area** from the tabs (it is in "Edit map" now, not the layout
    editor) and draw in it. Switching areas must not carry a selection over.
14. **On a phone** (390px): both buttons are reachable, the five shape buttons
    wrap, and there is no horizontal page scroll in either editor.

## §72 — A dollar amount beside every price in the expense ledger (**MIGRATION**)

Every money field the restaurant manager types can now carry a second amount in
dollars: the per-guest price, the manual override of the guest revenue, and
every product / salary / additional-expense / service / day-extra line. The two
currencies are **never added together** — there is no exchange rate anywhere in
this product and deliberately no column for one — so every total, and every
balance, is a pair of figures.

**Migration: `20261012100000_ledger_usd_amounts`.** Seven columns, all
defaulting to 0 (the two overrides nullable), so a ledger already kept in so'm
is untouched and reads exactly as it did.

1. **Deploy, then check a ledger that has no dollars in it at all**
    (`rmanager.v-menu.uz` → Expense ledger). Open a day and a department:
    there must be **no dollar field anywhere**, no `$0.00` beside any total, and
    every figure must read exactly as it did before — this is the check that
    matters most, because most ledgers are so'm only.
2. The department overview has a new **"Dollar amounts"** switch. Tick it: a
    dollar field appears beside every amount, including the per-guest price, and
    each block grows an "Amount ($)" column header.
3. Type `150.25` into a product line's dollar field. The products total becomes
    `… so'm · $150.25`, the day's "Amount spent" follows, and **"Remaining"
    shows the two currencies separately** — it can be in profit in so'm and
    negative in dollars at once, which is the point.
4. Type `12,50` with a **comma**. It must be read as $12.50 — the ledger is
    typed on a layout where the comma is the decimal point.
5. Type nonsense (`abc`): the field must snap back and **nothing** must be
    saved. Then **clear** a dollar field: that saves zero, taking the amount off
    the line (the only way to remove one).
6. Go back to the overview. The switch is now **ticked and disabled**, with a
    tooltip saying why: a recorded dollar amount can never be hidden. Clear
    every dollar figure in the day and it becomes free again.
7. **The per-guest price in dollars multiplies by the same guest count.** Set
    100 guests, `$12.50`, and check the Booking total reads `$1 250.00`.
8. Tick **"Edit amount manually"**. Both currencies are seeded from their own
    multiplication — the dollar figure must not be left following the price
    while the so'm one is typed by hand.
9. **The day-extras page** (Additional expenses) has the same switch and the
    same field, and shares the one preference with the ledger page.
10. **The accounts page** shows both currencies on Budget / Spent / Remaining.
11. **The PDF.** Export a day with no dollars: the sheet must have **two**
    columns, exactly as before. Export a day with dollars: it has a third,
    "Amount ($)", with an em dash on lines that have none — and the so'm column
    must not have narrowed. Export a RANGE where only one day has dollars: every
    page must have the same three columns.
12. The per-department PDF page prints the dollar price per guest and the dollar
    guest revenue on their own info line, and the balance goes red when **either**
    currency is negative.
13. **The owner's Reports page** (`cabinet.v-menu.uz` → Reports → Profit and
    loss) for a period with no dollars: unchanged, no dollar figure anywhere.
    For a period with dollars: a dollar line under the net figure with its own
    margin, a dollar sub-line on Revenue and Spent, and three extra columns on
    the by-department table. **No chart changes** — two currencies cannot share
    an axis.
14. Print all three languages and confirm the new labels are translated.

## §73 — Both prices in the ledger, the kiosk's language, merging tables, and where the default layout lives

Five small things, in two places. **No migration.**

### The expense ledger lists both prices by default

§72 made the dollar column a switch that started OFF, and the one switch was in
the export toolbar of the department **overview** — so inside an open
department, which is the screen with the price fields on it, there was no dollar
field and nothing saying there could be. It now starts ON and the switch is in
both views; it is a way to put the column away rather than a way to find it.

1. **In a browser that has never seen this page** (or clear its site data):
    `rmanager.v-menu.uz` → Expense ledger. A dollar field sits beside every
    amount straight away, and an "Amount ($)" header over every block.
2. Open a department: the **"Dollar amounts"** switch is up there too, beside
    the back link. Untick it — every dollar field goes, on this page and on
    Additional expenses, and it stays that way after a reload.
3. Tick it again, type a dollar figure, leave the department: the switch is
    **disabled** with its tooltip, exactly as in §72. A recorded amount still
    cannot be hidden.
4. A ledger kept entirely in so'm still shows **no `$0.00` anywhere** — the
    fields are empty, the totals print one currency.

### The Small Banquets kiosk opens in the admin panel's language

5. Set the supervisor's app to **Russian** (`supervisor.v-menu.uz/<slug>`), then
    open the tablet. It must open in Russian — it used to open in Uzbek however
    the staff had set their own app. Try Uzbek and English too.
6. Switch the language **inside** the kiosk: that choice must stand for the rest
    of the visit, including across the menu and the summary and a reload.
7. Confirm a booking: the screen after it must still be in the language the
    guest was using, not back in the admin's.
8. **The "Which evening is this?" screen has language buttons** (top right,
    opposite Back). Press each: the question, both cards and the Back button all
    change language. This is the first screen a guest sees and had none.

### Merging tables on the floor map

9. `supervisor.v-menu.uz/<slug>/` → **"Change table layout"** → **"Merge
    tables"** (in the toolbar beside "Add table", and in the area's panel).
10. Tap three tables. Each is outlined and dashed as it is ticked, and the panel
    says **"One table of N seats"** with N the **sum** of their seats, the
    numbers being merged, and which number the merged table will keep (the
    first one tapped). Tap one again to untick it.
11. **While picking, a drag must move nothing.** Press a table and drag: it must
    not budge, and nothing must be saved.
12. Press "Merge into one table". One table stands where the group did, seating
    their total, selected — and its seat count, size and shape can be changed
    from the panel like any other table's. The area's "N tables · N seats" count
    follows.
13. **A diagonal row keeps its angle.** Merge two or three tables that are all
    turned the same way (Sangizar's row along the Bungalow): the merged table
    must lie along the row, not across it. Tables at different angles come back
    upright, which is correct.
14. **A booked table cannot be merged away.** On a day with a booking, note
    which tables it holds, then in the layout editor try to merge one of them
    into another: it is refused and **the refusal names the table**. Merging a
    booked table as the FIRST one picked is allowed — it keeps its row, so it
    keeps its booking; check the booking is still on the map afterwards.
15. Merge enough tables to pass **40 seats**: the panel says so before the merge
    and the merged table gets 40. Nothing is lost silently.
16. Leaving the editor, or switching area, drops the ticks.

### The default layout moved into "Edit map", and the nightly reset leaves the drawing alone

17. **"Edit map"** now carries "Save this layout as the default" / "Revert to the
    default"; **"Change table layout"** no longer does. Both still work from
    their new home, and a revert still asks first and names how many tables are
    standing there now.
18. **The sweep no longer undoes map edits.** With a default saved, redraw
    something in "Edit map" (add a zone, rename one, recolour one) and leave it.
    After the next UTC midnight — or by restarting the API and waiting a minute,
    which runs the sweep — the **tables** are back to the default and **the new
    zone is still there**. That is the change: it used to be wiped overnight.
19. An explicit **"Revert to the default"** still puts all three back — tables,
    map size and drawing — because that is a deliberate press.
20. Check the sweep's log still says which tables it kept for a booking.

## §74 — A booking's menu on the map, and two floors for one waiter (**MIGRATION**)

A Small Banquets booking taken on the floor map now asks what kind of evening
it is: a **banquet** (the usual table-package chooser) or **food service**
(dishes and portions, which become an ordinary floor order). The choice is
optional. Separately, the two food-service roles can switch which **work area**
they are serving — general dining or small banquets — which changes the look of
their screens and which orders reach them.

**Migration: `20261013100000_work_area_orders`.** `AdminUser.workArea` and
`Order.workArea`, both defaulting to `'DINING'` (what every account and every
existing order already is, so nothing is re-filed), plus `Order.eventId` with
an `ON DELETE CASCADE` to the booking and two indexes.

### The map asks what kind of evening it is

1. **Deploy, then `supervisor.v-menu.uz/<slug>/`** → "New booking". Fill in the
    name and time. Below the table steppers there are now three options:
    **Banquet**, **Food service**, **Decide later**, with a line saying the
    choice is optional.
2. **Decide later** (or leave all three untouched): the booking is created with
    the status **"Menu not selected"** — check it on the Events page, in the
    status column, and confirm the booking still holds its tables on the map.
3. **Banquet**: the kiosk opens on the table-package chooser, exactly as
    "Change menu" does from the Events page. Pick a package and some courses,
    confirm, and check on the Events page that the menu landed on **that**
    booking — not on a second one with the next number.
4. **Food service**: a dark-green dish basket opens for the booking just made.
    - the dish list is the **Small Banquets** menu at the **Small Banquets**
      price (compare one dish against `/admin/menu` in this app, not the
      catering one);
    - type `40` into a dish's portions field as well as using − / +;
    - the basket and the total are above the menu and follow every change;
    - add a note for the kitchen;
    - **Cancel**: the booking survives with no menu (the state in step 2). This
      must not delete anything.
    - **Place the order**: a confirmation names the booking and the portions.
5. **The Events page** now shows that booking's menu as **Food service** with
    every line (`40× Plov`) and the portion total. A banquet booking's menu
    column reads exactly as it did.
6. Delete a food-service booking from the Events page and confirm its order
    disappears from the floor (the cascade) rather than lingering.

### The waiter's two floors

7. **`food-admin.v-menu.uz/<slug>`** as a Food Employee. The header carries a
    **work-area switch** showing both floors with the current one pressed.
8. **Food service (the default)**: everything is exactly as it was — the
    monochrome look, "take an order by code", the call-waiter banner and
    acknowledge, "edit items", the alert badge on the Orders tab. **This is the
    check that matters most**, because that floor is in use today.
9. **Switch to Small banquets**: the whole workspace turns dark green, the code
    form goes, and a **"Waiting to be taken"** list appears with the party
    orders from step 4. A card carries the party's time, their name, the booking
    number, the room, the tables, the portions and the dishes — **no code, no
    call banner, no "edit items"**.
10. Press **Take**: the order moves to the active list with a Close button and
    nothing else.
11. **The two-hour rule.** Place an order for a booking **tomorrow**: it must
    NOT be at the top of the list, and the line under the list must say one
    more is waiting with when it will appear. Move that booking to within two
    hours (Events page) and confirm it appears.
12. Switch back to Food service: the party orders are gone and the dining ones
    are back. Neither floor ever shows the other's orders.
13. **The alert badge** is absent on the small-banquets floor — there is no
    guest device to call from.
14. **A manager can move somebody.** As the Food Admin, `/admin/users`: a Food
    Employee's row has a work-area picker. Change it and confirm the waiter's
    own screen follows **within a minute, without signing out**. A banquet
    ADMIN must see no such picker at all.
15. Check all three languages on the switch, the basket and the party cards.

## §75 — The map's booking act, and the floor as an assignment

Corrections to §74. **No migration.**

1. **`supervisor.v-menu.uz/<slug>/`** — **"New booking"** is now up with
    "Change table layout" and "Edit map", highlighted, and gone from the day
    bar. It disappears in either editor.
2. Press it. The instruction is a **callout** above the plan, not a grey line;
    **every free table on the plan carries a breathing accent ring**; a taken or
    part-filled one does not. Pick two — the callout names them and counts them.
    Hover the button before pressing: the same sentence is a tooltip.
3. The form now carries the **date**, above the time, defaulting to the day on
    screen. Change it: the **map moves to that day**, the occupancy redraws, and
    **the tables picked so far are dropped** (they were picked from another
    day's plan). Change the day bar's date instead — the form's follows.
4. **Pick "Banquet" and create.** The kiosk must open with the restaurant's
    halls, packages and dishes loaded — this was the bug: it opened empty.
    Finish a menu and confirm it lands on that booking (same number) on the
    Events page.
5. Re-check "Food service" and "Decide later" still behave as §74 describes.
6. **`food-admin.v-menu.uz/<slug>` as a Food Employee**: there is **no
    work-area switch** any more — their floor is shown as a **badge** with a
    dot, with a tooltip saying their manager sets it. Confirm it still says the
    right floor, and that it is never missing.
7. As the **Food Admin**, `/admin/users`: the per-waiter picker still moves
    them, and the waiter's own screen follows within a minute. A Food Admin may
    still switch **their own** (they are the manager).
8. **The two streams still do not overlap**: a party's order never appears on
    the dining floor and the reverse.
9. **But the statistics do span both.** Close an order on one floor, have the
    manager move the waiter to the other, and check `/stats` still shows that
    closed order in the waiter's own figures and in the restaurant's.
10. **The header on a phone** (390px and 360px): nothing overlaps, every button
    is comfortably thumb-sized, the two tabs are a full-width pair, and a long
    restaurant name ellipsises instead of pushing anything off the screen.
    Check it in both floors' colours and in all three languages.

## §76 — The booking flow's corrections, dish photos, and the waiter's call alert

Corrections to §74/§75 plus one new thing. **No migration.**

1. **`supervisor.v-menu.uz/<slug>/` → "New booking".** There is now a rule
    between it and the two editors. Press it.
2. **Everything the layout editor does is available**: drag a table, resize it
    by its corner, change its seats/shape/area, add a table — all while the
    draft stands, and the day's bookings stay coloured on the plan throughout.
3. **Select a table**: the panel shows it with a highlighted **"Reserve table
    N"** at the top, its full layout form below, and "Back to the booking"
    last. Press Reserve, then Back, and confirm the booking form lists it with
    a guest stepper.
4. Select a table **somebody else holds**: Reserve is disabled and the panel
    says which booking holds it. (On an "Assign tables" draft, fill the head
    count and check the other refusal appears instead.)
5. **Pick "Banquet" and create.** The kiosk must open **straight on the table
    packages** — no "Which evening is this?" screen — with the restaurant's
    halls, packages and dishes loaded.
6. Go to the Summary: **no floor plan**, and the name, phone, date, time, head
    count and room are already filled in. Confirm the menu, then **go back to
    the map and check the party still holds its tables** — this is the one that
    matters, because confirming used to release them.
7. From the **Events page**, "Change menu" on an ordinary booking: the kiosk
    still asks which evening it is (where that applies) and still shows the
    floor plan. Nothing about that path changed.
8. **Pick "Food service"** on a new booking: every dish is a card with its
    **photograph**, a chosen one is ringed with its portions on the corner, a
    dish with no photo shows a lettered tile, and tapping a photo opens it full
    size. Check it at 390px too — two cards across, no description, nothing
    clipped.
9. **The waiter's call alert** (`food-admin.v-menu.uz/<slug>`, dining floor):
    place a guest order from `test.v-menu.uz/<slug>`, claim it, then press
    "call waiter" on the guest's device. Within ~6s the waiter's phone must
    **sound two tones, vibrate, and show a banner at the bottom reading "Table
    7 is calling the waiter!"** with how long they have waited.
10. The banner appears on the **Statistics** tab too. "Open" goes to the orders
    list; the × silences the banner only — the badge and the card still say the
    table is waiting. Acknowledge on the card and the banner goes.
11. Two tables calling at once: the banner names the one that has waited
    **longest** and counts the rest. Acknowledge it, and the banner moves to
    the next.
12. Acknowledge a call, then have the same table call again: it must **sound
    again**.
13. On the **Small Banquets floor** there is no banner and no sound — there is
    no guest device to call from.

## §77 — Two display bugs in §76

**No migration.** Both were found in a browser, which is where they had to be.

1. **The dish basket's cards** (`supervisor.v-menu.uz/<slug>/` → New booking →
    Food service): nothing in a card may hang outside its frame. Check at
    1280px (three or four across), 768px and 390px (two across): the dish name,
    the price, the − / + stepper and the line total all sit inside the card's
    border, and no card overlaps the next. A very long dish name must clamp to
    two lines rather than widening its card.
2. The stepper's buttons are still comfortably tappable (44px tall, 40 on a
    phone) and the number field still shows two digits.
3. **The call banner** (`food-admin.v-menu.uz/<slug>`, dining floor, a guest
    pressing "call waiter"): it must read **"Table 12 is calling the waiter!"**
    and **"waiting 7 min"** — the real table number and the real figure, not
    `{table}` and `{minutes}`, which is what it printed before.
4. Leave it on screen for a minute: the figure must **advance** (it is
    recomputed every 30 s; the data itself does not change, so nothing else
    would move it).
5. Check 3 and 4 in all three languages — the bug was in the layout's
    translation helper, so every string it passes through was affected.

## §78 — A second bride and groom, in every wedding design

**No migration.** Nothing changes until somebody types a second pair, so this
deploy is invisible to every invitation already published — which is the first
thing to check.

1. **Nothing changed for a single couple.** Open an invitation that is already
    published, in each of the ten wedding designs: the hero, the envelope or
    gate card, the invitation card, the footer and the browser-tab title must
    read exactly as before, with no stray separator, no empty line and no gap
    where a second pair would go.
2. **The builder asks.** `v-invite.uz` → a wedding project → the form now has a
    **"Second couple · double wedding"** group under "Bride & groom", with the
    groom's box first. The designs that ask the first pair for formal names ask
    the second pair for them too; **Anor va atlas** also offers the second
    couple's two portraits, and **Oq fotiha** offers their two families in the
    families group.
3. **Type a second pair** and watch the preview: both couples appear, in the
    same size type, separated by a hairline rule — never by a second "&".
4. The **tab title** names both couples ("A & B · C & D"), and so do the
    envelope/gate card, the closing line and, in Keepsake, the calendar entry
    the "add to calendar" button writes.
5. **Type only ONE of the two second names**: the one name shows and there is
    **no dangling ampersand** beside it.
6. **Clear both second names again**: everything belonging to the second couple
    must disappear immediately, with no reload — the whole feature hangs off one
    class, and this is the half that is easy to leave switched on.
7. Check a long second pair on a **phone** (390px): four names must not push
    anything off the screen, and the page must not scroll sideways.
8. In **Anor va atlas** the couple section shows four portraits; a second couple
    with no photos uploaded shows the drawn placeholder, not a broken image.
9. In **Oq fotiha** the hero shows four names in the broken loaf, and the
    families section shows four households.
10. Switch languages on a double-wedding invitation: both pairs follow, and the
    word between each pair is the one that language uses.

---

## §79 — A food-service booking's dishes on the printed sheet, and the order sheet redrawn

**No migration.** Both halves are Small Banquets' food-service flow: the
document a booking is downloaded as, and the screen the order is composed on.

1. On the floor map, take a booking, choose **Food service**, order several
    dishes across several categories, and place it.
2. Open that booking on the **Events page** and download its **PDF**: every
    dish must be there, under its own category heading, with the portions that
    were ordered. Before this it printed the "Name | Quantity (pcs)" header and
    nothing under it.
3. The served courses (hot appetizers, first, main, third) lead the document in
    their own table, exactly as they do for a banquet; everything else follows.
4. The portions are the ones ORDERED — a hot appetizer ordered ten times says
    ten, not one per guest. The total at the foot is the order's own, not zero.
5. Download the same booking from the **kitchen's** page (SMALL_KITCHEN): the
    dishes must be on that copy too. It builds its own request body.
6. A **banquet** booking's PDF must be byte-for-byte what it was: package
    dishes, courses in serving order, paid Additional dishes inside their own
    category block.
7. Rename a dish in the menu, then download an older food-service booking: the
    sheet keeps the name **as ordered**. Switch a dish off for Small Banquets
    and download again: the dish still prints, under "Other dishes".
8. Compose a new order on the map: the **basket block above the menu is gone**,
    and the dishes fill the sheet. The order's portions and total are in the
    footer, which must stay on screen however far the menu is scrolled.
9. The **cart button is in the bottom-left corner**. Pressing it shows every
    chosen dish with its portions, the note for the kitchen, and the total;
    Escape and "Keep choosing" close it and the order survives both.
10. The **categories** run down the left on a desktop. Pressing one scrolls the
    menu to it and the pressed row stays marked as you scroll on; a category
    you have taken portions from carries the count.
11. On a **tablet (860px)** the categories become a scrolling row above the
    dishes, and on a **phone (390px)** the sheet fills the screen, the cart
    becomes a full-width bar and the two buttons share the row beneath it —
    neither wrapping to two lines.
12. Search for a dish: only matching categories remain in the rail, and the
    menu jumps back to the top rather than leaving you mid-list.

---

## §80 — The black screen on a phone: a page entrance that was a containing block

**No migration.** One line of shared CSS, so it reaches **every admin layout**:
`.adm-page-in` and `.adm-stagger > *` now fill `backwards` instead of `both`.
With `both` they kept a keyframe transform for ever, and an element with a
transform is the containing block for `position: fixed` children — so a
full-screen overlay inside any page was sized to the PAGE, not the screen.

1. On a phone, take a booking on the Small Banquets map, choose **Food
    service**: the dish panel must fill the screen. Before this it was a black
    screen — the dialog was as tall as the page and its card sat far below the
    fold.
2. Do it again with the map **scrolled down**: the panel still covers the
    screen, and the map behind does not move while you scroll the dish list.
3. Close the panel: the page is where you left it and scrolls normally again.
4. At full screen the panel is **opaque** — no page text showing through the
    dish grid or the cart bar.
5. **Check the other overlays in the admin apps**, which the same CSS change
    reaches: the reschedule dialog on the Events page, the kiosk's full-screen
    choosers, the photo lightbox and the Small Banquets map's own dialogs. Each
    must sit over the viewport on a long, scrolled page.
6. The route-change entrance itself must look unchanged: open each admin app
    and move between pages — the page still fades up by 14px, with no flash
    before it starts and nothing left half-transparent afterwards.
7. Card grids that stagger in (the dashboards) likewise: each card still
    arrives in turn and ends fully opaque.

---

## §81 — "La Dolce Vita": a fourteenth invitation design, and the cropping it was built around

**No migration.** A new rich template (`wedding-dolcevita`), its bundled
artwork in `apps/web/public/dolcevita/` (9.0 MB: thirteen plates and a 5.6 MB
film), one family added to the shared Google Fonts link in `index.html`
(Bodoni Moda, for the marketing card), and a new `fld_region` label plus the
design's three catalog strings in `vinvite/i18n.ts`.

The design is shaped like a magazine rather than an invitation: a masthead over
the opening film, a contents list behind a running folio, six numbered
chapters, a picture credit under every plate, the day set as letterpress
numerals, the particulars as an index with dotted leaders, and a reply COUPON
that unfolds out of the page instead of a dialog that covers it.

It deliberately has **no countdown block** — Chapter IV is this design's answer
to "when" — and **no venue/map block**, so the two pinned lists in
`templateCountdown.test.ts` and `templatePhotoSlots.test.ts` are unchanged.
Adding either is the obvious follow-up.

**Cropping was the second half of the job**, and most of the checks below are
it. Every plate is 16:9; `object-fit: cover` throws away whatever does not fit
its box, and a desktop is the wide viewport, so that is where it bit. Measured
in headless Chrome at 1920/1440/1280/860/390: on a desktop **nothing is heavily
cropped any more** — every plate shows 89–100% of its frame, against 45–56% on
the first pass.

1. On a **desktop**, scroll the whole invitation. No photograph is noticeably
    cut: the lane, the roses, the wide ceremony plate and the journal's square
    frame each show the whole subject. (These were the four that lost between a
    half and a third of the picture.)
2. The full-bleed interlude after Chapter I shows the **entire** frame on a
    desktop — the couple, the cliff and the horizon, not a band through the
    middle. It is taller than a screen at 1920px; that is deliberate.
3. **No horizontal scrollbar at any width**, and in particular at ~860px, where
    the interlude briefly pushed the page 132px wide during development.
4. Scroll past each parallax plate slowly (the door, the interlude, the hands,
    the aisle, the evening): **no band of background** appears along the top or
    bottom edge of any of them as they move.
5. On a **phone**: the cover's last line clears the language bar, the masthead
    does not wrap into the issue number, and "Enter now" does not print over
    the masthead rule.
6. The journal: sideways, pinned, driven by the page scroll on a desktop; a
    plain snapping scroller on a phone, with the frame number and its caption
    on separate lines in the narrow frames.
7. **Russian text must be set in a Didone, not in the system serif.** Bodoni
    Moda has no Cyrillic, so the stacks name Playfair Display and Montserrat
    after it for exactly those glyphs. Open it in ru and compare a heading with
    the same heading in en: different language, same kind of letter.
8. The reply coupon: open it from the finale, send a reply, see the petals and
    the thank-you; close it and the button returns to "Reply".
9. The language bar switches all three, including the picture credits and the
    chapter eyebrows — the chapter TITLES stay Italian on purpose.
10. On the marketing site: the design's card carries terracotta and is set in
    Bodoni Moda; its name, one-line description and full description all read
    in all three languages.

---

## §82 — "Wedding in Zermatt": a fifteenth invitation design, and what a film costs

**No migration.** Files: `apps/web/src/vinvite/templates/wedding-zermatt/`
(new), `apps/web/public/zermatt/` (new, 20 MB), `templates/index.ts`,
`templates/meta.ts`, `templateBrand.ts`, `i18n.ts`, `apps/web/index.html`, and
five pinned lists in the template tests.

`wedding-zermatt` is an alpine wedding drawn as a Swiss typographic SYSTEM: a
twelve-column grid, numbered sections headed in Switzerland's three languages,
an altitude printed in the margin beside every photograph, and the order of the
day set as a railway departure board whose rows flap down as it arrives. It has
a countdown and a venue block — unlike the design before it — so it joins the
pinned lists in `templateCountdown.test.ts` and `templatePhotoSlots.test.ts`,
and the venue plate is the one photograph the honoree can replace.

**It ships TWO films, 16.8 MB of the 20 MB bundle** — a landscape cut and a
portrait one. Only ever one is downloaded, chosen by the aspect ratio of the
screen, and the portrait cut is why a phone sees the whole opening shot rather
than a quarter of it.

1. On a **desktop**, scroll the whole invitation. No editorial plate is
   noticeably cut — measured, every one of them shows 99% of itself at 1920,
   1440, 1280, 860 and 390px.
2. **No horizontal scrollbar and no element spilling its parent at any of those
   five widths.** The departure board collapses to two rows per entry under
   620px rather than scrolling sideways.
3. The four viewport-filling scenes — the opening, the meadow, the dusk
   interlude and the last frame — **turn with the screen**: on a phone each one
   is a PORTRAIT photograph filling the display, not a landscape one cropped to
   a slot. Rotate the phone and the opening film swaps cut without restarting.
4. Scroll slowly past the three moving scenes: **no band of background** along
   the top or bottom edge as they drift.
5. **The film may legitimately not play at all.** Both cuts are HEVC, as are
   the films in the four designs before this one. Safari plays them; Chrome
   plays them only where the platform provides a decoder (Windows with the HEVC
   extension, most Android hardware); plain Chrome on Linux and Firefox cannot.
   This design ASKS before fetching, so on those browsers the opening is the
   poster frame of the same shot and **nothing is downloaded**. Check the
   network panel on a desktop Chrome: either the film is fetched and plays, or
   no mp4 is requested at all. A download that ends on the poster anyway is the
   failure.
6. Press a menu item: the section lands **below** the fixed masthead, not under
   it. On a phone the menu is full-screen and Escape closes it.
7. The departure board: the column headers **are visible** and the rows flap in
   when the table reaches the screen, not before.
8. The countdown holds at zero rather than vanishing or going negative, and the
   four labels read in all three languages.
9. **Russian must be set in a Didone, not in the system serif.** Instrument
   Serif has no Cyrillic, so the stack names Playfair Display after it for
   exactly those glyphs. Compare a heading in ru with the same heading in en:
   different language, same kind of letter.
10. A **double wedding**: type a second pair and check the cover prints them as
    their own cluster below the first, never run on to the end of it.
11. On the marketing site: the card carries forest green and is set in
    Instrument Serif; name, one-line description and full description all read
    in all three languages.

## §83 — The owner's Reports page gains a Calendar tab

**No migration.** Files: `apps/api/src/modules/report/` (`report.routes.ts`,
`report.controller.ts`, `report.service.ts`, `report.repository.ts`,
`report.scope.ts`, `report.schema.ts`, `report.scope.test.ts`),
`apps/web/src/pages/OwnerReportsPage.tsx`, `apps/web/src/services/report.service.ts`,
`apps/web/src/utils/bookingCalendar.ts` (new, + test),
`apps/web/src/pages/CalendarPage.tsx` (now imports the shared slot helper),
`apps/web/src/utils/translate.ts`, `apps/web/src/pages/ledgerUsd.test.ts`.

`cabinet.v-menu.uz` → Reports → **Calendar**, directly after Profit & loss. One
month grid covering **every restaurant the owner has and every area in both
sections**, each day listing its bookings (time and area, coloured by the
admin calendar's breakfast / lunch / dinner slots); pressing a day shows that
day's profit and loss and its bookings. A new read-only endpoint,
`GET /api/reports/calendar?month=YYYY-MM`, behind the same OWNER/CHIEF_ADMIN
gate and ownership check as the other five.

1. Open the tab with **All my restaurants**: bookings from every restaurant
   appear in one grid; narrowing to one restaurant narrows it.
2. Today is selected on arrival. Press another day: the panel below shows its
   **net profit/loss, revenue, spending, orders and bookings**, and the figures
   for that day must match what the Restaurant Manager's ledger shows for it
   **plus** that day's closed food-service orders (the P&L tab's own rule;
   day-level extras included).
3. A day nobody entered in the ledger says so ("This day is not in the
   ledger") instead of showing a zero profit. A restaurant with no Restaurant
   Manager shows the "no expense ledger" warning instead.
4. The bookings table lists time, number, customer, event type, area,
   restaurant (when several), guests, tables / whole area, status, invoiced and
   collected. Cancelled bookings are not shown, as on the admin calendar.
5. **Times are local**: a 19:00 banquet shows 19:00, not 14:00, and a 23:30 one
   sits on its own evening.
6. ‹ › move a month, crossing the year end; "This month" comes back. The area
   filter narrows the bookings only, and the panel says the P&L stays the whole
   day's.
7. The 30 / 90 / 365-day chips are hidden on this tab (it reads its own month)
   and come back on the others.
8. On a **phone** the tabs are two columns with Calendar beside Profit & loss;
   the grid shows each day with three slot dots, and the detail is in the panel
   below. No horizontal page scroll at 390px (measured in ru and uz).

## §84 — "Golden Hour Envelope" (wedding-arabic): "Our story" and a separate photo gallery

**No migration.** Files: `apps/web/src/vinvite/templates/wedding-arabic/template.html`,
`definition.ts`.

The design had one section, "Moments — Our story", which held the photo gallery
and removed itself while no photos were uploaded — so it appeared in no preview
and looked missing. It is now TWO sections:

- **Our story** (new, id `story`): the couple's own words beside one tall
  ornamental arch (interlaced rings). Builder group "Our story" with a text
  field and its own visibility switch. It removes itself when the text is
  empty — so **invitations already saved have no story section** (their config
  has no story text), and new ones start with a sample story in ru/uz/en.
- **Photo gallery** (the existing section, still id `gallery`, still
  `config.gallery` and `hidden.gallery` — so uploaded photos and Design+
  styling carry over): retitled "Moments — Our photographs". With no photos it
  shows six gold-arch placeholder plates drawn as inline SVG in the template's
  palette; the FIRST uploaded photo replaces all six.

1. A new Arabic invitation: after the details, "Our story" (text beside the
   arch; stacked on a phone), then "Our photographs" with six ornamental arches
   — three per row on a desktop, two on a phone.
2. Builder: the "Our story" group edits the text; clearing it removes the
   section. Its switch under Visibility hides it too.
3. Upload one photo in the Gallery group: the placeholders vanish and only the
   photo shows; tapping it opens the lightbox.
4. Change the gold in Design+: both sections' ornaments follow.
5. **Already-published Arabic invitations without photos now show the
   placeholder gallery** (no story section, though). Owners who do not want
   the gallery switch it off.
6. A **studio override** for this design (Design+ config saved on
   `v-invite.uz/settings`) was saved without story text, so invitations created
   from it start with no story until the override is re-saved with one.

## §85 — "Lantern Night" (wedding-samarkand): a photo gallery the couple fills

**No migration.** Files: `apps/web/src/vinvite/templates/wedding-samarkand/template.html`,
`definition.ts`.

Lantern Night had no photo gallery at all — its garden journey is the design's
own artwork, and the definition said so ("There is no gallery field"). It now
has **"Our moments"** (`#album`), after the garden journey and before the
finale: the couple's photos in round-headed gold arches on the night ground,
three per row on a desktop and two on a phone, each opening full-screen in a
lightbox (arrows, ←/→, Escape, a tap outside). Until a photo is uploaded it
shows six of the design's own bundled plates — already on the page, so no extra
download — and the FIRST upload replaces all six. The lantern rail gains a lamp
for it.

1. Builder → **📷 Фотогалерея** (after "Прогулка по саду"): the heading per
   language, then "+ Добавить" for each photo with a caption per language.
2. A new invitation shows the section with six garden plates; upload one photo
   and only that photo remains. Tap it: the lightbox opens; with two or more
   photos the arrows and the arrow keys move through them; Escape closes and
   focus returns to the photo.
3. Visibility → "Фотогалерея" switches the section off, and its lamp leaves the
   rail.
4. **Already-published Lantern Night invitations now show the section** with the
   six bundled plates and the "Our moments" heading in the reader's language.
   Owners who do not want it switch it off.

## §86 — Three invitation fixes: Lantern Night's photos, Zermatt's menu, and every in-page link

**No migration.** Files: `apps/web/src/vinvite/templates/adminRuntime.ts`,
`wedding-samarkand/template.html`, `wedding-zermatt/template.html`, and a new
`templateInPageLinks.test.ts`.

1. **Lantern Night — uploaded photos not showing.** Each photo was a `<button>`
   sized only by `aspect-ratio`, with an absolutely placed image inside; where
   that is not applied to a button (WebKit — Safari and every iPhone browser)
   the tile has no height, so uploads vanished while the stand-in plates (plain
   boxes) drew. Every tile is now a self-sizing box with a transparent button
   laid over it, plus a padding fallback where `aspect-ratio` is missing.
   **Check on an iPhone**: upload two photos → both appear in arches; tap one →
   the lightbox opens. (Could not be verified in WebKit here — see the report.)
2. **Zermatt — the header menu.** On a phone the menu panel was clipped to the
   57px header bar, because the bar's blur (`backdrop-filter`) makes it the
   containing block for the "full-screen" panel; the links spilled over the
   page. And tapping a link blanked the invitation (item 3). Now: Menu opens a
   full-screen panel; tapping a section closes it and scrolls there, landing
   below the header.
3. **Every template — a `#` link navigated the invitation away.** An invitation
   runs in a `srcdoc` frame, which resolves `#place` against the PARENT page's
   address, so following it loaded `v-invite.uz/<name>#place` into the frame —
   a blank screen. Fixed once in the shared runtime for all designs. Also
   affected before this: **Dolce Vita's contents list** and **Tuscan's section
   dots** (desktop). Check each: tap an entry → the page scrolls, never blanks.

## §87 — Lantern Night's gallery: moved up, and uploaded photos always replace the stand-ins

**No migration.** Files: `wedding-samarkand/template.html`, `wedding-samarkand/definition.ts`,
`apps/web/src/vinvite/templates/utils.ts` (`resolveAssetUrls`), a new
`templateGalleryPhotos.test.ts`, and two widened assertions in
`templateCountdown.test.ts` / `templatePhotoSlots.test.ts`.

Reported: the gallery showed only the design's generated plates, never the
uploaded photos, and sat at the very bottom (~12,600px of a 13,900px page, after
the six-screen garden walk).

- **Moved** to straight after the couple's story, before the date plaque — about
  4,100px down on a phone. Builder group "Фотогалерея" now follows "Наша
  история"; the lantern rail's lamp moved with it.
- **Every drawing step runs on its own** (`step()` in `renderAll`), with the
  gallery drawn early. It was one chain re-run on every builder edit, so anything
  throwing on real invitation data stopped the gallery and left the stand-ins up.
- **A photo is read in any stored shape** (`{image}`, `{url}`, `{src}` or a bare
  path), in the template and in `resolveAssetUrls`, which now makes every one of
  them an absolute API URL before it enters the frame.

1. Open a Lantern Night invitation in the builder → **📷 Фотогалерея** (under
   "Наша история") → "+ Добавить" → upload a photo. The preview jumps to "Наши
   мгновения" and the six garden plates are replaced by the photo.
2. Open the PUBLISHED invitation (after the autosave shows "saved"): the gallery
   follows the story, with the uploaded photos; tapping one opens it full screen.
3. **If an invitation still shows only the garden plates after this deploy**,
   its saved config has no photos in it — send the invitation's link, so its
   stored data can be looked at directly.

## §88 — Zermatt's cover keeps its text; invitation music starts on a phone tap

No migration. Web only.

- **Zermatt:** opening the invitation used to fade the cover's whole title block
  (names, date, button), so scrolling back up showed a bare photo. The fade rule
  is gone; the cover's button now scrolls down again on later presses.
- **Music on phones, every rich template:** each template retried a blocked
  autoplay on `pointerdown`/`touchstart`/`keydown`/`scroll` — none of which a
  finger produces as a user activation, so on a phone no tap ever started the
  track. `MUSIC_SHIM` (RichRenderer, injected before the template's script on
  every non-still frame) holds a refused audible `play()` and replays it on the
  first `click`/`pointerup`/`touchend`/`keydown`/`mousedown`, skipping the
  template's own music button. Verified in real Chrome with touch emulation and
  `--autoplay-policy=document-user-activation-required`: before, tap → silent;
  after, tap → playing.
- **`MusicPlayer`** (block-designer pages) had the same list and also gave up
  after the first refused try; it now listens on activating gestures until the
  track plays.
- Limit, unchanged by any code: no browser lets a page start audible music with
  NO interaction at all. A swipe alone does not count either; the first tap does.

## §89 — Zermatt's cover text on iPhone in-app browsers; promo field placeholder removed

No migration. Web only.

- **Zermatt cover, iPhone WebKit (Telegram/Instagram in-app browsers, Safari):**
  the cover's layers (poster, film, shade, type) had no z-index and the type no
  layer of its own, so WebKit could repaint the playing video's hardware layer
  over the names/date/button after a scroll. Explicit z-index 0/1/2 and
  `translateZ(0)` on `.ouv__in`. Chrome checked for regressions (open → scroll
  down → back up: names opaque and topmost); the iPhone fault itself cannot be
  reproduced off-device — confirm in Telegram on an iPhone after deploy.
  §88 (the opened-cover fade) must be deployed too; it was the other cause.
- **Promo code field on `/main`:** the placeholder "e.g. EMIR" is gone (key
  `ord_promo_ph` removed in en/ru/uz). EMIR is a real code, so the sample handed
  every visitor a working discount.

## §90 — Zermatt's cover: no film buttons, and the names show at once

No migration. Web only. Reported from Telegram's in-app browser on iPhone.

- **The "Again" / "Watch" (and Pause) film buttons are gone** — markup, styles,
  handlers and their strings. On a phone they sat centred on the cover. The
  film now plays once, muted, with no controls; if it cannot play, the poster
  (same shot) stays. The poster now sits ABOVE the film until it has frames
  (`z-index` poster 1 / film 0), so iPhone's own play glyph or a black box can
  never show; `muted`/`controls` are also set as properties for WebKit.
- **The cover type no longer waits on the film.** It started at opacity 0 and
  appeared at 60% of the film or after a 6 s fallback; now it is visible from
  the first frame (`initFilm` calls `arrive()` first).
- **The Google Fonts stylesheet is non-blocking** (`media="print"` +
  `onload`). It blocked both the first paint and the script that writes the
  names: measured with fonts held 3 s, the names appeared at 3.2 s before and
  0.1 s after. Text shows in the fallback face, then swaps.
- Other templates load their fonts the same blocking way — not changed here.

## §91 — Events page shows a kiosk-chosen banquet menu; restoring Sangizar's "Street"

No migration. Web only.

- **Menu column for banquets booked from the map (and every kiosk banquet).**
  The kiosk stores the menu on `menuConfig` (courses + paid extras) and writes
  no `EventMenuSelection` rows; the Events list's Menu column and the search
  card counted only those rows, so they showed "—". `banquetMenuOf`
  (utils/eventMenuKind.ts) reads `menuConfig`; the column now says "Banquet",
  the dish count and the dish names (extras with "N×"). The search card's
  hard-coded English "dishes, pcs" is translated at the same time.
- **"Street" was deleted on the server (data, not code).** Restore with the
  existing script — creates the area with its 73 tables and drawing:
  `npm run import:floor-plan -w @banquet/api -- --restaurant "Sangizar" --dry-run`
  then the same without `--dry-run`. It is the ORIGINAL plan: later edits,
  any saved default layout and table assignments of bookings in that area
  (cascaded away with the tables; their `hallId` became null) do not come back.

## §92 — New invitation design: "The Golden Key" (`wedding-golden-key`)

No migration. Web only (plus the bundled photos).

- **A new rich template**, built from the customer's own HTML: a sealed
  gatefold card in the dark with a golden key; tapping the key slides it into a
  medallion lock, turns it, and the cover swings open on the invitation. Below:
  announcement, the couple in a gilded frame, details with a countdown, dress
  code with a palette, a reply card, and a candlelit closing scene. The
  animation and the CSS are the source's, unchanged in substance.
- **Photos are bundled** in `apps/web/public/golden-key/` (five JPEGs, 1.5 MB,
  re-encoded from the source's 10 MB PNGs) and every one can be replaced from
  the builder (`invite.image`, `story.image`, `venue.image`, `rsvp.image`,
  `finale.image`; empty = the bundled photo). `deploy.sh` copies `public/` with
  the build, so nothing extra to do — just make sure the folder is committed.
- **Departures from the source, all for the product's rules**: groom's name
  first; an optional second couple; dates written from the event date (with
  our own Uzbek month names); a yandex map link; the reply goes to the
  invitation's RSVP list instead of a mailto; "Joyfully accepts" is
  pre-selected; the "edit the settings in the script" notice and the
  hosted-media warning are gone; language switcher and music button added.
- `index.html` now also loads Libre Caslon Display (the design's name face on
  the marketing card). Three new builder labels: `fld_dress_her/him/avoid`.
- Check after deploy: open it from the template chooser, tap the key on a
  phone, and switch RU/UZ/EN.

## §93 — New invitation design: "Royal Burgundy Roses" (`wedding-burgundy-roses`)

No migration. Web only (plus the bundled photos and film).

- **A new rich template**, built from the customer's own HTML: a burgundy and
  ivory envelope with a wax seal among roses; tapping the seal lifts the flap,
  the card rises out of the pocket and opens out to fill the screen. Below: a
  vertical film of a palace fountain with doves, the announcement under a rose
  arch, the details on velvet beside a gilded painting, three framed
  "paintings" hung one after another, dress code, countdown, reply card and a
  candlelit closing scene with drifting petals. Animation and CSS are the
  source's, unchanged in substance.
- **Bundled media** in `apps/web/public/burgundy-roses/` (3.5 MB): eight JPEGs
  re-encoded from the source's ~73 MB of PNGs, and the film re-encoded from
  HEVC (5.6 MB, which plain Chrome on Linux and Firefox cannot play) to
  **H.264, 720×1280, 1.5 MB**, which plays everywhere, plus its first frame as
  the poster. The film is not loaded under reduced motion or on a
  saveData/2G connection. Every photo can be replaced from the builder
  (`invite.image`, `venue.image`, `gallery.photo1–3`, `dress.image`,
  `countdown.image`, `finale.image`); the film stays. Commit the folder.
- **Departures from the source, all for the product's rules**: groom's name
  first; an optional second couple; dates written from the event date; a
  yandex map link; the reply goes to the invitation's RSVP list instead of a
  mailto/endpoint; "Joyfully accepts" pre-selected; the placeholder notice and
  hosted-media warning are gone; the countdown always counts (no "set a date"
  placeholder); language switcher and music button added; the dress-code
  palette icon takes the couple's own colours.
- `index.html` now also loads Crimson Pro (the design's name face on the
  marketing card). New builder label: `sec_film`.
- Check after deploy: open it from the template chooser, tap the seal on a
  phone, press "Continue" and see the film play, switch RU/UZ/EN.

## §94 — Small Banquets: the booking wizard; merging moves into it; "Service order"

No migration, no API change. Web only.

- **"+ New booking" is in the section's header**, beside "Tablet", on every
  page — not on the floor map's toolbar any more. It opens a page of its own,
  `supervisor.v-menu.uz/<slug>/book` ([BookingWizardPage.tsx](apps/web/src/pages/BookingWizardPage.tsx)), in four
  numbered stages, each with a tip:
  1. **Type of event** — Banquet · Service order · Decide later (asked FIRST
     now; a press moves straight on).
  2. **Booking details** — name (required), phone, guest count (optional — it
     caps the seating), day, time, and the area when there is more than one.
  3. **Tables** — the real floor map, full screen: reserve, re-seat, move,
     add, delete and **merge** tables. The details show as facts with a
     "Change details" link back.
  4. **Menu** — what the type chose: Banquet opens the kiosk's banquet planner
     prefilled (as before); Service order opens the dish basket with the stage
     list across its top; Decide later goes back to the map, which says what
     was saved.
  The booking is created at the end of stage 3, exactly as before; leaving
  earlier writes nothing. The draft survives a reload (session storage), and a
  reload on stage 4 reopens the basket for the booking already made.
- **The wizard is a full-screen page**: no header and no left panel of admin
  pages on any stage (a ✕ Close returns to the map). On the table stage the
  whole plan is fitted to the screen — nothing to scroll to see it all — and
  each stage's tip is a large, high-contrast callout.
- **Merging tables left "Change table layout"** and lives in stage 3, in the
  toolbar and the booking panel. A table merged there is **reserved for the
  booking at once**, and the tables it replaced drop out of the reservation.
  The server-side merge (and its refusal when a later booking holds one of the
  tables) is unchanged.
- **"Food service" is now "Service order"** for this booking kind wherever it
  shows — the wizard, the dish basket's title, the Events list and its search
  card (`menu_kind_dining*`, `sbo_title`, en/ru/uz). Left as they were: the
  waiter's work-area name (`wa_dining`), the Catering admin's settings note,
  the owner's report labels, and the kiosk's own "General dining" session —
  those are the catering product, not this booking kind.
- Check after deploy, signed in as a supervisor: press "+ New booking", take
  each of the three types through to the end; in stage 3 merge two tables and
  see the merged one reserved; on a phone, the header button shows "+" only.

## §95 — Small Banquets: per-day table layouts; the saved "default layout" is gone

**Migration: `20261108100000_floor_day_layouts`** (runs in `deploy.sh`). API + web.

- **The default layout is simply the tables as they stand.** "Save this layout
  as the default" and "Revert to the default" are removed, and so is the
  nightly sweep that put areas back to their saved default. Whatever
  "Change table layout" / "Edit map" changes IS the default from then on.
- **Rearranging tables while taking a booking changes that date only.** The
  first change to an area on a date (move, add, remove, re-seat, merge) copies
  the area's tables for that date; the change lands on the copy; the bookings
  already on that date move onto the copies. Every other date keeps the
  default. The map marks such a date: "Tables rearranged for this day only".
- The kiosk shows the booking date's layout too. A booking moved to another
  date lets go of tables from its old date's own layout and shows under
  "no tables yet" with Assign tables.
- **The migration drops `Hall.defaultLayout`, `defaultLayoutAt` and
  `lastLayoutResetDay`** — any saved default snapshots are discarded. The
  tables standing in each area at deploy time become its default. If a room
  should start from its old saved default, put it back with "Revert to the
  default" BEFORE deploying.
- The table-number uniqueness index is replaced by one per layout
  (`FloorTable_hallId_day_label_key`); existing numbers are unaffected.
- Check after deploy: take a booking in the wizard on a date, merge two
  tables, save; the map for that date shows the merged table and the note;
  any other date and the "Change table layout" editor show the original
  tables.

## §96 — Small Banquets: "Duplicate table" in the layout editor

No migration. Web only (it uses the existing create-table endpoint).

- A selected table's panel in "Change table layout" has **Duplicate table**:
  a copy with the same seats, shape, size and angle, the next free number,
  placed right beside the original (then below, left, above), never overlapping
  another table, off the map or in the pool/stage. The copy is selected, so
  pressing again lays out a row. In the booking wizard the same button adds the
  copy to that date's layout only.
- Check after deploy: open "Change table layout", select a table, press
  Duplicate twice — two new tables appear next to it with new numbers.

## §97 — Small Banquets fixes: tables required, menu button, invoices, pricing, photos

No migration. API + web (the API change is the `replace` flag on
`POST /orders/booking`; the invoice total is changed on BOTH sides).

- **Wizard stage 3**: the "Cancel booking" button is gone (✕ Close is the way
  out). Continuing needs at least one table, or the new **"Book the whole
  area"** button in the toolbar beside the plan — an empty selection no longer
  silently books the whole area.
- **Events page "Create/Edit menu"** (Small Banquets only) is the section's
  green, and opens the wizard's stage-4 screens:
  - a booking with a banquet menu → the banquet planner with its dishes chosen
    (no "which evening?" question; its tables are not released on confirm);
  - a booking with a service order → the dish basket with the order's
    portions; placing it **cancels the old order** (only if no waiter has
    started it — otherwise 409) and writes the new one in one transaction;
  - no menu yet → "Create menu" opens the wizard at stage 1 with the details
    filled in and the booking's own tables picked on the plan; stage 3 then
    UPDATES that booking instead of creating another. A new, unsaved event is
    created there.
- **Tablet link** hidden from the Small Banquets header (`SHOW_TABLET_LINK` in
  SupervisorLayout.tsx). The route still works.
- **Additional dishes in Small Banquets** are ordered by the portion and
  charged price × quantity ÷ guests on top of the per-person rate
  (`chargedExtras`). The banquet kiosk is unchanged (a tick × every guest).
- **Invoices**: the total now reads the kiosk's confirmed total
  (`menuConfig.invoiceTotalCents`, written on confirm from now on) and a
  service order's total (`menuConfig.diningOrder.totalCents`), so those
  bookings no longer show 0 and can take payments. Banquet bookings confirmed
  BEFORE this deploy have no stored total and still bill the package rate ×
  guests until their menu is confirmed again. The owner's reports bill the
  same total.
- **Photos page**: draws 48 photos at a time ("Show more"), lazy-loads every
  image, lighter tiles. The photo picker's images are lazy too.
- Check after deploy: wizard → stage 3 → Continue is disabled until a table or
  "Book the whole area" is chosen; Events → edit a service-order booking →
  "Edit menu" shows its dishes; Invoices shows a non-zero total for it and
  accepts a payment.
- **Bills, service orders**: a service-order (à la carte) booking's bill lists
  its dishes — quantity × price and the line total — with the total under
  them; no "Table package" / "Additional dishes" rows. Banquet bills unchanged.
- **Additional-dish cards** (kiosk, quantity mode): the stepper is a
  full-width row that fits the narrowest card, with a styled, translated
  "Remove" under it; "Add" is translated too.

## 98. Small Banquets: room photos, top buttons, kiosk stages, thumbnails, white and emerald

No migration. **Adds a native dependency, `sharp`, to the API**: `deploy.sh`'s
`npm install` fetches its prebuilt binary, so the server needs registry access.

- **Stage 3**: the room's photos sit in the panel beside the map (three small,
  "+N", opens a gallery). "Back to the booking" and Continue are at the top with
  the table tools; Continue is disabled until a table or the whole area is chosen.
- **Kiosk (SUPERVISOR)**: no welcome screen; the booking's stages are at the top
  of the package chooser, menu and summary (a banquet now has five stages);
  "← Events" is gone once a package is chosen, and ✕ Close is the way out.
- **Photos**: `/uploads/x.jpg?w=320` serves a resized WebP, cached in a
  `.thumb-cache` folder beside the originals. The first view of each photo is
  slower while it is made. Anything that fails falls back to the original.
- **White and emerald** across the supervisor app, its kitchen, the kiosk and the
  waiter's Small Banquets floor. Other products keep their colours.
- Check after deploy: open a menu page and confirm in the Network tab that photos
  load with `?w=` as `image/webp`; walk one banquet booking through all five stages.

## 99. Booking summary step, service-order charges, invoice total adjustments

**Has a migration**: `20261128100000_event_adjustments` (new table `EventAdjustment`,
cascades with its event). `deploy.sh` applies it. Nothing existing is rewritten.

What changed:
- The booking wizard now ends on a **Summary** step for a service order and for
  "Decide later" (a banquet's summary is still the kiosk's Summary page, which
  now shows its total large at the top). A service order is **placed on the
  summary**, no longer from the basket.
- Service orders: **15% service charge** on the dishes, added automatically, and a
  **required show-and-music tier** (5 000 / 10 000 / 15 000 / 20 000 so'm per
  guest). Both are stored on `menuConfig.diningOrder` (`serviceChargeCents`,
  `entertainment`) and billed by the invoice. Orders placed before this have
  neither and bill exactly as before.
- Invoices (both sections): **"Change the total"**, up or down. An increase
  needs a reason (the server refuses one without); a decrease may not go below
  what has been paid. Each change records the total before and after, and the
  history is on the invoice card and in the PDF. Changes cannot be edited or
  deleted; a mistake is corrected with a change the other way.
- The Invoices page has a **Download PDF** button (the same document as the
  Events page).

Check after deploy:
1. Supervisor → + New booking → Service order → pick dishes → "Continue to the
   summary": the dishes, the 15% line and a large total are shown; Confirm is
   disabled until a tier is chosen. Confirm → the order reaches the waiter's
   Small Banquets floor as before.
2. Invoices → that booking shows the dishes, service charge and show lines, and
   its total includes them.
3. "Change the total" → Increase without a reason: Apply stays disabled. With a
   reason → the history row reads "before → after". Download PDF → the change
   history is printed above the total.
4. Same on `banquet.v-menu.uz/<slug>` Invoices as the banquet ADMIN.
5. (Follow-up) The service-order summary has an optional **Deposit** field: it is
   deducted to show the amount due, a deposit above the total blocks Confirm,
   and the booking is saved with it (Invoices shows it as the deposit).
6. (Follow-up) Small Banquets tablet → Additional dishes: the dish names are dark
   on the white cards (they were white on white).

## 100. Owner cabinet opens on Reports; Sangizar Basement floor plan

No migration. The plan needs a **one-off script** after the deploy.

- Owner cabinet: Reports is the first page and the only tab; Companies, Users and
  Devices are behind "⋯ More" (on a phone, under "More" in the menu button).
- Load the basement on the server, from `Restaurant-system/`:

```
npm run import:floor-plan -w @banquet/api -- --restaurant "Sangizar" --plan sangizar-basement --dry-run
npm run import:floor-plan -w @banquet/api -- --restaurant "Sangizar" --plan sangizar-basement
```

  Creates "Sangizar Basement" in Small Banquets: 54 tables of 6 (324 seats), hall
  capacity 350. "Street" is not touched. `--plan` is required: the default is Street.
- Check: Sangizar's supervisor → Map → the "Sangizar Basement" tab.

## 101. Small Banquets: "View tables" beside "+ New booking"

No migration, web only.

- The supervisor's header has a yellow **View tables** button left of
  "+ New booking". It opens a near full-screen slider of the section's active
  table packages, each showing everything the package holds: every photo,
  price per person (and the discount and discounted price, if set), table
  type, event type, hot-appetizer count, dish and serving totals, menu
  categories, the description, and the included dishes grouped by course
  with their photo, description, price, bestseller mark and servings.
- Its footer has **Back** (closes) and **+ New booking** (opens the booking
  wizard). Escape closes it; the arrow keys and a swipe move between packages.
- Check: supervisor → View tables → swipe → + New booking lands on stage 1.

## 102. v-invite.uz: the promotional page made light; one design per invitation

No migration. **API and web together** (the page reads two new endpoints:
`/api/vinvite/promo-gallery` and `/api/vinvite/promo-works/:slug`).

- "Our work" shows still pictures instead of running each invitation. Pressing a
  card still opens the real one.
- No endless animation or blur on the page; the header now stays on screen.
- v-invite.uz no longer downloads the restaurant admin app, and a published
  invitation downloads only its own design. Every other site now starts through
  the same thin entry, so look at one page of each after the deploy.
- Check `v-invite.uz/main` on a phone: cards show covers with the customers'
  names, opening one works (a rich and a block invitation), the order form sends.
- Check a published invitation, an NFC plaque, `v-menu.uz/<slug>`, the banquet
  login and `cabinet.v-menu.uz`.
- For speed beyond the code, nginx should gzip JS/CSS/JSON and send
  `Cache-Control: public, max-age=31536000, immutable` for `/assets/`.

## 103. v-invite.uz: the new invitation editor

No migration, web only.

- The long form is replaced by an editor built around the invitation: press a text
  to change it, a picture to replace it. Panels: Text, Look, Photos, Sections,
  Music and effects; "Pro" (the old Design+ tools) for the system administrator.
- Every user now has the design tools, not only the administrator.
- A new invitation opens on four questions: languages, names, when and where, look.
- Invitations already published look the same. One visible change: dates in Uzbek
  read "12-iyun, 2027" instead of "2027 M06 12".
- Check: open an existing invitation, change a name, Undo, Look → Shuffle, Photos →
  a set, Preview, then open the published link on a phone and send a reply.
- Check uploading a photo from the Photos panel (tested locally without a real
  upload).
- Sections panel: drag or use the arrows to reorder, press a name to give it a
  background, frame, edge or alignment, and "Add a section" (text, photo, quote,
  gallery, video, button, divider, questions). Check: move a section, add a
  gallery with your own photos and a video, publish, open on a phone and switch
  the language.
- "Add" panel: free text, 44 stickers and shapes, own photos and videos. Drag, pull a
  corner, turn by the top point; arrows nudge, Delete removes.
- Effects panel: what a guest sees first (the template's own, none, envelope, curtain,
  doors, wax seal, names) and how much the page moves (calm, normal, lively).
- Fixed on invitations ALREADY PUBLISHED: section titles of "Midnight", the age line of
  "Prestige" and the countdown of "Eternal Vows" never appeared for guests. Open one of
  each after the deploy.
- Check on a real iPhone: an invitation with the envelope and music. The tap has to
  open it and start the music.
- "My looks" in the Look panel (and in the first questions of a new invitation): keep a
  design under a name and put it on another invitation. Texts and own photos stay behind.
- **FIXED, and the most important line here: guests using Chrome could not send a reply**
  from any of the 17 animated invitations — pressing "Send" did nothing. After the
  deploy open a published invitation on an Android phone, reply, and see it under Guests.
  Replies that were tried before are not stored anywhere and cannot be recovered.

## 104. v-invite.uz editor: a wider panel you can resize, and styling one line

No migration; everything is saved in the invitation's existing design JSON
(`adminLayer.texts`).

- The editing panel is wider (420px, was 348) and its right edge can be dragged
  (300–820px, always leaving the invitation room). Remembered per browser;
  double-click the edge for the usual width; arrow keys work on it too. On a phone
  it is still the sheet along the bottom.
- The Pro panel no longer scrolls sideways (long section names in its lists).
- Press any line on the invitation → "🅰 Text style": colour (the look's colours or
  your own), font, bold / italic / capitals (press again to switch them off, a third
  time for "as designed"), alignment, size and letter spacing, and "Reset this line".
  It is kept per line and per section, in every language, and is kept in "My looks"
  on the same design. "Back to the original design" removes it.
- Check: style a couple's name and a fixed heading such as "Programme", switch the
  language, publish, open on a phone.

## 105. Plaques and invitations: faster on cheap phones

No migration, no new settings, nothing to configure. Web only (the API is
unchanged; photos use its existing `?w=` thumbnails).

- `v-connect.uz/<slug>` and `v-invite.uz/<slug>` are recognised by index.html
  and load a small page of their own instead of a whole app (the plaque no
  longer downloads the v-menu admin app). Their data is asked for at once, beside
  the scripts.
- They no longer wait for Google Fonts: only the faces the page uses are fetched,
  and the page draws first. Invitations' own fonts don't block either.
- Plaque and block-invitation photos are served resized (WebP), not as the
  original upload.
- On a page nobody is touching, nothing keeps running: the finger trail sleeps,
  the light sweep on buttons is GPU-only.
- A weak phone (under 4 GB of memory, Save-Data, or a 2G/3G connection): no
  particles or finger trail on plaques and block pages; on an invitation the
  opening scene and film play as usual, and only endless decorations below the
  first screen are stopped. Strong phones see no change.
- Chateau, Paris, Samarkand and Dolce Vita no longer download their opening film
  in a browser that cannot play it (Chrome on Linux, Firefox).
- Flyers (`event.v-menu.uz/<name>`) are built the same way as plaques now.
- Published pages load React alone: no router, React Query, admin stylesheet
  or sign-in code. The rest of the product loads exactly as before.
- Measured on an emulated cheap phone (before → after): plaque first text
  2.8 → 0.9 s, main picture 25.7 → 1.3 s, 4.8 MB → 295 kB; flyer first text
  2.8 → 1.2 s, main picture 25.4 → 2.4 s, 4.8 MB → 523 kB; Paris main picture
  9.4 → 1.5 s, 8.3 MB → 1.0 MB.
- Check after deploy: open a plaque, a flyer and an invitation from a phone on mobile data;
  open `v-invite.uz/main`, `/login`, the dashboard and the editor (they must look
  as before); open a plaque address with a typo (the "not available" card).

## 106. Plaque editor: colours that stick, and a closing section that can be read and edited

No migration, no new settings. Web only.

- **The closing section** ("Website developed by", the V-connect logo, the studio
  contacts) is no longer drawn in the page's text colour. It checks that colour
  against the background it actually sits on and switches to dark or light
  lettering when it would not read. Over a background photo it sits on a solid
  band of the page colour. On flyers too.
- **It can be edited.** In the plaque (and flyer) editor, click the section at
  the bottom of the page: phone, Telegram, Instagram, text colour, chip colour,
  a new "Section background", and fonts. Before, its block was invisible in the
  editor whenever its contacts were empty (every built-in plaque ships that way)
  and could not be opened at all.
- **Published plaques now show the studio contacts** when the plaque has none of
  its own, exactly as the editor's preview already showed and as flyers do. A
  plaque that was published from a built-in design will gain a "Связаться с
  нами" card with the studio-wide details (Manager portal → V-connect contacts).
- The studio card's own colours now reach the published plaque (they were shown
  in the editor only).
- Colour fields: the swatch shows the colour the page is really using, not
  black; a half-typed hex is no longer saved; every colour has "Reset to
  automatic". The theme panel warns when the page text colour is hard to read on
  the background. The trail colour shows the accent it falls back to.
- Fixed unreadable text: a dark accent on the black button / save-contact / menu
  pill now gets light lettering; the promo card's caption is dark on its white
  card; the image block's countdown caption follows the block's text colour.
- Check after deploy: open a plaque made from "Кафе · Тёмный" and one from
  "Бизнес · Беж" in the editor, click the closing section, change its colours,
  open the published page; set a light page with white text and check the
  credit is still readable.

## 107. Company Owner: a new role at `company.v-menu.uz`, and the open registration closed

Two migrations (`20261220100000_admin_role_company_owner`,
`20261220100100_company_notes`), applied by `deploy.sh`. Keep them separate.

**First, after deploying: look through the Chief Admin's user list.** Until this
release `POST /api/auth/register` was open to anybody and accepted any role,
`CHIEF_ADMIN` included. Delete any CHIEF_ADMIN, MANAGER or OWNER account nobody
recognises. A CHIEF_ADMIN row has no Delete button; take its access away in the
database (`docker compose exec postgres psql -U <user> <db>`):

```sql
UPDATE "AdminUser" SET role = 'EMPLOYEE', "restaurantId" = NULL WHERE username = 'the-name';
DELETE FROM "Session" WHERE "userId" = (SELECT id FROM "AdminUser" WHERE username = 'the-name');
```

Its access ends within 15 minutes, and the row can then be deleted on the page. Check that the door is shut; this must answer 403:

```bash
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://api.v-menu.uz/api/auth/register \
  -H 'content-type: application/json' \
  -d '{"username":"door-check","password":"Passw0rdCheck","role":"MANAGER"}'
```

**The new address** needs the same three things `performer.v-menu.uz` did; follow
[SETUP-PERFORMER.md](SETUP-PERFORMER.md) with `company` in place of `performer`:

1. DNS: an `A` record `company` → the server's IP.
2. nginx, `/etc/nginx/sites-available/company.v-menu.uz`, then link it into
   `sites-enabled`, `nginx -t`, reload:

```nginx
server {
    listen 80;
    server_name company.v-menu.uz;
    root /var/www/restaurant;
    index index.html;
    location / { try_files $uri $uri/ /index.html; }
}
```

3. TLS: add `company.v-menu.uz` to the certificate, as in step 4 of that guide.

What changed:

- **Chief Admin → Users**: "COMPANY OWNER" creates the login. It signs in at
  `v-menu.uz/login` and lands on its own address. Deleting one deletes their
  notes. The role menu beside each user now lists every role (Supervisor, Small
  Kitchen and Food Employee were missing and showed as something else), and
  accounts made here must meet the password rule (8+, upper, lower, a digit).
- **Managers and Owners** can no longer create, change or delete a Chief Admin or
  a Company Owner.
- **Owner's Reports**: a period now ends with its own last day in local time.
  Profit for a past period can come out slightly LOWER than before: the ledger of
  the day after the period used to be counted in. Colour keys are visible
  again, and the dish table shows 100 rows at a time.

Check after deploy, on a phone:

- create a Company Owner, sign in: the notes open, with the logo beside the login;
  Overview shows the three systems;
- write an expense and an income, reload, find them by search, delete one, Undo;
- sign in as an Owner: Reports open as before, and no Company Owner role is offered.

## 108. Small Banquets: the Hostess, a new floor-plan PDF, and who did what

Two migrations (`20261221100000_admin_role_hostess`,
`20261221100100_event_activity`), applied by `deploy.sh`. Keep them separate.

**The new address** needs DNS, nginx and TLS, like `supervisor.v-menu.uz`:

1. DNS: an `A` record `hostess` → the server's IP.
2. nginx, `/etc/nginx/sites-available/hostess.v-menu.uz`, then link it into
   `sites-enabled`, `nginx -t`, reload:

```nginx
server {
    listen 80;
    server_name hostess.v-menu.uz;
    root /var/www/restaurant;
    index index.html;
    location / { try_files $uri $uri/ /index.html; }
}
```

3. TLS: `certbot --nginx -d hostess.v-menu.uz` (a certificate of its own, so the
   existing name lists are untouched).

What changed:

- **Hostess**: made by the Chief Admin or the Owner, always with a restaurant.
  She signs in at `v-menu.uz/login` and gets the calendar, "View tables" and
  "+ New booking". The server refuses her everything else.
- **Owner's cabinet → Users** now offers Supervisor, Hostess and Small Kitchen.
  Such accounts used to show as "Administrator" in the role menu there.
- **Supervisor and Small Kitchen** signing in at `v-menu.uz/login` now go straight
  to `supervisor.v-menu.uz`. They used to be sent to the banquet address, which is
  closed when the restaurant has no banquet module.
- **Floor-plan PDF**: reserved tables stand out, each booking starts with its table
  numbers, the booking's own number is small and last.
- **Events and Bills** show who created a booking, who changed it last and who took
  each payment, with a full history. Older bookings and payments say "not recorded":
  the name was never stored.

- **Permissions**: only admins (Chief Admin, Manager, Owner, Admin, Supervisor, Food
  Admin) can change dishes, halls and photos on the server; table packages and paid
  services, the same without the Food Admin. Waiters, employees, both kitchens and the
  hostess can only read them.
- **Booking PDF** (Events and Bills): who created the booking and who changed it.
- **The same PDF asks for what Bills asks for**: every payment is listed and taken
  off, and the total is the bill's own (discounts, typed totals and paid services
  included). For a tablet booking made before 11 November 2026 the bill never
  recorded the extras, so its PDF can now show less than it used to: compare the
  two and correct the bill with "Change the total" if it is short.
- **Banquet Employee**: confirming a booking on the tablet works (it was refused).
- **Events**: Edit, PDF, Move and Delete stay on the right of the screen, in larger
  type. Buttons beside the floor plan, greyed-out buttons and the banquet planner's
  category buttons are readable.

Check after deploy:

- create a Hostess, sign in on a phone, take a booking, see it in the calendar;
- as the supervisor, open Events: the booking names her; take a payment on Bills and
  see your own name beside it; open "History";
- print the floor plan for a day with bookings.

## 109. One price for a booking: Invoices, Expense Ledger and the owner's reports

One migration (`20261222100000_ledger_reads_bookings`), applied by `deploy.sh`. It
changes data only: it clears the old copies of booking prices from the ledger. Take a
database backup first, and deploy when nobody is taking bookings: until the restart,
the old version can still write such a copy.

What changed:

- **The ledger shows each booking with its invoice**: total, paid, still owed, and all
  bookings of an evening instead of the last one only. "Change the total" there
  changes the invoice, so Invoices, the owner's reports and the Company Owner's
  overview all follow.
- **Invoices**: "Round down to nearest million" is saved as a change to the total.
- **Pages left open** catch up within a minute (the ledger, Invoices) or two (reports).
- **The tablet's Summary** opens at the top.

Check after deploy:

- **Past profit figures will move**, because they now follow the invoices. Compare one
  known month with Invoices.
- In the ledger, a yellow strip marks an evening whose total a manager once typed by
  hand. It still counts; press "Use the bookings' total" to follow the invoice.
- A manager who used to type a banquet's paid services into "Additional services" by
  hand: if they are on the invoice too, they now count twice. Remove the typed line.
- A restaurant with two Restaurant Managers: bookings are in the older account's ledger.

## 110. Expense Ledger: time of day, event type and hall; the owner's figures by hall

One migration (`20261227100000_ledger_halls`), applied by `deploy.sh`: an empty `hall`
column on the six ledger tables. No existing figure changes. API and web together:
the owner's old "Dining areas" request is gone.

What changed:

- **Department names** say the time of day: Morning (Nakhor), Lunch (Fotiha), Evening
  (Wedding). In the PDF and the owner's reports too. Table packages keep their names.
- **Each booking in the ledger** shows its event type and, in a restaurant with several
  halls, its hall. The PDF prints both.
- **Each expense can name its hall** (only where there are several). With one hall
  booked at that time it is filled in; otherwise the manager chooses.
- **Owner, Reports, "Restaurants and halls"** replaces "Dining areas": revenue,
  spending and profit by restaurant and hall. Press a hall for its details.

Check after deploy:

- **Old expenses** follow the only hall booked that evening. Where several were booked
  they stand under "Not tied to one hall" until the manager opens the day and chooses.
- a restaurant's total on this tab is the same as on Profit & loss.

## 111. Default expenses, bookings begun and lost

One migration (`20261228100000_expense_defaults_booking_attempts`), applied by
`deploy.sh`: two new tables and one empty column. No existing figure changes.

What changed:

- **Expense Ledger, an open day**: income in a green block, expenses in an amber one,
  larger buttons ("Back", "Add", "Delete").
- **Default expenses** (link in the ledger): a list per department that a new day
  starts with. In a department: "Clear all expenses", "Apply default", "Save as default".
- **Invoices** stays the admin's page (and the supervisor's, for Small Banquets). An
  open invoice has a button to its booking, and a booking has one to its invoice.
- **Owner, Reports, "Bookings"** (beside "Staff"): how many bookings were started, completed, cancelled, left
  unfinished or deleted, by restaurant, with names and phones of those lost.

Check after deploy:

- **Unfinished and deleted bookings are counted from the day of the deploy.** Earlier
  ones were never recorded.
- as the manager, save a default for one department, add a day, see it filled in;
- take a payment as the admin: "left to pay" in the manager's ledger follows within a
  minute, the owner's reports within two.
