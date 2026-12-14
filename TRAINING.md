# SAE Training & Assessment

Participant: `https://sae-energy.site/training.html`

Trainer: `https://sae-energy.site/training-trainer.html`

The participant page has no trainer login or dashboard controls. Legacy `training.html?trainer=1` URLs redirect to the dedicated trainer page, preserving the session. QR codes and shared participant links continue to open `training.html`.

Default session: `skpi-i7267`, using the approved 15 foundational and operational CEG questions in SAE Supabase.

## Operation

1. Trainer signs in using an existing SAE admin, owner, or direktur account. Existing SAE sessions can also be resumed. No new production account or password is required.
2. Display/download the QR or copy the participant link. Participants enter their name and department. Their random identity token stays in the same browser; use that browser for both tests.
3. Select Pre-test and apply. Each participant explicitly starts their own server-timed attempt. Answers save automatically; refresh resumes the same deadline.
4. Select Menunggu / Materi training after the pre-test. Changing phase finalizes ongoing attempts using saved answers. Select Post-test after the training, then Selesai at completion.
5. Download the branded A4 PDF report from the trainer dashboard. It includes session details, completion counts, score averages, paired improvement, individual results, pagination, and signature spaces.

Live results refresh every three seconds while the page is visible. No individual participant data is public. Blank results are not treated as zero in averages. Improvement averages include only participants with both scores.

## Backend and isolation

- `supabase/training-service.sql` contains the isolated service-only API and indexes. Existing bank content is retained. Option order is deterministically shuffled per participant, identical for both tests; answer keys remain server-side.
- `training-api` validates the existing SAE server session for every trainer action. Its service key comes only from Supabase environment variables. Participant credentials are random bearer tokens stored hashed in the database.
- JWT gateway verification is disabled because the function implements its own trainer/participant authentication. Public calls only reveal session metadata and question count. Service RPC execution and training tables are revoked from anon/authenticated roles, and existing RLS remains enabled.
- All participant writes and phase changes lock the session row, preserving timer, grading, idempotency, and phase consistency. Expired attempts finalize on the next training API request using answers already saved before expiry.
- Browser assets are served locally, including pinned QR and PDF libraries. The operational index, security scripts, and supply chain code are unchanged.

## Verification

Run operational regressions from the repository root: `node --test tests/*.test.cjs`.

`tests/training-api.e2e.cjs` requires a disposable session starting with `e2e-` and a private JSON file containing a temporary trainer token, via `TRAINING_E2E_AUTH_FILE`. Never commit credentials. It checks authorization, registration, key secrecy, autosave, scoring, repeat submissions, paired tests, and trainer results. Remove test fixture accounts, sessions, questions, participants, attempts, and server sessions after testing.

The current 15-question bank starts with UPS terminology and common uses, then covers AC/DC, rectifier, inverter, battery operation, floating, bypass, HMI, alarms, and safety. Participants do not receive answer keys. The API supplies question counts for page text, progress, submission checks, scoring, and trainer reports.

A trainer can reopen a finished session by selecting a phase and confirming the reopen action. Existing participant attempts and submitted scores are preserved; reopening does not provide a retake. Switching directly from post-test to pre-test still requires finishing the session first.
