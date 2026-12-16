# Efoot Auction

A real-time Prime football auction for 2–8 managers, designed for phones and desktop. The server is the source of truth for rooms, bids, budgets, timers, squads, readiness and results.

## Play locally

1. Install Node.js 24 or newer.
2. Run npm install in this folder.
3. Run npm start.
4. Open http://localhost:3000.

Local play works between devices on the same Wi-Fi if they open the host computer's local network address.

## Publish from a Git repository on Netlify

1. Push this project folder to a Git repository.
2. In Netlify, import that repository as a new site.
3. Keep the publish directory as public; the repository's netlify.toml sets it.
4. Enable Netlify Server access for your account, then deploy. Netlify Server is currently Early Access and requires Node.js 24 or newer.
5. Share the deployed site URL or the room invite link.

Netlify Server supports WebSockets and Socket.IO. This project limits the server to one instance so in-memory room state is shared by all managers. Rooms reset if that server restarts or a new deploy replaces it, so finish active games before deploying updates.

## Game rules and data

Prime roster is loaded from grouped players-prime.json. Ratings are subjective estimates. The game supports the requested formations, 100-credit budgets, 10-second server timer, position-compatible bids, skip rules, auto-fill, tactics and simulated tournament results.

This is an independent fan project. Tournament matches are simulated by the website.
