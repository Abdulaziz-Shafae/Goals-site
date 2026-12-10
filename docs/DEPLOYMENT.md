# Deployment

The existing isolated acceptance environment is [67-goals-preview](https://67-goals-preview.pages.dev). Its Workers API is `67-goals-preview-api`, and its migrated database is `67-goals-preview-db`. Use the stable Pages URL to unlock the board.

To set or rotate the password, run `node scripts/owner-password.mjs` in a private local terminal. Save the generated password in your password manager. Set the generated verifier as the `OWNER_PASSWORD_HASH` **Secret** under the preview Worker's **Settings → Variables and Secrets**. The generator uses 24 random bytes and salted PBKDF2-SHA256 at 100,000 iterations for compatibility with Cloudflare Workers. Keep both values out of Git, Pages configuration and logs. Rotation signs out all devices.

## Preview configuration

1. Use a distinct preview Pages project and Worker, a fresh D1 database and, if eligible, a dedicated Standard R2 bucket. Create the Pages project through Cloudflare's [Git integration](https://developers.cloudflare.com/pages/configuration/git-integration/) with the intended GitHub repository. For a preview-only project, use the development branch as its stable deployment branch.
2. Configure the Pages build command as `npm run build`, output as `dist` and Node version as 24. Keep `functions/` in the repository root so Pages compiles the API proxy. Add an `API` service binding to the preview Worker.
3. Configure the Worker secret `OWNER_PASSWORD_HASH` using the generator above.
4. Set the Worker and Pages secret `PROXY_SECRET` to the same randomly generated value. Keep it out of Vite build variables.
5. Set the non-secret configuration in [.env.example](../.env.example) as shell environment variables before building or deploying the Worker. Set `GOALS_APP_ORIGIN` to the exact Pages HTTPS origin, with no trailing slash. Keep `GOALS_R2_BUCKET` empty until R2 eligibility is verified. Set `GOALS_ENABLE_AI=1` only after confirming the desired Workers Free configuration.
6. Run `npx cf d1 migrations apply <preview-database-id> --dir migrations` to apply the versioned SQL. Inspect the resulting tables before enabling sign-in.
7. Authenticate the included [Cloudflare CLI](https://developers.cloudflare.com/cf/agents/) with `npx cf auth login`. Run `npx cf build` to validate the Worker bundle and `npx cf deploy --secrets-file <private-path>` to deploy with the required secrets. Keep the secret file outside the repository. Verify that the Worker has no public Workers URL. Redeploy Pages after adding its service binding and secret.
8. Verify signed-out API access fails, an incorrect password is rejected, and the correct password unlocks the existing board. Verify session persistence and logout on two independent browser contexts.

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

Inspect the live CSP and cookie headers on Pages. Verify password throttling, migration state, session logout and service binding behavior. Monitor Workers CPU for password verification and R2 usage with representative attachments. When a push does not trigger a build, verify that the Cloudflare Workers & Pages GitHub App has repository access and reconnect it from Pages **Settings → Build**.
