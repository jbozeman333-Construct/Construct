# Construct

Source snapshot of the two deployed Railway Bun services, imported December 2, 2026.

- `construct-preview/index.tsx`: Construct marketplace application.
- `construct-one/index.tsx`: timekeeping and jobsite application.

Both use Bun and PostgreSQL. Railway supplies environment variables. Do not commit credentials or database exports. The services currently run as Railway Functions; this repository is a source snapshot, not an automatic deployment connection.

Environment variable names: `DATABASE_URL`, `PORT`, `APP_ORIGIN`, `RESET_EMAIL_FROM`, `RESEND_API_KEY`, `MARKETPLACE_URL`, `ONE_ORIGIN` (as applicable to each service).
