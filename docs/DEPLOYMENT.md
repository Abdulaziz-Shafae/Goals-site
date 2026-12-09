# Deployment

The existing isolated acceptance environment is [67-goals-preview](https://67-goals-preview.pages.dev). Its Workers API is `67-goals-preview-api`, and its migrated database is `67-goals-preview-db`. Use the stable Pages URL for sign-in. Deployment-specific hostnames are outside the configured OAuth origin.

For the existing preview, create a Google OAuth Web application client with redirect URI `https://67-goals-preview.pages.dev/api/auth/callback`. Save `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `ALLOWED_GOOGLE_EMAIL` under the preview Worker's **Settings → Variables and Secrets** as Secrets. If Google OAuth uses Testing mode, add the allowlisted account to the Google project's test users. Keep all secret values out of Git and Pages build variables.

## Preview configuration

1. Use a distinct preview Pages project and Worker, a fresh D1 database and, if eligible, a dedicated Standard R2 bucket. Create the Pages project through Cloudflare's [Git integration](https://developers.cloudflare.com/pages/configuration/git-integration/) with the intended GitHub repository. For a preview-only project, point its production branch setting at the development branch. This gives OAuth a stable preview origin without involving the eventual production project.
2. Configure the Pages build command as `npm run build`, output as `dist` and Node version as 24. Keep `functions/` in the repository root so Pages compiles the API proxy. Add an `API` service binding to the preview Worker.
3. Register a Google OAuth **Web application**. Add the exact redirect URI `https://<preview-project>.pages.dev/api/auth/callback`. Configure the Google consent screen and permitted test user if the OAuth app is in testing. Confirm the approved Google email independently. The email of a hosting or Git account is insufficient to determine the authorized Google identity.
4. Set Worker secrets `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `ALLOWED_GOOGLE_EMAIL` and `PROXY_SECRET`. Optionally set `ALLOWED_GOOGLE_SUB` as an additional restriction. Use a random proxy secret and configure the same value as a Pages **secret** for the appropriate deployment environment. Do not expose these values to the Vite build.
5. Set the non-secret configuration in [.env.example](../.env.example) as shell environment variables before building or deploying the Worker. Set `GOALS_APP_ORIGIN` to the exact Pages HTTPS origin, with no trailing slash. Keep `GOALS_R2_BUCKET` empty until R2 eligibility is verified. Set `GOALS_ENABLE_AI=1` only after confirming the desired Workers Free configuration.
6. Run `npx cf d1 migrations apply <preview-database-id> --dir migrations` to apply the versioned SQL. Inspect the resulting tables before enabling sign-in.
7. Authenticate the included [Cloudflare CLI](https://developers.cloudflare.com/cf/agents/) with `npx cf auth login`. Run `npx cf build` to validate the Worker bundle and `npx cf deploy --secrets-file <private-path>` to deploy with the required secrets. Keep the secret file outside the repository. Verify that the Worker has no public Workers URL. Redeploy Pages after adding its service binding and secret.
8. Verify signed-out API access fails, an unapproved Google account is denied, and the approved account sees an empty board. Run the acceptance flow on the stable HTTPS origin and verify R2, AI and installation if enabled. Repeat with separate production resources only after preview acceptance.

## Cost envelope

Verified against official Cloudflare documentation on December 10, 2026 in Asia/Riyadh. The target is **0 SAR/month** within the allocations below. Allocations can be shared with other projects on the account.

| Service | Free allowance relevant to this application |
| --- | --- |
| [Cloudflare Pages](https://developers.cloudflare.com/pages/functions/pricing/) | Static asset requests are free. Functions consume the Workers request allowance. |
| [Workers](https://developers.cloudflare.com/workers/platform/pricing/) | 100,000 requests per day and 10 ms CPU per Free request. |
| [D1](https://developers.cloudflare.com/d1/platform/pricing/) | 5 million row reads and 100,000 row writes per day, with 5 GB total storage across up to 10 Free databases. Check the per-database limit separately. |
| [R2 Standard](https://developers.cloudflare.com/r2/pricing/) | 10 GB-month, 1 million Class A and 10 million Class B operations per month. Usage beyond the included allowance incurs charges. |
| [Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/) | 10,000 neurons per UTC day on Workers Free. The application uses a model listed as available on the Free plan. |

[R2 signup](https://developers.cloudflare.com/r2/get-started/) requires an account subscription checkout if R2 is not active. Confirm account eligibility and approval before starting that flow. Keep bucket public access off. The application does not need a purchased domain.

## Release verification

Inspect the live CSP and cookie headers on Pages. Verify Google state handling, allowlist rejection, migration state, session logout and service binding behavior against the deployed environment. Monitor Workers CPU and R2 usage with representative attachments before release. Review Cloudflare query-string redaction because OAuth carries an authorization code in the callback URL.
