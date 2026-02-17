# Murtara Backend (Cloudflare Worker)

## Endpoints
- `GET /api/health` - public health check
- `GET /api/me` - requires a valid Clerk-authenticated session
- `GET /api/admin/users` - admin-only user list
- `POST /api/admin/users/:userId/disable` - admin-only disable user
- `POST /api/admin/users/:userId/enable` - admin-only enable user

## Access control
- Admin users are matched by email from `ADMIN_EMAILS` in `wrangler.toml`.
- If `ADMIN_EMAILS` is empty, fallback admin is `aladdinshenewa@outlook.com`.
- Non-admin disabled users are blocked from backend access.

## Local dev
```bash
npm install
npx wrangler secret put CLERK_SECRET_KEY
npm run dev
```

## Deploy
```bash
npm run deploy
```

Then map a route on your domain to this Worker for `/api/*`.
