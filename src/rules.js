const managerRoles = ["admin", "manager", "coordinator"];
const materialManagerUsernames = new Set([
  "hongqun.xi@kas.group",
  "junhao.wu@kas.group",
  "qi.jiang@kas.group",
]);

export function canRoleManageTask(role) {
  return managerRoles.includes(role);
}

export function canRoleManageBilling(role) {
  return ["admin", "coordinator"].includes(role);
}

export function canUserViewBilling(user) {
  return isProjectUser(user);
}

export function canUserManageMaterials(user) {
  return user?.role === "admin" || materialManagerUsernames.has(user?.username);
}

export function canUserManageQuality(user) {
  return canUserManageMaterials(user);
}

export function canUserManageCommercial(user) {
  return isProjectUser(user);
}

export function getVisibleTasks(tasks, user) {
  if (["admin", "manager", "finance"].includes(user.role)) return tasks;
  if (user.role === "inspector") {
    const inspectorIdByUser = { "U-JUNHAO": "I-JUNHAO", "U-QI": "I-QI" };
    return tasks.filter((task) => task.inspectorId === inspectorIdByUser[user.id]);
  }
  return tasks.filter((task) => task.ownerId === user.id || user.role === "coordinator");
}

export function canMarkReportSent(task) {
  const reasons = [];
  const report = (task.documents || []).find((doc) => doc.type === "完整检验报告");
  if (!report?.uploaded) reasons.push("完整检验报告未上传");
  if (!task.reportNo) reasons.push("报告编号未填写");
  if (!task.result || task.result === "待客户确认") reasons.push("检验结论未最终确认");
  return { ok: reasons.length === 0, reasons };
}

export function getTaskRisks(task, today = new Date()) {
  const risks = [];
  const planned = parseDate(task.plannedInspectionDate);
  const sevenDaysLater = addDays(stripTime(today), 7);
  const missingDocs = (task.documents || []).filter((doc) => ["RENOLD PO", "客户图纸", "供应商图纸", "QCP"].includes(doc.type) && !doc.uploaded);

  if (missingDocs.length) risks.push({ code: "MISSING_DOCUMENTS", label: "资料缺失" });
  if (planned <= sevenDaysLater && planned >= stripTime(today) && !task.notifiedRenold) {
    risks.push({ code: "RENOLD_NOTICE_DUE", label: "检验前一周需通知 RENOLD" });
  }
  if (planned < stripTime(today) && !task.actualInspectionDate && task.status !== "已收款关闭") {
    risks.push({ code: "SUPPLIER_DELAY", label: "供应商延期或检验逾期" });
  }
  if (task.actualInspectionDate && task.reportStatus !== "已发送") {
    risks.push({ code: "REPORT_NOT_SENT", label: "报告未发送" });
  }
  if (task.renoldConfirmationRequired) risks.push({ code: "CUSTOMER_CONFIRMATION", label: "客户未确认" });
  if (task.supplierCorrectionRequired) risks.push({ code: "CORRECTION_REQUIRED", label: "待整改" });
  if (task.billingStatus === "已计费" && !task.paymentDate) risks.push({ code: "PAYMENT_OVERDUE", label: "逾期未收款" });
  return risks;
}

export function getDashboardMetrics(tasks, today = new Date()) {
  const start = stripTime(today);
  const end = addDays(start, 7);
  return {
    thisWeekInspections: tasks.filter((task) => inRange(parseDate(task.plannedInspectionDate), start, end)).length,
    nextWeekInspections: tasks.filter((task) => inRange(parseDate(task.plannedInspectionDate), addDays(start, 7), addDays(start, 14))).length,
    missingDocuments: tasks.filter((task) => getTaskRisks(task, today).some((risk) => risk.code === "MISSING_DOCUMENTS")).length,
    reportsNotSent: tasks.filter((task) => task.actualInspectionDate && task.reportStatus !== "已发送").length,
    waitingCustomer: tasks.filter((task) => task.status === "待客户确认" || task.renoldConfirmationRequired).length,
    waitingReinspection: tasks.filter((task) => task.status === "待复检" || task.result === "返工后复检").length,
    readyForBilling: tasks.filter((task) => task.reportStatus === "已发送" && ["未计费", "待纳入账单"].includes(task.billingStatus)).length,
    unpaidInvoices: tasks.filter((task) => task.billingStatus === "已计费" && !task.paymentDate).length,
  };
}

export function getMonthlyInspectionStats(state, month) {
  const tasks = state.tasks.filter((task) => {
    const date = task.actualInspectionDate || task.plannedInspectionDate;
    return date?.startsWith(month);
  });
  const supplierRows = state.suppliers
    .map((supplier) => {
      const supplierTasks = tasks.filter((task) => task.supplierId === supplier.id);
      return { supplierId: supplier.id, supplierName: supplier.name, count: supplierTasks.length };
    })
    .filter((row) => row.count > 0);
  return {
    month,
    total: tasks.length,
    statusCounts: countBy(tasks, "status"),
    resultCounts: countBy(tasks, "result"),
    suppliers: supplierRows,
  };
}

export function getSupplierYearStats(state, supplierId, year) {
  const supplier = state.suppliers.find((item) => item.id === supplierId);
  const prefix = String(year);
  const tasks = state.tasks.filter((task) => task.supplierId === supplierId && (task.actualInspectionDate || task.plannedInspectionDate || "").startsWith(prefix));
  const issueTasks = tasks.filter((task) => !["通过", ""].includes(task.result));
  const reinspectionTasks = tasks.filter((task) => task.result === "返工后复检" || task.status === "待复检");
  return {
    supplierId,
    supplierName: supplier?.name || supplierId,
    year,
    total: tasks.length,
    resultCounts: countBy(tasks, "result"),
    issueRate: ratio(issueTasks.length, tasks.length),
    reinspectionRate: ratio(reinspectionTasks.length, tasks.length),
    latestInspectionDate: tasks.map((task) => task.actualInspectionDate || task.plannedInspectionDate).sort().at(-1) || "",
    openTasks: tasks.filter((task) => task.status !== "已收款关闭").length,
    commonIssues: issueTasks.slice(0, 3).map((task) => task.issueSummary).filter(Boolean),
  };
}

function isProjectUser(user) {
  const title = user?.title || "";
  return user?.role === "admin" || user?.role === "coordinator" || title.includes("项目经理") || title.includes("项目专员");
}

function countBy(items, key) {
  return items.reduce((acc, item) => {
    const value = item[key] || "未填写";
    acc[value] = (acc[value] || 0) + 1;
    return acc;
  }, {});
}

function ratio(part, total) {
  return total ? Number((part / total).toFixed(2)) : 0;
}

function parseDate(value) {
  if (!value) return new Date("2999-12-31T00:00:00");
  return stripTime(new Date(`${value}T00:00:00`));
}

function stripTime(value) {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate());
}

function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function inRange(date, start, end) {
  return date >= start && date < end;
}
