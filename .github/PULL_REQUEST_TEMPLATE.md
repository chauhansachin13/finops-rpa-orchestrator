## Summary
<!-- Describe the change and which tier(s) are affected: db / rpa-worker / backend-java / frontend -->

## Checklist
- [ ] Schema changes reflected in `db/schema.sql` and JPA entities (`ddl-auto: validate` verified)
- [ ] Idempotency keys, `@Version` optimistic locking, or audit trail events preserved
- [ ] `backend-java`: `mvn -B test` passes
- [ ] `rpa-worker`: `ruff check .` and `pytest -v` pass
- [ ] `frontend`: `npm run build` passes
- [ ] Documentation / metrics cite only observed tool outputs

## Verification Evidence
<!-- Paste exact command outputs / test counts -->
