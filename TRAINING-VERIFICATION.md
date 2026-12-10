# Training verification — 10 December 2026

Public deployment: https://sae-energy.site/training.html

## Completed checks

- Existing operational regression suite: 24 tests passed.
- Live training API: trainer login and authorization, join code validation, idempotent registration/start/submit, persisted answers, server-side scoring, hidden answer keys, paired pre/post attempts, and phase controls passed.
- Identical answer selections returned identical pre/post scores in the isolated API session (36.67 / 36.67).
- Expired-deadline verification: a late submission could not replace previously saved answers; an empty saved attempt finalized at 0. This check ran in a rolled-back transaction.
- Real Chromium on the public website: HTTP 200, session metadata, SAE logo, responsive mobile layout, participant registration, 30-question pre-test, autosave, refresh/resume, submission, post-test, and score comparison passed.
- Trainer UI with synthetic API responses: login form, phase controls, 75 result rows, QR participant link, SVG download, and PDF download passed. The generated PDF was four A4 pages.
- No browser JavaScript errors.
- Supabase critical-security check: no issues. Training tables have RLS, and anon/authenticated roles cannot execute the service RPC.

Browser evidence and logs: https://github.com/setyosae-source/panel-system/actions/runs/48555298427

## Test isolation

The real participant browser flow used only the disposable e2e session. Trainer authentication was tested against the real API separately; trainer UI and large PDF tests used synthetic responses and did not expose a trainer credential to GitHub Actions.

The temporary account is disabled, its password hash was replaced with random data, and its role reduced to teknisi. The disposable session is finished, marked as an archived E2E test, and its join code cleared. Its synthetic records remain isolated as verification evidence; they are excluded from the SKPI report.

The operational index, security client, supply chain code, and 30 original SKPI question records were preserved.

## Repeatable checks

The workflow runs operational regressions, public-page checks, and synthetic trainer/report browser tests on training frontend changes. An optional repository variable TRAINING_E2E_SESSION enables the real participant sequence against a separately prepared disposable e2e session; the test coordinator must open post-test after pre-test submission. No credentials are committed.
