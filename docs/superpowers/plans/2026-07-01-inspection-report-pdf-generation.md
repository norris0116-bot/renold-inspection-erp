# Inspection Report PDF Generation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a reviewed, versioned workflow that creates one watermarked customer PDF inspection report for each order material from ERP master data, measured results, and categorized photos.

**Architecture:** Add a focused report domain module shared by the API and UI, keep immutable order/material/profile snapshots inside each report, and isolate HTML/PDF generation behind a renderer interface. Extend the existing JSON-backed server with report endpoints, use Sharp for report image derivatives, and use Playwright Chromium to print controlled A4 HTML to PDF.

**Tech Stack:** Node.js 20+, native ESM, existing vanilla HTML/CSS/JavaScript UI, Node test runner, Sharp, Playwright Chromium, JSON persistence.

---

## File structure

- Create `package.json`: runtime dependencies and test scripts.
- Create `src/report-domain.js`: report state machine, snapshots, tolerance evaluation, validation, numbering, and version helpers.
- Create `src/report-template.js`: safe A4 report HTML generation and pagination helpers.
- Create `src/report-ui.js`: report list, editor, photo, review, and history UI fragments.
- Create `report-renderer.mjs`: image derivative and HTML-to-PDF services.
- Modify `server.mjs`: route report APIs through the domain and renderer modules; normalize persisted report data.
- Modify `src/data.js`: seed inspection profiles, photo categories, and empty report collections.
- Modify `src/store.js`: client report API methods.
- Modify `src/app.js`: report navigation, form collection, file reads, submit/review actions, and refresh behavior.
- Modify `src/ui.js`: add report navigation and delegate report pages to `src/report-ui.js`.
- Modify `styles.css`: report editor, status, measurement grid, photo cards, and review layouts.
- Modify `deploy/alicloud-install.sh`: install production dependencies and Playwright Chromium prerequisites.
- Modify `deploy/ALIYUN-DEPLOY.md`: document storage, backup, and Chromium requirements.
- Create `tests/report-domain.test.mjs`: domain rules and state transitions.
- Create `tests/report-api.test.mjs`: report CRUD, upload, approval, generation, revision, and authorization.
- Create `tests/report-template.test.mjs`: escaping, sections, watermarks, pagination, and Not Applicable behavior.
- Create `tests/report-ui.test.mjs`: expected report controls by role and state.

### Task 1: Add explicit runtime dependencies and scripts

**Files:**
- Create: `package.json`
- Create: `package-lock.json` by running npm install

- [ ] **Step 1: Add a dependency contract**

```json
{
  "name": "superbus-third-party-inspection-erp",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "start": "node server.mjs",
    "test": "node --test",
    "test:reports": "node --test tests/report-*.test.mjs"
  },
  "dependencies": {
    "playwright": "^1.53.0",
    "sharp": "^0.34.0"
  }
}
```

- [ ] **Step 2: Install and lock dependencies**

Run: `npm install`

Expected: `package-lock.json` is created and npm exits 0.

- [ ] **Step 3: Verify the current suite on the explicit package contract**

Run: `npm test`

Expected: all existing 47 tests pass.

- [ ] **Step 4: Commit**

```bash
git add package.json package-lock.json
git commit -m "build: define report generation dependencies"
```

### Task 2: Create the report domain model and state machine

**Files:**
- Create: `src/report-domain.js`
- Test: `tests/report-domain.test.mjs`

- [ ] **Step 1: Write failing lifecycle and snapshot tests**

```js
import test from "node:test";
import assert from "node:assert/strict";
import { createReportSnapshot, transitionReport } from "../src/report-domain.js";

test("report snapshots one order material and profile version", () => {
  const report = createReportSnapshot({
    task: { id: "T1", poNumber: "970442", materialLines: [{ materialId: "M1", quantity: 470 }] },
    material: { id: "M1", partNo: "SBH4280Q", inspectionProfile: { version: "R1", dimensionalItems: [] } },
    line: { materialId: "M1", quantity: 470 },
    actor: { id: "U1", name: "Jiang" },
    now: "2026-07-01T00:00:00.000Z"
  });
  assert.equal(report.taskSnapshot.poNumber, "970442");
  assert.equal(report.materialSnapshot.partNo, "SBH4280Q");
  assert.equal(report.profileSnapshot.version, "R1");
  assert.equal(report.status, "draft");
});

test("only quality managers can approve submitted reports", () => {
  assert.throws(() => transitionReport({ status: "submitted" }, "approve", { role: "quality" }));
  assert.equal(transitionReport({ status: "submitted" }, "approve", { role: "quality_manager" }).status, "approved");
});
```

- [ ] **Step 2: Run the tests and verify they fail**

Run: `node --test tests/report-domain.test.mjs`

Expected: FAIL because `src/report-domain.js` does not exist.

- [ ] **Step 3: Implement the minimal report model**

```js
export const reportStatuses = ["draft", "submitted", "returned", "approved", "generated", "generation_failed", "superseded"];

export function createReportSnapshot({ task, material, line, actor, now = new Date().toISOString() }) {
  return {
    id: crypto.randomUUID(),
    taskId: task.id,
    materialId: material.id,
    status: "draft",
    version: 1,
    taskSnapshot: structuredClone(task),
    materialSnapshot: structuredClone({ ...material, inspectionProfile: undefined }),
    profileSnapshot: structuredClone(material.inspectionProfile),
    orderLineSnapshot: structuredClone(line),
    measurements: {},
    sectionResults: {},
    photos: [],
    audit: [{ action: "created", actorId: actor.id, at: now }],
    createdAt: now,
    updatedAt: now
  };
}

export function transitionReport(report, action, actor) {
  const allowed = {
    submit: ["draft", "returned"],
    return: ["submitted"],
    approve: ["submitted"]
  };
  if (!allowed[action]?.includes(report.status)) throw new Error("INVALID_REPORT_TRANSITION");
  if (["return", "approve"].includes(action) && actor.role !== "quality_manager" && actor.role !== "admin") throw new Error("FORBIDDEN");
  return { ...report, status: { submit: "submitted", return: "returned", approve: "approved" }[action] };
}
```

- [ ] **Step 4: Run the domain tests**

Run: `node --test tests/report-domain.test.mjs`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/report-domain.js tests/report-domain.test.mjs
git commit -m "feat: add inspection report domain model"
```

### Task 3: Add tolerance evaluation and submission validation

**Files:**
- Modify: `src/report-domain.js`
- Modify: `tests/report-domain.test.mjs`

- [ ] **Step 1: Write failing tolerance tests**

```js
import { evaluateMeasurement, validateReportForSubmission } from "../src/report-domain.js";

test("evaluates symmetric and asymmetric tolerances at their boundaries", () => {
  assert.equal(evaluateMeasurement({ nominal: 91.4, upper: 0.2, lower: -0.2 }, 91.6).result, "pass");
  assert.equal(evaluateMeasurement({ nominal: 66, upper: 0.4, lower: -0.2 }, 65.79).result, "fail");
});

test("requires disposition for an out-of-tolerance value", () => {
  const errors = validateReportForSubmission({ measurements: { D1: { result: "fail" } }, nonconformanceDisposition: "", photos: [], profileSnapshot: { photoCategories: [] } });
  assert.ok(errors.some((item) => item.code === "MISSING_DISPOSITION"));
});
```

- [ ] **Step 2: Verify the new tests fail**

Run: `node --test tests/report-domain.test.mjs`

Expected: FAIL because the evaluation and validation exports are missing.

- [ ] **Step 3: Implement structured tolerance and explicit validation errors**

```js
export function evaluateMeasurement(item, rawValue) {
  if (item.dataType === "ok_ng") return { rawValue, result: String(rawValue).toUpperCase() === "OK" ? "pass" : "fail" };
  const value = Number(rawValue);
  if (!Number.isFinite(value)) return { rawValue, result: "review", reason: "INVALID_NUMBER" };
  const min = Number(item.nominal) + Number(item.lower);
  const max = Number(item.nominal) + Number(item.upper);
  return { rawValue, value, min, max, result: value >= min && value <= max ? "pass" : "fail" };
}

export function validateReportForSubmission(report) {
  const errors = [];
  if (Object.values(report.measurements || {}).some((item) => item.result === "fail") && !String(report.nonconformanceDisposition || "").trim()) {
    errors.push({ code: "MISSING_DISPOSITION", path: "nonconformanceDisposition" });
  }
  for (const category of report.profileSnapshot?.photoCategories || []) {
    const count = (report.photos || []).filter((photo) => photo.categoryId === category.id).length;
    if (category.required && count < Number(category.minCount || 1)) errors.push({ code: "MISSING_REQUIRED_PHOTO", path: `photos.${category.id}` });
  }
  return errors;
}
```

- [ ] **Step 4: Run the domain suite**

Run: `node --test tests/report-domain.test.mjs`

Expected: PASS, including boundary-value cases.

- [ ] **Step 5: Commit**

```bash
git add src/report-domain.js tests/report-domain.test.mjs
git commit -m "feat: validate report measurements and required evidence"
```

### Task 4: Persist inspection profiles on materials

**Files:**
- Modify: `src/data.js`
- Modify: `server.mjs`
- Modify: `tests/api.test.mjs`
- Modify: `tests/materials-ui.test.mjs`
- Modify: `src/ui.js`
- Modify: `src/app.js`

- [ ] **Step 1: Add failing API and UI tests**

```js
test("quality manager can save a versioned material inspection profile", async () => {
  const response = await fetch(`${baseUrl}/api/materials/M-SBH4280Q/inspection-profile`, {
    method: "PUT",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ version: "R1", dimensionalItems: [{ id: "D1", nominal: 91.4, unit: "mm", lower: -0.2, upper: 0.2, tool: "Caliper", dataType: "number" }] })
  });
  assert.equal(response.status, 200);
});
```

- [ ] **Step 2: Run targeted tests and verify failure**

Run: `node --test tests/api.test.mjs tests/materials-ui.test.mjs`

Expected: FAIL with route/UI missing.

- [ ] **Step 3: Add profile defaults and a protected PUT route**

Add `settings.defaultPhotoCategories` in `src/data.js`, normalize `material.inspectionProfile`, and add `PUT /api/materials/:id/inspection-profile` in `server.mjs`. Validate unique item IDs, structured tolerances, positive sample counts, and manager/admin permission before saving a new profile version and material audit entry.

- [ ] **Step 4: Add the material profile editor**

In `src/ui.js`, add an “检验规范” section to material detail/edit pages with repeatable dimensional rows and photo category requirements. In `src/app.js`, collect rows into `inspectionProfile` and call the new route.

- [ ] **Step 5: Run tests**

Run: `node --test tests/api.test.mjs tests/materials-ui.test.mjs`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/data.js server.mjs src/ui.js src/app.js tests/api.test.mjs tests/materials-ui.test.mjs
git commit -m "feat: manage material inspection profiles"
```

### Task 5: Add report creation, read, and draft update APIs

**Files:**
- Modify: `server.mjs`
- Modify: `src/data.js`
- Create: `tests/report-api.test.mjs`

- [ ] **Step 1: Write failing API tests for one report per order material**

Test `POST /api/reports`, `GET /api/reports/:id`, and `PATCH /api/reports/:id`; assert snapshot immutability, duplicate-active-report rejection, editable-state enforcement, and material-line ownership.

- [ ] **Step 2: Verify failure**

Run: `node --test tests/report-api.test.mjs`

Expected: FAIL because report endpoints do not exist.

- [ ] **Step 3: Implement endpoints using report-domain helpers**

Add `reports: []` to normalized state. Create reports by resolving `taskId` plus `materialId`, snapshotting exactly one order line and the current profile. Draft updates accept only report result fields; snapshot fields, status, audit, version, and formal file references are server-controlled.

- [ ] **Step 4: Run API tests**

Run: `node --test tests/report-api.test.mjs`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server.mjs src/data.js src/report-domain.js tests/report-api.test.mjs
git commit -m "feat: add report draft APIs and immutable snapshots"
```

### Task 6: Build report list and step-based editor UI

**Files:**
- Create: `src/report-ui.js`
- Create: `tests/report-ui.test.mjs`
- Modify: `src/ui.js`
- Modify: `src/app.js`
- Modify: `src/store.js`
- Modify: `styles.css`

- [ ] **Step 1: Write failing UI tests**

Assert that a quality user sees six editor steps, prefilled snapshot values, measurement fields, completeness/errors, Save Draft, Preview, and Submit buttons; assert submitted reports are read-only.

- [ ] **Step 2: Verify UI tests fail**

Run: `node --test tests/report-ui.test.mjs`

Expected: FAIL because `src/report-ui.js` is missing.

- [ ] **Step 3: Implement focused report render functions**

Export `renderReportList`, `renderReportEditor`, `renderReportReview`, and `renderReportHistory` from `src/report-ui.js`. Keep escaping local and render measurement inputs with stable names `measurement.<itemId>.<sampleIndex>` so collection is deterministic.

- [ ] **Step 4: Wire navigation and stores**

Add `createReport`, `loadReport`, `updateReport`, and `submitReport` to `src/store.js`. Delegate report views from `src/ui.js`; collect step fields and call stores in `src/app.js`.

- [ ] **Step 5: Style and verify**

Run: `node --test tests/report-ui.test.mjs tests/materials-ui.test.mjs`

Expected: PASS with no regression in existing views.

- [ ] **Step 6: Commit**

```bash
git add src/report-ui.js src/ui.js src/app.js src/store.js styles.css tests/report-ui.test.mjs tests/materials-ui.test.mjs
git commit -m "feat: add step-based inspection report editor"
```

### Task 7: Add categorized photo uploads and derivatives

**Files:**
- Create: `report-renderer.mjs`
- Modify: `server.mjs`
- Modify: `src/app.js`
- Modify: `src/report-ui.js`
- Modify: `tests/report-api.test.mjs`

- [ ] **Step 1: Write failing upload tests**

Test JPEG/PNG acceptance, unsupported-type rejection, size-limit rejection, category requirement, safe filenames, sort order, deletion in editable states, and storage of original plus report derivative metadata.

- [ ] **Step 2: Verify failure**

Run: `node --test tests/report-api.test.mjs --test-name-pattern="photo"`

Expected: FAIL because upload endpoints are missing.

- [ ] **Step 3: Implement derivative generation**

```js
import sharp from "sharp";

export async function createReportImage(inputPath, outputPath) {
  const info = await sharp(inputPath).rotate().resize({ width: 1800, height: 1800, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toFile(outputPath);
  return { width: info.width, height: info.height, mimeType: "image/jpeg" };
}
```

- [ ] **Step 4: Add upload/update/delete routes and UI**

Use JSON base64 upload bodies capped before decoding. Store files beneath `data/report-files/<reportId>/`, never beneath the static root. Add category cards, preview thumbnails, caption, rotate, sort, and delete controls.

- [ ] **Step 5: Run report API and UI tests**

Run: `node --test tests/report-api.test.mjs tests/report-ui.test.mjs`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add report-renderer.mjs server.mjs src/app.js src/report-ui.js tests/report-api.test.mjs tests/report-ui.test.mjs
git commit -m "feat: add categorized report photo evidence"
```

### Task 8: Build the safe A4 report HTML template

**Files:**
- Create: `src/report-template.js`
- Create: `tests/report-template.test.mjs`

- [ ] **Step 1: Write failing template tests**

Assert escaped user text, fixed section order, `Not Applicable`, repeated table headings, out-of-tolerance class, photo continuation pages, report number/version/page placeholders, draft mark, and `SUPERBUS QC` watermark.

- [ ] **Step 2: Verify failure**

Run: `node --test tests/report-template.test.mjs`

Expected: FAIL because the template module is missing.

- [ ] **Step 3: Implement reusable page components**

```js
export function renderWatermark() {
  return '<div class="qc-watermark" aria-hidden="true">SUPERBUS QC</div>';
}

export function renderNotApplicable(title) {
  return `<section class="report-section"><h2>${escapeHtml(title)}</h2><p class="not-applicable">Not Applicable</p></section>`;
}

export function renderPhoto(photo) {
  return `<figure class="photo-frame"><img src="${fileUrl(photo.derivativePath)}" alt=""><figcaption>${escapeHtml(photo.caption || "")}</figcaption></figure>`;
}
```

Use print CSS with `@page { size: A4; margin: 14mm 12mm 16mm; }`, `break-inside: avoid`, bounded `.photo-frame`, and `object-fit: contain`.

- [ ] **Step 4: Run template tests**

Run: `node --test tests/report-template.test.mjs`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/report-template.js tests/report-template.test.mjs
git commit -m "feat: render inspection reports as safe A4 HTML"
```

### Task 9: Generate draft and formal PDFs

**Files:**
- Modify: `report-renderer.mjs`
- Modify: `server.mjs`
- Modify: `tests/report-api.test.mjs`

- [ ] **Step 1: Write failing renderer and API tests**

Inject a fake renderer into `createApp`; assert preview does not change state, formal generation requires approval, successful output stores hash/template version, and failure produces `generation_failed` without an empty formal file.

- [ ] **Step 2: Verify failure**

Run: `node --test tests/report-api.test.mjs --test-name-pattern="PDF|generation"`

Expected: FAIL because renderer injection and endpoints are missing.

- [ ] **Step 3: Implement Playwright PDF rendering**

```js
export async function renderPdf({ html, outputPath }) {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "networkidle" });
    await page.pdf({ path: outputPath, format: "A4", printBackground: true, preferCSSPageSize: true });
  } finally {
    await browser.close();
  }
}
```

- [ ] **Step 4: Add preview and formal generation endpoints**

Add `POST /api/reports/:id/preview` and internal formal generation after approval. Calculate SHA-256, file size, template version, and generation key before persisting the file reference.

- [ ] **Step 5: Run report tests**

Run: `node --test tests/report-api.test.mjs tests/report-template.test.mjs`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add report-renderer.mjs server.mjs tests/report-api.test.mjs
git commit -m "feat: generate draft and formal inspection PDFs"
```

### Task 10: Complete manager review, locking, and revisions

**Files:**
- Modify: `src/report-domain.js`
- Modify: `server.mjs`
- Modify: `src/report-ui.js`
- Modify: `src/app.js`
- Modify: `src/store.js`
- Modify: `tests/report-domain.test.mjs`
- Modify: `tests/report-api.test.mjs`
- Modify: `tests/report-ui.test.mjs`

- [ ] **Step 1: Add failing review and concurrency tests**

Test required return reason, manager-only approve, expected-version conflict, approved-data lock, generation retry, one active revision, old PDF retention, and prior version becoming `superseded` only after the revision generates successfully.

- [ ] **Step 2: Verify failure**

Run: `node --test tests/report-domain.test.mjs tests/report-api.test.mjs tests/report-ui.test.mjs`

Expected: FAIL on missing review/revision behavior.

- [ ] **Step 3: Implement review and revision endpoints**

Add `POST /api/reports/:id/submit`, `/return`, `/approve`, `/retry-generation`, and `/revisions`. Require `expectedUpdatedAt` for write conflict detection. Append immutable audit entries for every transition.

- [ ] **Step 4: Implement manager review UI**

Show completeness, exceptions, photos, preview, required return reason, approval action, generation failure/retry, version history, and formal downloads. Hide actions from non-managers.

- [ ] **Step 5: Run all report tests**

Run: `npm run test:reports`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/report-domain.js server.mjs src/report-ui.js src/app.js src/store.js tests/report-domain.test.mjs tests/report-api.test.mjs tests/report-ui.test.mjs
git commit -m "feat: add report review and version control"
```

### Task 11: Update deployment, storage, and backup documentation

**Files:**
- Modify: `.gitignore`
- Modify: `deploy/alicloud-install.sh`
- Modify: `deploy/ALIYUN-DEPLOY.md`
- Modify: `README.md`

- [ ] **Step 1: Add runtime storage ignores**

Add `data/report-files/` and `data/generated-reports/` to `.gitignore`, while keeping code and migration files tracked.

- [ ] **Step 2: Update install automation**

After `npm ci --omit=dev`, run `npx playwright install --with-deps chromium`. Create writable report directories owned by the service account and preserve them across releases.

- [ ] **Step 3: Document backup and restore**

Document that `data/database.json`, `data/report-files/`, and `data/generated-reports/` must be backed up atomically. Include disk capacity and file-permission checks.

- [ ] **Step 4: Verify a clean install command path**

Run: `npm ci && npm test`

Expected: dependency install exits 0 and all tests pass.

- [ ] **Step 5: Commit**

```bash
git add .gitignore deploy/alicloud-install.sh deploy/ALIYUN-DEPLOY.md README.md
git commit -m "docs: deploy and back up generated inspection reports"
```

### Task 12: End-to-end acceptance with the current report sample

**Files:**
- Create: `tests/fixtures/970442-SBH4280Q-report.json`
- Create: `tests/fixtures/report-photos/` with approved nonsensitive test images
- Create: `tests/report-e2e.test.mjs`
- Modify: `README.md`

- [ ] **Step 1: Create a sanitized acceptance fixture**

Represent order `970442`, part `SBH4280Q`, the 15 dimensional items, sample readings, external tests, result, photo categories, and `Not Applicable` sections without copying confidential production photos into Git.

- [ ] **Step 2: Add a PDF smoke test**

Generate a PDF into a temporary directory and assert: nonzero size, extracted title/report number, `SUPERBUS QC` on each page, all fixed section headings, correct Not Applicable text, and expected page count range.

- [ ] **Step 3: Run the complete suite**

Run: `npm test`

Expected: all legacy and report tests pass with zero failures.

- [ ] **Step 4: Perform visual QA**

Render every PDF page to PNG. Compare cover, dimensional tables, external test pages, nonconformance page, and horizontal/vertical photo pages against `【格式简化】970442-SBH4280Q.xlsx`. Reject any clipped table, stretched image, overflow, missing watermark, or incorrect page numbering.

- [ ] **Step 5: Run a clean-repository check**

Run: `git status --short`

Expected: only intentional fixture/test changes before the final commit.

- [ ] **Step 6: Commit**

```bash
git add tests/fixtures tests/report-e2e.test.mjs README.md
git commit -m "test: verify inspection report PDF end to end"
```

## Final verification gate

- [ ] Run `npm ci` from the tracked lock file.
- [ ] Run `npm test` and confirm zero failures.
- [ ] Start the ERP and complete create → fill → upload → submit → return → resubmit → approve → download.
- [ ] Verify a failed generation can be retried without duplicate formal versions.
- [ ] Render all pages of the `970442 / SBH4280Q` acceptance PDF and inspect them visually.
- [ ] Confirm every page has the correct report number, version, page count, and `SUPERBUS QC` watermark.
- [ ] Confirm portrait and landscape photos remain proportional and inside page borders.
- [ ] Confirm the Git worktree is clean.
