# Tax Support Hub

A Next.js and TypeScript interface preview for an individual Tax Return Health Checker. The three routes are the checker at `/`, the fictional report at `/results` and the admin preview at `/knowledge-base`.

## Local development

Use Node.js 24 and npm. Open this folder and run the following commands.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). No environment variables or paid services are needed.

## Production build check

```sh
npm run typecheck
npm run build
npm start
```

## Demo walkthrough

1. Choose a fictional PDF or DOCX, or open the sample report directly. The summary always uses the same example data.
2. Expand a finding and try all three sample scenarios. WhatsApp opens a local preview dialog.
3. Open Knowledge base. Add sample entries or select files. Change the year and status, then search or remove an entry. Reload to reset.

File contents are never processed. Names and sizes are held in component state. Changes can be lost on navigation or refresh. Do not use confidential records. The admin screen is a public mock-up. There is no authentication, Supabase backend, OpenAI call, RAG index, or real access gate. All tax examples are fictional.

The supplied logo is for Tax Support Hub. Montserrat licensing is in public/montserrat.txt.
