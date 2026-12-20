# Channel Wrapped

Private, mobile-first WhatsApp Channel analytics and anniversary storytelling.

## Project status

**Phase 1 frontend foundation is in progress.** The current UI is an interactive shell with empty production analytics states and a clearly labelled demonstration Wrapped preview. It does not claim to have connected to WhatsApp or collected real data.

## Architecture

- React + TypeScript + Vite frontend
- Express + TypeScript API
- Baileys for authorized WhatsApp Linked Devices access
- Firebase Admin / Firestore for durable channel, post, reaction and collection records
- PWA installation support

## Reporting window

Default first-anniversary period: **2025-12-21 through 2026-12-21**. The reporting window will be configurable for later years.

## Local development

Requirements: Node.js 22+ and npm.

```bash
npm install
npm run dev
```

The Vite UI runs on port 5173 and proxies `/api` to the Express server on port 8787.

## Environment

Copy `.env.example` to `.env`. Never commit real WhatsApp credentials, Firebase service accounts, encryption keys, or API secrets.

Firestore persistence and encrypted auth-state storage require Firebase Admin credentials and a 32-byte `AUTH_STATE_ENCRYPTION_KEY` in production. A local development store must never be treated as a production persistence layer.

## Integrity rules

- Missing reaction/view fields remain unavailable; they are not coerced to zero.
- Reaction events, aggregate reactions, views and unique viewers are separate concepts.
- Stable newsletter message IDs are used for deduplication.
- Collection checkpoints are durable and resumable.
- Raw Baileys response fragments are retained where needed for future parser improvements.

## Hosting note

The WhatsApp connection and collection worker must run in a single, persistent worker process with durable auth storage and a lease/lock. A scale-to-zero web instance is not a safe home for a continuously connected Baileys socket. The web API may be stateless, but the collector worker must be recoverable and must never run two active sessions for the same WhatsApp account.
