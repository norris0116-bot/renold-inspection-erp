import test from "node:test";
import assert from "node:assert/strict";
import { seedState } from "../src/data.js";
import {
  canRoleManageTask,
  canUserManageCommercial,
  canUserManageMaterials,
  canUserManageQuality,
  canMarkReportSent,
  getTaskRisks,
  getDashboardMetrics,
  getMonthlyInspectionStats,
  getSupplierYearStats,
} from "../src/rules.js";

test("seed data contains RENOLD inspection users, suppliers, and tasks", () => {
  const state = seedState();
  assert.equal(state.customers[0].name, "RENOLD");
  assert.equal(state.suppliers.some((supplier) => supplier.name === "Shinelink"), true);
  assert.equal(state.suppliers.some((supplier) => supplier.name === "来源"), true);
  assert.equal(state.tasks.length >= 5, true);
  assert.equal(state.tasks.every((task) => task.renoldPo), true);
});

test("seed data contains requested staff accounts and material drawings", () => {
  const state = seedState();
  const usernames = state.users.map((user) => user.username).sort();
  assert.deepEqual(usernames, [
    "hongqun.xi@kas.group",
    "junhao.wu@kas.group",
    "norris.you@kas.group",
    "qi.jiang@kas.group",
    "yuling.wang@kas.group",
  ]);
  assert.equal(state.users.every((user) => user.password === "123456"), true);
  assert.equal(state.users.find((user) => user.username === "norris.you@kas.group")?.role, "admin");
  assert.notEqual(state.users.find((user) => user.username === "hongqun.xi@kas.group")?.role, "admin");
  assert.equal(canUserManageMaterials(state.users.find((user) => user.username === "hongqun.xi@kas.group")), true);
  assert.equal(state.materials.some((material) => material.customerDrawingNo && material.supplierDrawingNo), true);
  assert.equal(state.materials.every((material) => material.partNo && (material.customerDrawingNo || material.supplierDrawingNo)), true);
});

test("role permissions allow managers and coordinators to manage tasks", () => {
  assert.equal(canRoleManageTask("admin"), true);
  assert.equal(canRoleManageTask("manager"), true);
  assert.equal(canRoleManageTask("coordinator"), true);
  assert.equal(canRoleManageTask("finance"), false);
});

test("admin has full module permissions", () => {
  const admin = { username: "norris.you@kas.group", role: "admin", title: "项目经理" };
  assert.equal(canUserManageMaterials(admin), true);
  assert.equal(canUserManageQuality(admin), true);
  assert.equal(canUserManageCommercial(admin), true);
});

test("task cannot be marked sent to RENOLD without uploaded report", () => {
  const state = seedState();
  const task = state.tasks.find((item) => item.id === "REN-QA-2026-001");
  const result = canMarkReportSent(task);
  assert.equal(result.ok, false);
  assert.equal(result.reasons.includes("完整检验报告未上传"), true);
});

test("risk rules detect missing documents and report not sent", () => {
  const state = seedState();
  const task = state.tasks.find((item) => item.id === "REN-QA-2026-001");
  const risks = getTaskRisks(task, new Date("2026-06-17"));
  assert.equal(risks.some((risk) => risk.code === "MISSING_DOCUMENTS"), true);
  assert.equal(risks.some((risk) => risk.code === "RENOLD_NOTICE_DUE"), true);
});

test("dashboard metrics count upcoming inspections and billing work", () => {
  const state = seedState();
  const metrics = getDashboardMetrics(state.tasks, new Date("2026-06-17"));
  assert.equal(metrics.nextWeekInspections >= 1, true);
  assert.equal(metrics.missingDocuments >= 1, true);
  assert.equal(metrics.readyForBilling >= 1, true);
});

test("monthly statistics list suppliers inspected in the selected month", () => {
  const state = seedState();
  const stats = getMonthlyInspectionStats(state, "2026-06");
  assert.equal(stats.total >= 1, true);
  assert.equal(stats.suppliers.some((row) => row.supplierName === "来源"), true);
});

test("supplier yearly statistics summarize results and reinspection rate", () => {
  const state = seedState();
  const stats = getSupplierYearStats(state, "S-SHINELINK", 2026);
  assert.equal(stats.supplierName, "Shinelink");
  assert.equal(stats.total >= 2, true);
  assert.equal(stats.resultCounts["返工后复检"] >= 1, true);
  assert.equal(stats.reinspectionRate > 0, true);
});
