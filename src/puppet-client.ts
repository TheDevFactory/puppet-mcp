/**
 * Puppet Enterprise API client.
 *
 * Handles authenticated HTTPS requests to PE services across multiple ports:
 *   - 8143: Orchestrator API
 *   - 4433: Classifier, RBAC, Activity Service
 *   - 8170: Code Manager
 *   - 8081: PuppetDB
 *   - 8140: Puppet Server
 */

import https from "node:https";
import http from "node:http";

export interface PuppetConfig {
  host: string;
  token: string;
  /** Skip TLS certificate verification (for self-signed certs). Default: false */
  rejectUnauthorized?: boolean;
  /** CA certificate PEM content for validating PE's certificate */
  caCert?: string;
}

interface RequestOptions {
  port: number;
  method: string;
  path: string;
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined>;
}

export class PuppetClient {
  private config: PuppetConfig;
  private agent: https.Agent;

  constructor(config: PuppetConfig) {
    this.config = config;
    this.agent = new https.Agent({
      rejectUnauthorized: config.rejectUnauthorized ?? false,
      ...(config.caCert ? { ca: config.caCert } : {}),
    });
  }

  private async request<T = unknown>(opts: RequestOptions): Promise<T> {
    const queryString = opts.query
      ? "?" +
        Object.entries(opts.query)
          .filter(([, v]) => v !== undefined)
          .map(
            ([k, v]) =>
              `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`
          )
          .join("&")
      : "";

    const url = `https://${this.config.host}:${opts.port}${opts.path}${queryString}`;
    const bodyStr = opts.body ? JSON.stringify(opts.body) : undefined;

    return new Promise<T>((resolve, reject) => {
      const req = https.request(
        url,
        {
          method: opts.method,
          agent: this.agent,
          headers: {
            "X-Authentication": this.config.token,
            "Content-Type": "application/json",
            ...(bodyStr ? { "Content-Length": Buffer.byteLength(bodyStr).toString() } : {}),
          },
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (chunk) => chunks.push(chunk));
          res.on("end", () => {
            const raw = Buffer.concat(chunks).toString("utf-8");
            if (
              res.statusCode &&
              res.statusCode >= 200 &&
              res.statusCode < 300
            ) {
              try {
                resolve(JSON.parse(raw) as T);
              } catch {
                resolve(raw as unknown as T);
              }
            } else {
              reject(
                new Error(
                  `Puppet API error ${res.statusCode} ${opts.method} ${opts.path}: ${raw}`
                )
              );
            }
          });
        }
      );
      req.on("error", reject);
      if (bodyStr) req.write(bodyStr);
      req.end();
    });
  }

  // ── Orchestrator API (port 8143) ──────────────────────────────────

  private orch<T = unknown>(
    method: string,
    path: string,
    body?: unknown,
    query?: Record<string, string | number | boolean | undefined>
  ) {
    return this.request<T>({
      port: 8143,
      method,
      path: `/orchestrator/v1${path}`,
      body,
      query,
    });
  }

  // -- Commands --
  async runPuppet(body: {
    environment?: string;
    scope: Record<string, unknown>;
    description?: string;
    noop?: boolean;
  }) {
    return this.orch("POST", "/command/deploy", body);
  }

  async runTask(body: {
    environment?: string;
    task: string;
    params?: Record<string, unknown>;
    scope: Record<string, unknown>;
    description?: string;
  }) {
    return this.orch("POST", "/command/task", body);
  }

  async runPlan(body: {
    plan_name: string;
    environment?: string;
    params?: Record<string, unknown>;
    description?: string;
  }) {
    return this.orch("POST", "/command/plan_run", body);
  }

  async stopJob(body: { job: string }) {
    return this.orch("POST", "/command/stop", body);
  }

  async stopPlan(body: { plan_job: string }) {
    return this.orch("POST", "/command/stop_plan", body);
  }

  // -- Jobs --
  async listJobs(query?: { limit?: number; offset?: number; order_by?: string }) {
    return this.orch("GET", "/jobs", undefined, query);
  }

  async getJob(jobId: string) {
    return this.orch("GET", `/jobs/${encodeURIComponent(jobId)}`);
  }

  async getJobNodes(jobId: string) {
    return this.orch("GET", `/jobs/${encodeURIComponent(jobId)}/nodes`);
  }

  async getJobReport(jobId: string) {
    return this.orch("GET", `/jobs/${encodeURIComponent(jobId)}/report`);
  }

  async getJobEvents(jobId: string) {
    return this.orch("GET", `/jobs/${encodeURIComponent(jobId)}/events`);
  }

  // -- Plan Jobs --
  async listPlanJobs(query?: { limit?: number; offset?: number }) {
    return this.orch("GET", "/plan_jobs", undefined, query);
  }

  async getPlanJob(jobId: string) {
    return this.orch("GET", `/plan_jobs/${encodeURIComponent(jobId)}`);
  }

  async getPlanJobEvents(jobId: string) {
    return this.orch("GET", `/plan_jobs/${encodeURIComponent(jobId)}/events`);
  }

  // -- Tasks --
  async listTasks(query?: { environment?: string }) {
    return this.orch("GET", "/tasks", undefined, query);
  }

  async getTask(module: string, taskName: string, query?: { environment?: string }) {
    return this.orch(
      "GET",
      `/tasks/${encodeURIComponent(module)}/${encodeURIComponent(taskName)}`,
      undefined,
      query
    );
  }

  // -- Plans --
  async listPlans(query?: { environment?: string }) {
    return this.orch("GET", "/plans", undefined, query);
  }

  async getPlan(module: string, planName: string, query?: { environment?: string }) {
    return this.orch(
      "GET",
      `/plans/${encodeURIComponent(module)}/${encodeURIComponent(planName)}`,
      undefined,
      query
    );
  }

  // -- Scheduled Jobs --
  async listScheduledJobs() {
    return this.orch("GET", "/scheduled_jobs");
  }

  async deleteScheduledJob(jobId: string) {
    return this.orch("DELETE", `/scheduled_jobs/${encodeURIComponent(jobId)}`);
  }

  // -- Inventory --
  async checkInventory(body: { nodes: string[] }) {
    return this.orch("POST", "/inventory", body);
  }

  // -- Usage --
  async getUsage() {
    return this.orch("GET", "/usage");
  }

  // ── Node Classifier API (port 4433) ──────────────────────────────

  private classifier<T = unknown>(
    method: string,
    path: string,
    body?: unknown,
    query?: Record<string, string | number | boolean | undefined>
  ) {
    return this.request<T>({
      port: 4433,
      method,
      path: `/classifier-api/v1${path}`,
      body,
      query,
    });
  }

  async listGroups() {
    return this.classifier("GET", "/groups");
  }

  async getGroup(groupId: string) {
    return this.classifier("GET", `/groups/${encodeURIComponent(groupId)}`);
  }

  async createGroup(body: {
    name: string;
    parent: string;
    environment?: string;
    classes?: Record<string, Record<string, unknown>>;
    rule?: unknown[];
    description?: string;
  }) {
    return this.classifier("POST", "/groups", body);
  }

  async updateGroup(groupId: string, body: Record<string, unknown>) {
    return this.classifier("POST", `/groups/${encodeURIComponent(groupId)}`, body);
  }

  async deleteGroup(groupId: string) {
    return this.classifier("DELETE", `/groups/${encodeURIComponent(groupId)}`);
  }

  async classifyNode(nodeName: string, body?: { fact?: Record<string, unknown> }) {
    return this.classifier("POST", `/classified/nodes/${encodeURIComponent(nodeName)}`, body);
  }

  async listClasses(query?: { environment?: string }) {
    return this.classifier("GET", "/classes", undefined, query);
  }

  async listEnvironments() {
    return this.classifier("GET", "/environments");
  }

  async getNodeCheckIns(nodeName: string) {
    return this.classifier("GET", `/nodes/${encodeURIComponent(nodeName)}/check_ins`);
  }

  async updateClasses() {
    return this.classifier("POST", "/update-classes");
  }

  async unpinFromAll(body: { nodes: string[] }) {
    return this.classifier("POST", "/commands/unpin-from-all", body);
  }

  // ── RBAC API (port 4433) ─────────────────────────────────────────

  private rbac<T = unknown>(
    method: string,
    path: string,
    body?: unknown,
    query?: Record<string, string | number | boolean | undefined>
  ) {
    return this.request<T>({
      port: 4433,
      method,
      path: `/rbac-api/v1${path}`,
      body,
      query,
    });
  }

  async listUsers() {
    return this.rbac("GET", "/users");
  }

  async getUser(userId: string) {
    return this.rbac("GET", `/users/${encodeURIComponent(userId)}`);
  }

  async getCurrentUser() {
    return this.rbac("GET", "/users/current");
  }

  async createUser(body: {
    login: string;
    email?: string;
    display_name?: string;
    role_ids?: number[];
    password?: string;
  }) {
    return this.rbac("POST", "/users", body);
  }

  async updateUser(userId: string, body: Record<string, unknown>) {
    return this.rbac("PUT", `/users/${encodeURIComponent(userId)}`, body);
  }

  async deleteUser(userId: string) {
    return this.rbac("DELETE", `/users/${encodeURIComponent(userId)}`);
  }

  async revokeUser(userId: string) {
    return this.rbac("POST", "/command/users/revoke", { sid: userId });
  }

  async reinstateUser(userId: string) {
    return this.rbac("POST", "/command/users/reinstate", { sid: userId });
  }

  async listRoles() {
    return this.rbac("GET", "/roles");
  }

  async getRole(roleId: number) {
    return this.rbac("GET", `/roles/${roleId}`);
  }

  async createRole(body: {
    display_name: string;
    description?: string;
    permissions?: Array<{ object_type: string; action: string; instance: string }>;
    user_ids?: string[];
    group_ids?: string[];
  }) {
    return this.rbac("POST", "/roles", body);
  }

  async listUserGroups() {
    return this.rbac("GET", "/groups");
  }

  async listPermissions() {
    return this.rbac("GET", "/permissions");
  }

  async generateToken(body: { login: string; password: string; lifetime?: string; label?: string }) {
    return this.rbac("POST", "/auth/token", body);
  }

  // ── Code Manager API (port 8170) ─────────────────────────────────

  private codeMgr<T = unknown>(
    method: string,
    path: string,
    body?: unknown,
    query?: Record<string, string | number | boolean | undefined>
  ) {
    return this.request<T>({
      port: 8170,
      method,
      path: `/code-manager/v1${path}`,
      body,
      query,
    });
  }

  async deployCode(body: {
    environments: string[];
    wait?: boolean;
    "deploy-all"?: boolean;
  }) {
    return this.codeMgr("POST", "/deploys", body);
  }

  async getDeployStatus() {
    return this.codeMgr("GET", "/deploys/status");
  }

  // ── PuppetDB API (port 8081) ─────────────────────────────────────

  private pdb<T = unknown>(
    method: string,
    path: string,
    body?: unknown,
    query?: Record<string, string | number | boolean | undefined>
  ) {
    return this.request<T>({
      port: 8081,
      method,
      path: `/pdb/query/v4${path}`,
      body,
      query,
    });
  }

  async pdbQuery(body: { query: string }) {
    return this.pdb("POST", "", body);
  }

  async listNodes(query?: { query?: string }) {
    return this.pdb("GET", "/nodes", undefined, query);
  }

  async getNode(certname: string) {
    return this.pdb("GET", `/nodes/${encodeURIComponent(certname)}`);
  }

  async getNodeFacts(certname: string) {
    return this.pdb("GET", `/nodes/${encodeURIComponent(certname)}/facts`);
  }

  async listFacts(query?: { query?: string }) {
    return this.pdb("GET", "/facts", undefined, query);
  }

  async listReports(query?: { query?: string; limit?: number; offset?: number }) {
    return this.pdb("GET", "/reports", undefined, query);
  }

  async listCatalogs(query?: { query?: string }) {
    return this.pdb("GET", "/catalogs", undefined, query);
  }

  async getResources(query?: { query?: string }) {
    return this.pdb("GET", "/resources", undefined, query);
  }

  async listFactNames() {
    return this.pdb("GET", "/fact-names");
  }

  async listEnvironmentsPdb() {
    return this.pdb("GET", "/environments");
  }

  async getInventory(query?: { query?: string }) {
    return this.pdb("GET", "/inventory", undefined, query);
  }

  // ── Status API ───────────────────────────────────────────────────

  async getServiceStatus(
    port: number,
    servicePath: string
  ) {
    return this.request({
      port,
      method: "GET",
      path: `/status/v1/services${servicePath ? `/${servicePath}` : ""}`,
    });
  }

  async getPEStatus() {
    return this.request({
      port: 4433,
      method: "GET",
      path: "/status/v1/services",
    });
  }

  async getOrchestratorStatus() {
    return this.request({
      port: 8143,
      method: "GET",
      path: "/status/v1/services",
    });
  }

  async getPuppetServerStatus() {
    return this.request({
      port: 8140,
      method: "GET",
      path: "/status/v1/services",
    });
  }

  async getPuppetDBStatus() {
    return this.request({
      port: 8081,
      method: "GET",
      path: "/status/v1/services",
    });
  }
}
