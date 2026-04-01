#!/usr/bin/env node

/**
 * Puppet Enterprise MCP Server
 *
 * Exposes Puppet Enterprise APIs as MCP tools for AI assistants.
 * Supports Orchestrator, Node Classifier, RBAC, Code Manager, PuppetDB, and Status APIs.
 *
 * Configuration via environment variables:
 *   PUPPET_HOST     – PE primary server hostname (required)
 *   PUPPET_TOKEN    – PE API token (required)
 *   PUPPET_CA_CERT  – CA certificate PEM content (optional)
 *   PUPPET_TLS_VERIFY – Set to "true" to enforce TLS verification (default: false)
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod/v4";
import { PuppetClient } from "./puppet-client.js";

// ── Configuration ────────────────────────────────────────────────────

function getConfig() {
  const host = process.env.PUPPET_HOST;
  const token = process.env.PUPPET_TOKEN;
  if (!host || !token) {
    console.error(
      "Missing required environment variables: PUPPET_HOST, PUPPET_TOKEN"
    );
    process.exit(1);
  }
  return {
    host,
    token,
    caCert: process.env.PUPPET_CA_CERT,
    rejectUnauthorized: process.env.PUPPET_TLS_VERIFY === "true",
  };
}

const puppet = new PuppetClient(getConfig());

// ── Helper ───────────────────────────────────────────────────────────

function json(data: unknown): string {
  return JSON.stringify(data, null, 2);
}

async function call(fn: () => Promise<unknown>): Promise<{ content: Array<{ type: "text"; text: string }> }> {
  try {
    const result = await fn();
    return { content: [{ type: "text" as const, text: json(result) }] };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return { content: [{ type: "text" as const, text: `Error: ${msg}` }] };
  }
}

// ── Server Setup ─────────────────────────────────────────────────────

const server = new McpServer({
  name: "puppet-enterprise",
  version: "1.0.0",
});

// ═══════════════════════════════════════════════════════════════════════
// ORCHESTRATOR – Commands
// ═══════════════════════════════════════════════════════════════════════

server.tool(
  "puppet_run",
  "Run Puppet on nodes on demand (enforce or noop mode)",
  {
    environment: z.string().optional().describe("Puppet environment (default: production)"),
    scope: z.record(z.string(), z.unknown()).describe("Target scope, e.g. {\"nodes\": [\"node1.example.com\"]}"),
    noop: z.boolean().optional().describe("Run in no-op (dry run) mode"),
    description: z.string().optional().describe("Description of the run"),
  },
  async (params) => call(() => puppet.runPuppet(params))
);

server.tool(
  "run_task",
  "Run a Puppet task on specified nodes",
  {
    task: z.string().describe("Task name, e.g. 'package' or 'mymodule::mytask'"),
    scope: z.record(z.string(), z.unknown()).describe("Target scope, e.g. {\"nodes\": [\"node1\"]}"),
    params: z.record(z.string(), z.unknown()).optional().describe("Task parameters"),
    environment: z.string().optional().describe("Puppet environment"),
    description: z.string().optional().describe("Description of the task run"),
  },
  async (params) => call(() => puppet.runTask(params))
);

server.tool(
  "run_plan",
  "Run a Puppet plan",
  {
    plan_name: z.string().describe("Plan name, e.g. 'mymodule::myplan'"),
    params: z.record(z.string(), z.unknown()).optional().describe("Plan parameters"),
    environment: z.string().optional().describe("Puppet environment"),
    description: z.string().optional().describe("Description of the plan run"),
  },
  async (params) => call(() => puppet.runPlan(params))
);

server.tool(
  "stop_job",
  "Stop a running orchestrator job",
  {
    job: z.string().describe("Job ID to stop"),
  },
  async (params) => call(() => puppet.stopJob(params))
);

server.tool(
  "stop_plan",
  "Stop a running plan job",
  {
    plan_job: z.string().describe("Plan job ID to stop"),
  },
  async (params) => call(() => puppet.stopPlan(params))
);

// ═══════════════════════════════════════════════════════════════════════
// ORCHESTRATOR – Jobs
// ═══════════════════════════════════════════════════════════════════════

server.tool(
  "list_jobs",
  "List orchestrator jobs with optional pagination",
  {
    limit: z.number().optional().describe("Max jobs to return"),
    offset: z.number().optional().describe("Offset for pagination"),
    order_by: z.string().optional().describe("Field to order results by"),
  },
  async (params) => call(() => puppet.listJobs(params))
);

server.tool(
  "get_job",
  "Get details of a specific orchestrator job",
  {
    job_id: z.string().describe("Job ID"),
  },
  async ({ job_id }) => call(() => puppet.getJob(job_id))
);

server.tool(
  "get_job_nodes",
  "Get nodes involved in a specific job",
  {
    job_id: z.string().describe("Job ID"),
  },
  async ({ job_id }) => call(() => puppet.getJobNodes(job_id))
);

server.tool(
  "get_job_report",
  "Get the report/summary for a specific job",
  {
    job_id: z.string().describe("Job ID"),
  },
  async ({ job_id }) => call(() => puppet.getJobReport(job_id))
);

server.tool(
  "get_job_events",
  "Get events that occurred during a job",
  {
    job_id: z.string().describe("Job ID"),
  },
  async ({ job_id }) => call(() => puppet.getJobEvents(job_id))
);

// ═══════════════════════════════════════════════════════════════════════
// ORCHESTRATOR – Plan Jobs
// ═══════════════════════════════════════════════════════════════════════

server.tool(
  "list_plan_jobs",
  "List plan jobs with optional pagination",
  {
    limit: z.number().optional().describe("Max plan jobs to return"),
    offset: z.number().optional().describe("Offset for pagination"),
  },
  async (params) => call(() => puppet.listPlanJobs(params))
);

server.tool(
  "get_plan_job",
  "Get details of a specific plan job",
  {
    job_id: z.string().describe("Plan job ID"),
  },
  async ({ job_id }) => call(() => puppet.getPlanJob(job_id))
);

server.tool(
  "get_plan_job_events",
  "Get events from a specific plan job",
  {
    job_id: z.string().describe("Plan job ID"),
  },
  async ({ job_id }) => call(() => puppet.getPlanJobEvents(job_id))
);

// ═══════════════════════════════════════════════════════════════════════
// ORCHESTRATOR – Tasks & Plans
// ═══════════════════════════════════════════════════════════════════════

server.tool(
  "list_tasks",
  "List available Puppet tasks",
  {
    environment: z.string().optional().describe("Filter by Puppet environment"),
  },
  async (params) => call(() => puppet.listTasks(params))
);

server.tool(
  "get_task",
  "Get details of a specific task",
  {
    module: z.string().describe("Module name"),
    task_name: z.string().describe("Task name"),
    environment: z.string().optional().describe("Puppet environment"),
  },
  async ({ module, task_name, environment }) =>
    call(() => puppet.getTask(module, task_name, { environment }))
);

server.tool(
  "list_plans",
  "List available Puppet plans",
  {
    environment: z.string().optional().describe("Filter by Puppet environment"),
  },
  async (params) => call(() => puppet.listPlans(params))
);

server.tool(
  "get_plan",
  "Get details of a specific plan",
  {
    module: z.string().describe("Module name"),
    plan_name: z.string().describe("Plan name"),
    environment: z.string().optional().describe("Puppet environment"),
  },
  async ({ module, plan_name, environment }) =>
    call(() => puppet.getPlan(module, plan_name, { environment }))
);

// ═══════════════════════════════════════════════════════════════════════
// ORCHESTRATOR – Scheduled Jobs, Inventory, Usage
// ═══════════════════════════════════════════════════════════════════════

server.tool(
  "list_scheduled_jobs",
  "List all scheduled orchestrator jobs",
  {},
  async () => call(() => puppet.listScheduledJobs())
);

server.tool(
  "delete_scheduled_job",
  "Delete a scheduled orchestrator job",
  {
    job_id: z.string().describe("Scheduled job ID"),
  },
  async ({ job_id }) => call(() => puppet.deleteScheduledJob(job_id))
);

server.tool(
  "check_inventory",
  "Verify the orchestrator can reach specified nodes",
  {
    nodes: z.array(z.string()).describe("List of node certnames to check"),
  },
  async ({ nodes }) => call(() => puppet.checkInventory({ nodes }))
);

server.tool(
  "get_usage",
  "Get active node deployment usage details",
  {},
  async () => call(() => puppet.getUsage())
);

// ═══════════════════════════════════════════════════════════════════════
// NODE CLASSIFIER
// ═══════════════════════════════════════════════════════════════════════

server.tool(
  "list_node_groups",
  "List all node groups from the classifier",
  {},
  async () => call(() => puppet.listGroups())
);

server.tool(
  "get_node_group",
  "Get a specific node group by ID",
  {
    group_id: z.string().describe("Node group UUID"),
  },
  async ({ group_id }) => call(() => puppet.getGroup(group_id))
);

server.tool(
  "create_node_group",
  "Create a new node group in the classifier",
  {
    name: z.string().describe("Group name"),
    parent: z.string().describe("Parent group UUID"),
    environment: z.string().optional().describe("Puppet environment"),
    classes: z.record(z.string(), z.unknown()).optional().describe("Classes to assign, e.g. {\"ntp\": {\"servers\": [\"time.example.com\"]}}"),
    rule: z.array(z.unknown()).optional().describe("Classification rule array"),
    description: z.string().optional().describe("Group description"),
  },
  async (params) => call(() => puppet.createGroup(params as Parameters<typeof puppet.createGroup>[0]))
);

server.tool(
  "update_node_group",
  "Update an existing node group",
  {
    group_id: z.string().describe("Node group UUID"),
    updates: z.record(z.string(), z.unknown()).describe("Fields to update (name, classes, rule, environment, etc.)"),
  },
  async ({ group_id, updates }) => call(() => puppet.updateGroup(group_id, updates))
);

server.tool(
  "delete_node_group",
  "Delete a node group from the classifier",
  {
    group_id: z.string().describe("Node group UUID"),
  },
  async ({ group_id }) => call(() => puppet.deleteGroup(group_id))
);

server.tool(
  "classify_node",
  "Get classification data for a specific node",
  {
    node_name: z.string().describe("Node certname"),
    fact: z.record(z.string(), z.unknown()).optional().describe("Facts to use for classification"),
  },
  async ({ node_name, fact }) => call(() => puppet.classifyNode(node_name, fact ? { fact } : undefined))
);

server.tool(
  "list_classes",
  "List all classes known to the node classifier",
  {
    environment: z.string().optional().describe("Filter by Puppet environment"),
  },
  async (params) => call(() => puppet.listClasses(params))
);

server.tool(
  "list_environments",
  "List environments known to the node classifier",
  {},
  async () => call(() => puppet.listEnvironments())
);

server.tool(
  "get_node_check_ins",
  "Get check-in history for a node",
  {
    node_name: z.string().describe("Node certname"),
  },
  async ({ node_name }) => call(() => puppet.getNodeCheckIns(node_name))
);

server.tool(
  "update_classes",
  "Trigger the classifier to refresh class definitions from the Puppet Server",
  {},
  async () => call(() => puppet.updateClasses())
);

server.tool(
  "unpin_nodes",
  "Unpin specified nodes from all node groups",
  {
    nodes: z.array(z.string()).describe("List of node certnames to unpin"),
  },
  async ({ nodes }) => call(() => puppet.unpinFromAll({ nodes }))
);

// ═══════════════════════════════════════════════════════════════════════
// RBAC – Users
// ═══════════════════════════════════════════════════════════════════════

server.tool(
  "list_users",
  "List all PE users (local and remote)",
  {},
  async () => call(() => puppet.listUsers())
);

server.tool(
  "get_user",
  "Get details of a specific user",
  {
    user_id: z.string().describe("User SID"),
  },
  async ({ user_id }) => call(() => puppet.getUser(user_id))
);

server.tool(
  "get_current_user",
  "Get details of the currently authenticated user",
  {},
  async () => call(() => puppet.getCurrentUser())
);

server.tool(
  "create_user",
  "Create a new local PE user",
  {
    login: z.string().describe("Username / login"),
    email: z.string().optional().describe("Email address"),
    display_name: z.string().optional().describe("Display name"),
    role_ids: z.array(z.number()).optional().describe("Role IDs to assign"),
    password: z.string().optional().describe("Initial password"),
  },
  async (params) => call(() => puppet.createUser(params))
);

server.tool(
  "update_user",
  "Update an existing PE user",
  {
    user_id: z.string().describe("User SID"),
    updates: z.record(z.string(), z.unknown()).describe("Fields to update"),
  },
  async ({ user_id, updates }) => call(() => puppet.updateUser(user_id, updates))
);

server.tool(
  "delete_user",
  "Delete a PE user",
  {
    user_id: z.string().describe("User SID"),
  },
  async ({ user_id }) => call(() => puppet.deleteUser(user_id))
);

server.tool(
  "revoke_user",
  "Revoke a user's access to PE",
  {
    user_id: z.string().describe("User SID"),
  },
  async ({ user_id }) => call(() => puppet.revokeUser(user_id))
);

server.tool(
  "reinstate_user",
  "Reinstate a previously revoked user",
  {
    user_id: z.string().describe("User SID"),
  },
  async ({ user_id }) => call(() => puppet.reinstateUser(user_id))
);

// ═══════════════════════════════════════════════════════════════════════
// RBAC – Roles, Groups, Permissions, Tokens
// ═══════════════════════════════════════════════════════════════════════

server.tool(
  "list_roles",
  "List all RBAC roles",
  {},
  async () => call(() => puppet.listRoles())
);

server.tool(
  "get_role",
  "Get a specific RBAC role",
  {
    role_id: z.number().describe("Role ID"),
  },
  async ({ role_id }) => call(() => puppet.getRole(role_id))
);

server.tool(
  "create_role",
  "Create a new RBAC role",
  {
    display_name: z.string().describe("Role name"),
    description: z.string().optional().describe("Role description"),
    permissions: z
      .array(
        z.object({
          object_type: z.string(),
          action: z.string(),
          instance: z.string(),
        })
      )
      .optional()
      .describe("Permissions to include"),
    user_ids: z.array(z.string()).optional().describe("User SIDs to assign to this role"),
    group_ids: z.array(z.string()).optional().describe("Group IDs to assign to this role"),
  },
  async (params) => call(() => puppet.createRole(params))
);

server.tool(
  "list_user_groups",
  "List all RBAC user groups",
  {},
  async () => call(() => puppet.listUserGroups())
);

server.tool(
  "list_permissions",
  "List all available RBAC permissions",
  {},
  async () => call(() => puppet.listPermissions())
);

server.tool(
  "generate_token",
  "Generate a PE authentication token",
  {
    login: z.string().describe("Username"),
    password: z.string().describe("Password"),
    lifetime: z.string().optional().describe("Token lifetime, e.g. '1h', '30d'"),
    label: z.string().optional().describe("Token label"),
  },
  async (params) => call(() => puppet.generateToken(params))
);

// ═══════════════════════════════════════════════════════════════════════
// CODE MANAGER
// ═══════════════════════════════════════════════════════════════════════

server.tool(
  "deploy_code",
  "Deploy Puppet code to specified environments via Code Manager",
  {
    environments: z.array(z.string()).describe("Environments to deploy, e.g. [\"production\"]"),
    wait: z.boolean().optional().describe("Wait for deployment to complete"),
    deploy_all: z.boolean().optional().describe("Deploy all environments"),
  },
  async ({ environments, wait, deploy_all }) =>
    call(() =>
      puppet.deployCode({
        environments,
        wait,
        "deploy-all": deploy_all,
      })
    )
);

server.tool(
  "get_deploy_status",
  "Get the status of Code Manager deployments",
  {},
  async () => call(() => puppet.getDeployStatus())
);

// ═══════════════════════════════════════════════════════════════════════
// PUPPETDB
// ═══════════════════════════════════════════════════════════════════════

server.tool(
  "puppetdb_query",
  "Run a PQL (Puppet Query Language) query against PuppetDB",
  {
    query: z.string().describe("PQL query string, e.g. 'nodes { certname ~ \"web\" }'"),
  },
  async ({ query }) => call(() => puppet.pdbQuery({ query }))
);

server.tool(
  "list_nodes",
  "List all nodes known to PuppetDB",
  {
    query: z.string().optional().describe("Optional PQL filter"),
  },
  async (params) => call(() => puppet.listNodes(params))
);

server.tool(
  "get_node",
  "Get PuppetDB details for a specific node",
  {
    certname: z.string().describe("Node certname"),
  },
  async ({ certname }) => call(() => puppet.getNode(certname))
);

server.tool(
  "get_node_facts",
  "Get all facts for a specific node from PuppetDB",
  {
    certname: z.string().describe("Node certname"),
  },
  async ({ certname }) => call(() => puppet.getNodeFacts(certname))
);

server.tool(
  "list_facts",
  "List facts from PuppetDB with optional filter",
  {
    query: z.string().optional().describe("Optional PQL filter"),
  },
  async (params) => call(() => puppet.listFacts(params))
);

server.tool(
  "list_reports",
  "List Puppet reports from PuppetDB",
  {
    query: z.string().optional().describe("Optional PQL filter"),
    limit: z.number().optional().describe("Max reports to return"),
    offset: z.number().optional().describe("Offset for pagination"),
  },
  async (params) => call(() => puppet.listReports(params))
);

server.tool(
  "list_catalogs",
  "List catalogs from PuppetDB",
  {
    query: z.string().optional().describe("Optional PQL filter"),
  },
  async (params) => call(() => puppet.listCatalogs(params))
);

server.tool(
  "get_resources",
  "Query resources from PuppetDB",
  {
    query: z.string().optional().describe("Optional PQL filter, e.g. 'resources { type = \"Package\" }'"),
  },
  async (params) => call(() => puppet.getResources(params))
);

server.tool(
  "list_fact_names",
  "List all known fact names in PuppetDB",
  {},
  async () => call(() => puppet.listFactNames())
);

server.tool(
  "list_pdb_environments",
  "List environments from PuppetDB",
  {},
  async () => call(() => puppet.listEnvironmentsPdb())
);

server.tool(
  "get_inventory",
  "Get inventory data from PuppetDB",
  {
    query: z.string().optional().describe("Optional PQL filter"),
  },
  async (params) => call(() => puppet.getInventory(params))
);

// ═══════════════════════════════════════════════════════════════════════
// STATUS
// ═══════════════════════════════════════════════════════════════════════

server.tool(
  "get_pe_status",
  "Get status of PE console services (RBAC, Classifier, Activity)",
  {},
  async () => call(() => puppet.getPEStatus())
);

server.tool(
  "get_orchestrator_status",
  "Get status of the Orchestrator service",
  {},
  async () => call(() => puppet.getOrchestratorStatus())
);

server.tool(
  "get_puppet_server_status",
  "Get status of the Puppet Server",
  {},
  async () => call(() => puppet.getPuppetServerStatus())
);

server.tool(
  "get_puppetdb_status",
  "Get status of PuppetDB",
  {},
  async () => call(() => puppet.getPuppetDBStatus())
);

// ═══════════════════════════════════════════════════════════════════════
// Start
// ═══════════════════════════════════════════════════════════════════════

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Puppet Enterprise MCP server running on stdio");
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
