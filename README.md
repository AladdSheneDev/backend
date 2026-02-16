# Murtara Backend (Cloudflare Worker)

## Endpoints
- `GET /api/health` - public health check
- `GET /api/me` - requires a valid Clerk-authenticated session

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
