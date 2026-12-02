# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `oxlint-tsgolint` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.

## Quarterly reporting

The existing Reports library includes DES DV Exhibit F, DES SV Exhibit C, DV/SV SAGE, combined VOCA client/direct-service reporting, and Program Metrics. Existing monthly reports remain available. Report runs read source records and do not modify Dataverse.

Funder reports derive one date window from ending-year fiscal year and quarter, using October–September. Program Metrics uses July–June and independently deduplicates quarter and fiscal YTD clients. DES F reuses Exhibit E's served ledger; selected-period service recipients remain a separate measure. SAGE and VOCA use VOCA funding only, and receiving clients are always included in requesting.

Counted-row downloads accompany the four funder reports. Each source row carries its qualifying reason, source IDs, count key and contribution. Supporting rows can outnumber distinct clients. Program Metrics provides report-level export and print without a dedicated DQ download suite.

Review limitations before official submission: Hanna's SAGE case-management and advocacy service lists remain pending; shelter capacity is unavailable without an authoritative denominator; VOCA demographic fields without a qualifying form remain unknown. Request-only enrollment start boundaries, repeated-exit LOS, independent distinct YTD and current household membership for pet-parent verification are explicit review rules in the report. Missing/denied reads disable affected results rather than inventing zero.

Quarterly calculation and integration fixtures live in `src/services/quarterly*.regression.test.mjs`. Build with `npm run build`; lint with `npm run lint`; run focused fixtures with `node --test src/services/quarterly*.regression.test.mjs`.
