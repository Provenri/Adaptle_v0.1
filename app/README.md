# Adaptle app

Expo Router and React Native app for Adaptle's daily book-to-screen puzzle, Library, Find, and Profile. See [Adaptle.md](../Adaptle.md) for product and data behavior and [DESIGN.md](../DESIGN.md) for the UI specification.

## Local setup

Run commands from this directory:

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env` and configure the public Supabase URL and anonymous key for the intended project. Anonymous sign-in must be enabled there. Configure the public Impressum values before publishing that page.
3. Use a compatible Expo development build for native testing; this app uses native dependencies that are not necessarily available in Expo Go.
4. Start the development server with `npx expo start`. For a remote device connection, use `npx expo start --tunnel`.

Variables prefixed `EXPO_PUBLIC_` are embedded in the client. Never put service-role keys, provider API keys, or other secrets in them or commit local `.env` files.

Routes live in [`src/app`](./src/app/); shared components, data, and providers live under [`src`](./src/).

## Validation

```bash
npm run typecheck
npm run lint
npm test -- --runInBand
```

See [RELEASE_CHECKLIST.md](../RELEASE_CHECKLIST.md) for release configuration, backend checks, builds, and deployment. The starter `reset-project` script replaces or removes app source; it is not part of Adaptle setup.
