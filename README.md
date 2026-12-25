# PulseFit personal staging

This branch packages the web application for a single tester. The public pages include login, registration, privacy information and account deletion. The account data requires an authenticated session. Use sample data for testing. Production deployment and health-data compliance are out of scope for this configuration.

## Free deployment

Use the Render Blueprint on the pulsefit-render-free branch. Both resources explicitly use Free. Keep automatic sync disabled. Do not approve an upgrade or add a payment method for this test. A sleeping instance may take a minute to start. Treat the free cache as disposable.

Enter values privately on Render when creating the Blueprint.

- DATABASE_URL is a direct PostgreSQL connection string from a new empty Neon Free project. Use the default neondb database and a role that owns it. The app enforces verified TLS and channel binding. Schema migrations and USDA catalog initialization run at startup.
- PULSE_OWNER_EMAIL is the one email address allowed to register. Only use an inbox you control.
- RESEND_API_KEY is a restricted sending credential. MAIL_FROM is the verified sender email address. For a self-test, Resend's test sender onboarding@resend.dev is limited to the email address on your Resend account.
- The Blueprint generates SECRET_KEY and supplies the private REDIS_URL. Never put credentials in Git.

Server reminders, weekly digest scheduling and third-party login are disabled for this deployment. Gemini is optional and disabled by default. The separate private device journal is independent of this test service. No journal records are imported automatically.

After provisioning, check /api/v1/health and /api/v1/config, test email verification, then verify account deletion with a disposable test record. Use an independent backup before any schema changes. Free resources have quotas and no uptime guarantee.

## Checks

Run npm ci, npm run build, npm run unit and npm run portable in frontend using Node 24. The API uses Python 3.12. Use backend/requirements.lock, pytest, a disposable database and Redis for local tests. For PostgreSQL tests use a postgresql+psycopg URL. Set a random SECRET_KEY, DATABASE_URL, REDIS_URL and a local APP_URL. Run alembic upgrade head, python seed.py and python -m pytest from backend. Do not test against a live database.
