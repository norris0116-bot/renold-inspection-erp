const SESSION_KEY = "third-party-inspection-erp-session";

export async function loadState(token) {
  return apiRequest("/api/state", { token });
}

export async function loadStats(token, month, supplierId, year) {
  const params = new URLSearchParams({ month, supplierId, year: String(year) });
  return apiRequest(`/api/stats?${params.toString()}`, { token });
}

export function getSession() {
  const raw = localStorage.getItem(SESSION_KEY);
  return raw ? JSON.parse(raw) : null;
}

export function setSession(token, user) {
  localStorage.setItem(SESSION_KEY, JSON.stringify({ token, user }));
}

export function clearSession() {
  localStorage.removeItem(SESSION_KEY);
}

export async function authenticate(username, password) {
  return apiRequest("/api/login", { method: "POST", body: { username, password } });
}

export async function createTask(token, task) {
  return apiRequest("/api/tasks", { method: "POST", token, body: task });
}

export async function createMaterial(token, material) {
  return apiRequest("/api/materials", { method: "POST", token, body: material });
}

export async function updateMaterial(token, materialId, patch) {
  return apiRequest(`/api/materials/${encodeURIComponent(materialId)}`, { method: "PATCH", token, body: patch });
}

export async function updateTask(token, taskId, patch) {
  return apiRequest(`/api/tasks/${encodeURIComponent(taskId)}`, { method: "PATCH", token, body: patch });
}

export async function createMasterData(token, collection, record) {
  return apiRequest(`/api/master-data/${encodeURIComponent(collection)}`, { method: "POST", token, body: record });
}

export async function updateMasterData(token, collection, recordId, patch) {
  return apiRequest(`/api/master-data/${encodeURIComponent(collection)}/${encodeURIComponent(recordId)}`, { method: "PATCH", token, body: patch });
}

export async function resetDemoData(token) {
  return apiRequest("/api/admin/reset", { method: "POST", token });
}

async function apiRequest(path, { method = "GET", token, body } = {}) {
  const headers = { accept: "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body) headers["content-type"] = "application/json";
  const response = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.message || "服务器请求失败。");
  return payload;
}
