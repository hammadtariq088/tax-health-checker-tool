# Tax Support Hub

Local development for individual Pakistan return checks. The database starts empty. Use **synthetic files only**. There are no preloaded rules, years, guidance or accounts. The homepage links to a fictional sample report at `/demo` in every environment. It has no connection to the review pipeline.

## Production origin

Set the server-side variable `APP_ORIGIN=https://tax-health-checker-tool.vercel.app` in Vercel for Production and redeploy. Production API writes require this exact HTTPS origin and a matching Host. Missing configuration, preview aliases and wildcard domains are rejected. For local development, run `npm run dev` and use `localhost` or `127.0.0.1` with the same port as the server.

## Hosted Supabase with local Next.js

Follow the [hosted setup checklist](HOSTED_SETUP.md) for the SQL Editor scripts, first admin, environment template, route list and verification steps. No Docker is needed for this path. Do not run the local stack instructions against a hosted project.

## Optional local Docker setup

Use Node.js 24, npm and Docker with Linux containers. Run these commands from the project root.

```sh
npm ci
cp -n .env.example .env.local
npx supabase start
npx supabase status
```

The bundled Supabase CLI applies the versioned migrations to a fresh local stack. For an existing disposable local stack, apply pending migrations with `npx supabase migration up` against the local default. Do not link a remote project. Keep credentials out of logs and source control.

1. In `.env.local`, set the local API URL (http://127.0.0.1:54321), publishable key and secret key using the local status output. Legacy anon and service_role keys can be used in the corresponding fields. All three variables are server-side. Set `PROCESSING_MODE=synthetic` for local mocks. Leave OpenAI credentials blank and the approval flags false.
2. Open the local Studio URL from the CLI. In Authentication, create a confirmed synthetic user with email and password. Open signup is disabled. Copy the user UUID. In the **local** SQL editor, replace the placeholder and run the following once.

```sql
with tenant as (
  insert into public.organisations(name) values ('Local testing') returning id
)
insert into public.memberships(user_id, org_id, role)
select '<local-auth-user-uuid>'::uuid, id, 'admin' from tenant;
```

3. Run `npm run dev`. Guests can use the [checker](http://127.0.0.1:3000) without an account. Admins sign in at [Admin login](http://127.0.0.1:3000/admin/login). The dev and start scripts bind to loopback.

## Phase 7 workflow

- Apply [the Phase 7 migration](supabase/migrations/20261231000100_phase7.sql) once after the original schema and retention migrations. It preserves existing report owners and document data. Aggregate scan counts start with retained reports and count new scan runs even after they expire. In a multi-organisation installation, set the server-only `PUBLIC_ORGANISATION_ID` to one organisation UUID. With exactly one organisation it is inferred.
- Upload approved non-personal PDF or DOCX files at `/admin/knowledge-base`. The private object uses an opaque key and the filename is the admin title. Documents saved while processing is disabled remain drafts. Indexing runs on upload when enabled. Opening the library after enabling processing resumes up to ten queued drafts per visit. Approve indexed versions for search. Replacements immediately archive the old version. Use retry for interrupted jobs after 15 minutes. Existing documents without file size metadata display Unknown.
- The server extracts the stated tax year and explicit comparisons with severity. Neither a rate nor a severity is supplied by the model. Source statements without enough evidence, ambiguous years and competing passages require manual review. Only approved active sources are eligible for retrieval. The supported comparison subset uses exact decimal amounts or explicit labelled fields. It is not a general tax-law interpreter. Validate behaviour with approved fixtures before enabling live processing.
- Guest report access uses a random HttpOnly cookie and a server-side session. Clearing cookies loses access. Reports expire after 24 hours by default and can be deleted earlier. The expiry job removes content, and the independent lead record retains contact consent with a nullable report reference. No taxpayer file is stored.
- Admins manage requests at `/admin/leads`. The demo report is fictional, but its contact form submits real lead records when connected. No messages are sent automatically. Sample, synthetic and report requests are distinct. The optional generic consultation link requires a confirmed digits-only international number.
- Reference processing and reviews use per-user or per-guest budgets, plus public organisation limits. Only approved guidance and guidance-derived queries reach OpenAI in the explicitly enabled provider path. The mock path stays offline. Do not enable request body logging, tracking scripts, or sensitive URL logging.

## Verification

```sh
npm test
npm run typecheck
npm run test:e2e
TSH_TEST_DRAFTS=1 npm run test:e2e -- --grep 'disabled processing'
npm run build
```

- Offline tests use synthetic PDFs and DOCX, deterministic local vectors, mocked structured responses, and in-memory PostgreSQL with pgvector. Supabase-owned Auth and Storage tables are stubbed for these SQL checks. No Docker or provider credentials are needed.
- Browser tests use Chrome if available at `/usr/bin/google-chrome`, otherwise install Playwright Chromium using `npx playwright install chromium`. The default test server uses loopback ports 3198 and 3199 with an isolated HTTP stub. OpenAI calls are disabled.
- For a disposable local Supabase stack, run `npm run test:db` for the pgTAP suite. Then run the following to exercise real local Auth, Storage, PostgREST and vector search with mocked OpenAI. This test creates a temporary synthetic admin and organisation, exercises duplicate uploads, publication, replacement and deletion, then attempts cleanup.

```sh
LOCAL_SUPABASE_TEST=1 node --env-file=.env.local node_modules/@playwright/test/cli.js test
```

## Before any use with client data

Live processing is disabled. The approved provider path requires explicit configuration of `PROCESSING_MODE=approved`, all four approval and spending flags from the template, and an API key. Keep them off for this phase. The server accepts loopback Supabase URLs and standard HTTPS project origins under supabase.co. Synthetic vectors have a distinct model identifier and cannot be used for provider search. Use a separate clean database for approved material. A change of embedding model requires fresh indexing, reviewer approval and retrieval evaluation. The SQL vector column and embedding calls both use 1536 dimensions.

Obtain approved guidance, anonymised returns, exact expected findings and citations, field mappings, source-backed comparisons, retention and data-processing approval. Validate each year and layout, calibrate the cutoff against relevant and irrelevant passages, confirm withdrawal behavior and verify the provider configuration before any live trials. Synthetic checks cannot establish tax correctness, privacy compliance or real-world retrieval quality.

Provider references include [Supabase SSR](https://supabase.com/docs/guides/auth/server-side/creating-a-client), [private Storage policies](https://supabase.com/docs/guides/storage/security/access-control), [pgvector](https://supabase.com/docs/guides/database/extensions/pgvector), [OpenAI embeddings](https://developers.openai.com/api/docs/guides/embeddings) and [Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs).
