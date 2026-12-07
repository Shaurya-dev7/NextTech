## Summary

<!-- Describe what this PR changes and why. Link any related issues (e.g., Fixes #12). -->

## Type of Change

- [ ] `feat`: New feature
- [ ] `fix`: Bug fix
- [ ] `docs`: Documentation / visual updates
- [ ] `refactor`: Code refactoring (no functional change)
- [ ] `test`: Tests / verification scripts
- [ ] `chore`: CI / build / dependency updates

## Verification Checklist

- [ ] Backend invariant tests pass (`pytest`)
- [ ] Frontend lint and production build pass (`cd frontend && npm run lint && npm run build`)
- [ ] No raw datasets (`data/raw/`), processed CSVs, model weights (`models/`), or secrets (`.env`) included
- [ ] Public Display Board endpoints remain strictly Zero-PII (`sc_st`, `bpl`, `is_in_detention` omitted)
