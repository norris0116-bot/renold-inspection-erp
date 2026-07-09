import test from "node:test";
import assert from "node:assert/strict";
import { seedState } from "../src/data.js";
import { renderShell } from "../src/ui.js";

const adminUser = { name: "Norris You", username: "norris.you@kas.group", role: "admin", title: "项目经理" };
const qualityUser = { name: "Hongqun Xi", username: "hongqun.xi@kas.group", role: "manager", title: "质量经理" };
const managerUser = { name: "Yuling Wang", username: "yuling.wang@kas.group", role: "coordinator", title: "项目专员" };

test("materials list has fast fuzzy search filters and compact open actions", () => {
  const state = seedState();
  const root = { innerHTML: "" };
  const filters = {
    status: "all",
    materialQuery: "",
    materialSupplierId: "all",
    materialDrawingStatus: "all",
    selectedMaterialId: "M-RW-2207",
  };

  renderShell(root, state, qualityUser, "materials", state.tasks[0].id, filters, null);

  assert.equal(root.innerHTML.includes('name="materialQuery"'), true);
  assert.equal(root.innerHTML.includes('name="materialSupplierId"'), true);
  assert.equal(root.innerHTML.includes('name="materialDrawingStatus"'), true);
  assert.equal(root.innerHTML.includes("data-material-row"), true);
  assert.equal(root.innerHTML.includes("data-search="), true);
  assert.equal(root.innerHTML.includes('data-view="material-detail"'), true);
  assert.equal(root.innerHTML.includes('data-view="material-new"'), true);
  assert.equal(root.innerHTML.includes('data-material-id="M-RW-2207"'), true);
  assert.equal(root.innerHTML.includes('data-form="material-update"'), false);
  assert.equal(root.innerHTML.includes('data-form="create-material"'), false);
  assert.equal(root.innerHTML.includes("人民币"), true);
  assert.equal(root.innerHTML.includes("产品单价"), true);
});

test("materials list rows carry searchable part and drawing fields", () => {
  const state = seedState();
  const root = { innerHTML: "" };
  const filters = {
    status: "all",
    materialQuery: "RC-18",
    materialSupplierId: "all",
    materialDrawingStatus: "all",
  };

  renderShell(root, state, qualityUser, "materials", state.tasks[0].id, filters, null);

  assert.equal(root.innerHTML.includes("Roller Chain"), true);
  assert.equal(root.innerHTML.includes("LY-RC-18B-A"), true);
  assert.equal(root.innerHTML.includes("SL-RW-2207"), true);
});

test("material new view only contains the create form", () => {
  const state = seedState();
  const root = { innerHTML: "" };

  renderShell(root, state, qualityUser, "material-new", state.tasks[0].id, { status: "all" }, null);

  assert.equal(root.innerHTML.includes('data-form="create-material"'), true);
  assert.equal(root.innerHTML.includes('name="materialQuery"'), false);
  assert.equal(root.innerHTML.includes('data-view="materials"'), true);
  assert.equal(root.innerHTML.includes('data-action="material-file-upload"'), true);
  assert.equal(root.innerHTML.includes('name="customerDrawingFilesUpload"'), true);
  assert.equal(root.innerHTML.includes('name="reportTemplateFilesUpload"'), true);
  assert.equal(root.innerHTML.includes("拖拽或选择文件"), true);
});

test("material detail view is read-only with edit action and records", () => {
  const state = seedState();
  const root = { innerHTML: "" };
  const filters = {
    status: "all",
    selectedMaterialId: "M-RW-2207",
  };

  renderShell(root, state, qualityUser, "material-detail", state.tasks[0].id, filters, null);

  assert.equal(root.innerHTML.includes("Chain Wheel"), true);
  assert.equal(root.innerHTML.includes('data-view="materials"'), true);
  assert.equal(root.innerHTML.includes('data-view="material-edit"'), true);
  assert.equal(root.innerHTML.includes('data-view="material-drawing-change"'), true);
  assert.equal(root.innerHTML.includes("修改物料"), true);
  assert.equal(root.innerHTML.includes("图纸变更"), true);
  assert.equal(root.innerHTML.includes("技术信息"), true);
  assert.equal(root.innerHTML.includes("操作记录"), true);
  assert.equal(root.innerHTML.includes("执行图纸"), true);
  assert.equal(root.innerHTML.includes("参考图纸"), true);
  assert.equal(root.innerHTML.includes("drawing-use-tag execution"), true);
  assert.equal(root.innerHTML.includes("drawing-use-tag reference"), true);
  assert.equal(root.innerHTML.includes("attachment-card"), true);
  assert.equal(root.innerHTML.includes("file-chip"), true);
  assert.equal(root.innerHTML.includes("file-icon"), true);
  assert.equal(root.innerHTML.includes("<ul>"), false);
  assert.equal(root.innerHTML.includes('data-form="material-update"'), false);
  assert.equal(root.innerHTML.includes('data-form="material-change"'), false);
  assert.equal(root.innerHTML.includes('name="reportTemplateFilesUpload"'), false);
});

test("material edit view contains update forms and file drop controls", () => {
  const state = seedState();
  const root = { innerHTML: "" };
  const filters = {
    status: "all",
    selectedMaterialId: "M-RW-2207",
  };

  renderShell(root, state, qualityUser, "material-edit", state.tasks[0].id, filters, null);

  assert.equal(root.innerHTML.includes("修改物料"), true);
  assert.equal(root.innerHTML.includes('data-form="material-update"'), true);
  assert.equal(root.innerHTML.includes('data-form="material-change"'), false);
  assert.equal(root.innerHTML.includes("主图纸号"), false);
  assert.equal(root.innerHTML.includes('name="drawingNo"'), false);
  assert.equal(root.innerHTML.includes('name="drawingExecutionTarget"'), true);
  assert.equal(root.innerHTML.includes("客户图纸作为执行图纸"), true);
  assert.equal(root.innerHTML.includes("供应商图纸作为执行图纸"), true);
  assert.equal(root.innerHTML.includes('name="reportTemplateFiles"'), true);
  assert.equal(root.innerHTML.includes('name="reportTemplateFilesUpload"'), true);
  assert.equal(root.innerHTML.includes('data-file-field'), true);
  assert.equal(root.innerHTML.includes('data-view="material-detail"'), true);
});

test("material drawing change view manages drawing version separately", () => {
  const state = seedState();
  const root = { innerHTML: "" };
  const filters = {
    status: "all",
    selectedMaterialId: "M-RW-2207",
  };

  renderShell(root, state, qualityUser, "material-drawing-change", state.tasks[0].id, filters, null);

  assert.equal(root.innerHTML.includes("图纸版本变更"), true);
  assert.equal(root.innerHTML.includes("当前最新图纸"), true);
  assert.equal(root.innerHTML.includes('data-form="material-change"'), true);
  assert.equal(root.innerHTML.includes('name="drawingTarget"'), true);
  assert.equal(root.innerHTML.includes('name="drawingUsage"'), true);
  assert.equal(root.innerHTML.includes("作为执行图纸"), true);
  assert.equal(root.innerHTML.includes("作为参考图纸"), true);
  assert.equal(root.innerHTML.includes("主图纸"), false);
  assert.equal(root.innerHTML.includes('value="main"'), false);
  assert.equal(root.innerHTML.includes("变更后图纸文件"), true);
  assert.equal(root.innerHTML.includes('name="attachmentFilesUpload"'), true);
  assert.equal(root.innerHTML.includes('data-view="material-detail"'), true);
});

test("non-quality user can view materials but cannot operate material management", () => {
  const state = seedState();
  const root = { innerHTML: "" };

  renderShell(root, state, managerUser, "dashboard", state.tasks[0].id, { status: "all" }, null);
  assert.equal(root.innerHTML.includes('data-view="materials"'), true);

  renderShell(root, state, managerUser, "materials", state.tasks[0].id, {
    status: "all",
    materialQuery: "",
    materialSupplierId: "all",
    materialDrawingStatus: "all",
  }, null);
  assert.equal(root.innerHTML.includes('data-form="create-material"'), false);
  assert.equal(root.innerHTML.includes('data-view="material-new"'), false);
  assert.equal(root.innerHTML.includes('name="materialQuery"'), true);
  assert.equal(root.innerHTML.includes("物料管理仅限质量人员维护，其他人员可查看技术资料。"), true);

  renderShell(root, state, managerUser, "material-detail", state.tasks[0].id, {
    status: "all",
    selectedMaterialId: "M-RW-2207",
  }, null);
  assert.equal(root.innerHTML.includes("Chain Wheel"), true);
  assert.equal(root.innerHTML.includes('data-form="material-update"'), false);
  assert.equal(root.innerHTML.includes('data-form="material-change"'), false);
  assert.equal(root.innerHTML.includes('data-view="material-edit"'), false);
});

test("settings view limits master data editing by role", () => {
  const state = seedState();
  const root = { innerHTML: "" };

  renderShell(root, state, managerUser, "settings", state.tasks[0].id, { status: "all" }, null);

  assert.equal(root.innerHTML.includes('data-form="supplier-save"'), true);
  assert.equal(root.innerHTML.includes("新增供应商"), true);
  assert.equal(root.innerHTML.includes('data-form="inspector-save"'), false);
  assert.equal(root.innerHTML.includes('data-form="user-save"'), false);
  assert.equal(root.innerHTML.includes("人员账号"), false);
  assert.equal(root.innerHTML.includes("仅管理员可修改供应商信息"), true);

  renderShell(root, state, adminUser, "settings", state.tasks[0].id, { status: "all" }, null);

  assert.equal(root.innerHTML.includes('data-form="supplier-save"'), true);
  assert.equal(root.innerHTML.includes('data-form="inspector-save"'), true);
  assert.equal(root.innerHTML.includes('data-form="user-save"'), true);
  assert.equal(root.innerHTML.includes("基础资料"), true);
  assert.equal(root.innerHTML.includes("人员账号"), true);
  assert.equal(root.innerHTML.includes('name="email"'), true);
  assert.equal(root.innerHTML.includes('name="position"'), true);
  assert.equal(root.innerHTML.includes('name="mobile"'), true);
  assert.equal(root.innerHTML.includes('name="password"'), true);
});

test("billing module is temporarily hidden", () => {
  const state = seedState();
  const root = { innerHTML: "" };

  renderShell(root, state, adminUser, "dashboard", state.tasks[0].id, { status: "all" }, null);
  assert.equal(root.innerHTML.includes('data-view="billing"'), false);
  assert.equal(root.innerHTML.includes("月度计费"), false);

  renderShell(root, state, managerUser, "dashboard", state.tasks[0].id, { status: "all" }, null);
  assert.equal(root.innerHTML.includes('data-view="billing"'), false);

  renderShell(root, state, qualityUser, "dashboard", state.tasks[0].id, { status: "all" }, null);
  assert.equal(root.innerHTML.includes('data-view="billing"'), false);

  renderShell(root, state, adminUser, "billing", state.tasks[0].id, { status: "all" }, null);
  assert.equal(root.innerHTML.includes("月度计费模块已暂时取消"), true);
});

test("statistics page focuses on inspection counts without money", () => {
  const state = seedState();
  const root = { innerHTML: "" };
  const stats = {
    monthly: { month: "2026-06", total: 3, statusCounts: { 已预约: 1 }, resultCounts: { 通过: 1 }, suppliers: [{ supplierId: "S-SHINELINK", supplierName: "Shinelink", count: 2 }] },
    supplierYear: { supplierId: "S-SHINELINK", supplierName: "Shinelink", year: "2026", total: 8, resultCounts: { 通过: 6 }, issueRate: 0.25, reinspectionRate: 0.1, latestInspectionDate: "2026-06-24", openTasks: 3, commonIssues: [] },
  };

  renderShell(root, state, adminUser, "stats", state.tasks[0].id, { status: "all", statsMonth: "2026-06", statsSupplierId: "S-SHINELINK", statsYear: "2026" }, stats);

  assert.equal(root.innerHTML.includes("统计分析"), true);
  assert.equal(root.innerHTML.includes("金额"), false);
  assert.equal(root.innerHTML.includes("AUD"), false);
  assert.equal(root.innerHTML.includes("人民币"), false);
});

test("inspection tasks are split into new list and detail views", () => {
  const state = seedState();
  const root = { innerHTML: "" };

  renderShell(root, state, managerUser, "task-new", state.tasks[0].id, {
    status: "all",
    taskMaterialQuery: "",
  }, null);
  assert.equal(root.innerHTML.includes("新增检验任务"), true);
  assert.equal(root.innerHTML.includes('data-form="create-task"'), true);
  assert.equal(root.innerHTML.includes("task-create-form"), true);
  assert.equal(root.innerHTML.includes("task-meta-grid"), true);
  assert.equal(root.innerHTML.includes('name="plannedInspectionDate"'), false);
  assert.equal(root.innerHTML.includes('name="supplierConfirmedShipDate"'), false);
  assert.equal(root.innerHTML.includes('name="taskMaterialQuery"'), true);
  assert.equal(root.innerHTML.includes("物料筛选"), true);
  assert.equal(root.innerHTML.includes("task-material-panel"), true);
  assert.equal(root.innerHTML.includes("task-material-filter-row"), true);
  assert.equal(root.innerHTML.includes("task-create-actions"), true);
  assert.equal(root.innerHTML.includes("task-material-table"), true);
  assert.equal(root.innerHTML.includes("1-8"), false);
  assert.equal(root.innerHTML.includes("可选择多个物料，不拆分 PO"), true);

  renderShell(root, state, managerUser, "task-list", state.tasks[0].id, {
    status: "all",
    taskQuery: "",
    taskSupplierId: "all",
    taskStatus: "active",
  }, null);
  assert.equal(root.innerHTML.includes("任务列表"), true);
  assert.equal(root.innerHTML.includes('name="taskQuery"'), true);
  assert.equal(root.innerHTML.includes('name="taskSupplierId"'), true);
  assert.equal(root.innerHTML.includes('name="taskMonth"'), true);
  assert.equal(root.innerHTML.includes("REN-QA-2026-001"), false);
  assert.equal(root.innerHTML.includes("RNL-45821"), true);

  renderShell(root, state, qualityUser, "detail", state.tasks[0].id, { status: "all" }, null);
  assert.equal(root.innerHTML.includes("任务详情"), true);
  assert.equal(root.innerHTML.indexOf("订单物料明细") < root.innerHTML.indexOf("流程推进"), true);
  assert.equal(root.innerHTML.includes("供应商信息"), true);
  assert.equal(root.innerHTML.includes("下单时间"), true);
  assert.equal(root.innerHTML.includes("客户期望交货时间"), true);
  assert.equal(root.innerHTML.includes("订单版本管理"), false);
  assert.equal(root.innerHTML.includes("质量相关信息"), false);
  assert.equal(root.innerHTML.includes("商务信息"), false);
  assert.equal(root.innerHTML.includes("流程推进"), true);
  assert.equal(root.innerHTML.includes('data-workflow-board'), true);
  assert.equal(root.innerHTML.includes("供应商承诺交货时间"), true);
  assert.equal(root.innerHTML.includes("物料准备"), true);
  assert.equal(root.innerHTML.includes("预约检验"), true);
  assert.equal(root.innerHTML.includes("现场检验"), true);
  assert.equal(root.innerHTML.includes("第1步"), true);
  assert.equal(root.innerHTML.includes("第2步"), true);
  assert.equal(root.innerHTML.includes("第3步"), true);
  assert.equal(root.innerHTML.includes('name="issueSummary"'), false);
  assert.equal(root.innerHTML.includes("报告提交"), true);
  assert.equal(root.innerHTML.includes("客户确认"), true);
  assert.equal(root.innerHTML.includes('name="reinspectionPlannedDate"'), false);
  assert.equal(root.innerHTML.includes("待处理"), true);
  assert.equal(root.innerHTML.includes("已完成"), true);
  assert.equal(root.innerHTML.includes("客户期望交货时间"), true);
  assert.equal(root.innerHTML.includes("供应商承诺交货时间"), true);
  assert.equal(root.innerHTML.includes("检验报告上传"), true);
  assert.equal(root.innerHTML.includes('name="reportFiles"'), true);
  assert.equal(root.innerHTML.includes('name="reportFile-REN-QA-2026-001-L1"'), true);
  assert.equal(root.innerHTML.includes('data-form="workflow-order-update"'), false);
  assert.equal(root.innerHTML.includes('data-form="workflow-quality-update"'), true);
  assert.equal(root.innerHTML.includes('data-form="task-quality-update"'), false);
  assert.equal(root.innerHTML.includes('data-form="task-commercial-update"'), false);
  assert.equal(root.innerHTML.includes("修改订单内容"), false);
  assert.equal(root.innerHTML.includes('data-form="order-summary-update"'), false);
  assert.equal(root.innerHTML.includes('data-form="order-lines-update"'), false);
  assert.equal(root.innerHTML.includes("资料待完善"), true);
});

test("admin can operate both quality and commercial sections in task detail", () => {
  const state = seedState();
  const root = { innerHTML: "" };

  renderShell(root, state, adminUser, "detail", state.tasks[0].id, { status: "all" }, null);

  assert.equal(root.innerHTML.includes('data-form="task-quality-update"'), false);
  assert.equal(root.innerHTML.includes('data-form="task-commercial-update"'), false);
  assert.equal(root.innerHTML.includes("修改订单内容"), true);
  assert.equal(root.innerHTML.includes("订单总价"), true);
  assert.equal(root.innerHTML.includes("订单操作"), true);
  assert.equal(root.innerHTML.includes("修改会自动记录"), true);
  assert.equal(root.innerHTML.includes('data-view="order-edit"'), true);
  assert.equal(root.innerHTML.includes('data-form="order-summary-update"'), false);
  assert.equal(root.innerHTML.includes('data-form="order-lines-update"'), false);
  assert.equal(root.innerHTML.includes('data-form="order-version-update"'), false);
  assert.equal(root.innerHTML.includes('data-form="workflow-order-update"'), true);
  assert.equal(root.innerHTML.includes('data-form="workflow-quality-update"'), true);
  assert.equal(root.innerHTML.includes("质量人员可编辑"), false);
  assert.equal(root.innerHTML.includes("项目人员可编辑"), false);
});

test("task detail warns when actual inspection is later than supplier commitment", () => {
  const state = seedState();
  const root = { innerHTML: "" };
  state.tasks[0] = {
    ...state.tasks[0],
    supplierConfirmedShipDate: "2026-06-20",
    actualInspectionDate: "2026-06-25",
  };

  renderShell(root, state, adminUser, "detail", state.tasks[0].id, { status: "all" }, null);

  assert.equal(root.innerHTML.includes("检验日期晚于供应商承诺交货时间"), true);
  assert.equal(root.innerHTML.includes("可能影响交付，请及时协调"), true);
});

test("customer confirmation hides reinspection fields after release and shows them when reinspection is required", () => {
  const state = seedState();
  const root = { innerHTML: "" };

  renderShell(root, state, adminUser, "detail", state.tasks[0].id, { status: "all" }, null);
  assert.equal(root.innerHTML.includes('data-action="customer-decision-toggle"'), true);
  assert.equal(root.innerHTML.includes('data-reinspection-panel'), true);
  assert.equal(root.innerHTML.includes('data-reinspection-hint'), true);
  assert.equal(root.innerHTML.includes('data-reinspection-panel><div class="reinspection-box"'), false);
  assert.equal(root.innerHTML.includes('class="is-hidden" data-reinspection-panel'), true);

  state.tasks[0] = {
    ...state.tasks[0],
    customerDecision: "需要复检/返工",
  };
  renderShell(root, state, adminUser, "detail", state.tasks[0].id, { status: "all" }, null);
  assert.equal(root.innerHTML.includes("复检安排"), true);
  assert.equal(root.innerHTML.includes("复检物料"), true);
  assert.equal(root.innerHTML.includes('name="reinspectionMaterialId"'), true);
  assert.equal(root.innerHTML.includes('data-action="reinspection-material-toggle"'), true);
  assert.equal(root.innerHTML.includes('name="reinspectionPlannedDate"'), true);
  assert.equal(root.innerHTML.includes('name="reinspectionReportFile-REN-QA-2026-001-L1"'), true);
});

test("order edit page contains order and material editing forms", () => {
  const state = seedState();
  const root = { innerHTML: "" };

  renderShell(root, state, adminUser, "order-edit", state.tasks[0].id, { status: "all" }, null);

  assert.equal(root.innerHTML.includes("修改订单内容"), true);
  assert.equal(root.innerHTML.includes('data-form="order-summary-update"'), true);
  assert.equal(root.innerHTML.includes('data-form="order-lines-update"'), true);
  assert.equal(root.innerHTML.includes('data-form="order-version-update"'), true);
  assert.equal(root.innerHTML.includes('name="lineQuantity-REN-QA-2026-001-L1"'), true);
  assert.equal(root.innerHTML.includes('name="linePrice-REN-QA-2026-001-L1"'), true);
  assert.equal(root.innerHTML.includes('select name="addMaterialId"'), true);
  assert.equal(root.innerHTML.includes('name="addMaterialSearch"'), true);
  assert.equal(root.innerHTML.includes('data-action="order-add-material-filter"'), true);
  assert.equal(root.innerHTML.includes('data-action="order-add-material-select"'), true);
  assert.equal(root.innerHTML.includes("新增单价"), true);
  assert.equal(root.innerHTML.includes("返回任务详情"), true);
});

test("order material editor searches only current supplier materials", () => {
  const state = seedState();
  const root = { innerHTML: "" };

  renderShell(root, state, adminUser, "order-edit", state.tasks[0].id, { status: "all" }, null);

  assert.equal(root.innerHTML.includes("Sprocket / SP-90"), true);
  assert.equal(root.innerHTML.includes("Chain Wheel / RW-2207"), true);
  assert.equal(root.innerHTML.includes("（已在订单中）"), true);
  assert.equal(root.innerHTML.includes("Roller Chain / RC-18B"), false);
  assert.equal(root.innerHTML.includes("仅显示 Shinelink 的物料"), true);
});

test("order material editor marks supplier duplicates as disabled", () => {
  const state = seedState();
  const sameSupplierMaterials = state.materials.filter((material) => material.supplierId === state.tasks[0].supplierId);
  state.tasks[0].materialLines = sameSupplierMaterials.map((material, index) => ({
    id: `LINE-${index + 1}`,
    materialId: material.id,
    productName: material.name,
    partNo: material.partNo,
    quantity: 1,
    supplierUnitPrice: material.supplierUnitPrice || 0,
    lineAmount: material.supplierUnitPrice || 0,
  }));
  const root = { innerHTML: "" };

  renderShell(root, state, adminUser, "order-edit", state.tasks[0].id, { status: "all" }, null);

  assert.equal(root.innerHTML.includes("（已在订单中）"), true);
  assert.equal(root.innerHTML.includes("disabled"), true);
  assert.equal(root.innerHTML.includes("禁止重复新增"), true);
});

test("report submission uses per-material file upload controls", () => {
  const state = seedState();
  const root = { innerHTML: "" };

  renderShell(root, state, qualityUser, "detail", state.tasks[0].id, { status: "all" }, null);

  assert.equal(root.innerHTML.includes("拖拽或选择报告文件"), true);
  assert.equal(root.innerHTML.includes('class="report-upload"'), true);
  assert.equal(root.innerHTML.includes('type="file"'), true);
  assert.equal(root.innerHTML.includes('name="reportFile-REN-QA-2026-001-L1"'), true);
  assert.equal(root.innerHTML.includes('name="reportFileText-REN-QA-2026-001-L1"'), true);
});

