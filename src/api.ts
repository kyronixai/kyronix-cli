export interface BuiltinToolCatalogItem {
  name: string;
  displayName?: string;
  description: string;
  category?: string;
  agentSlug: string;
  agentName?: string;
  params: string[];
}

export interface BuiltinAgentGroup {
  agentSlug: string;
  agentName: string;
  description?: string;
  tools: BuiltinToolCatalogItem[];
}

export interface CreateToolInput {
  name: string;
  description?: string;
  params: string[];
  disabled: boolean;
  isBuiltin: boolean;
  sourceAgent?: string;
}

export interface CreateCustomAgentRequest {
  projectId?: string;
  organizationId?: string;
  name: string;
  description?: string;
  tools: CreateToolInput[];
}

export interface UpdateCustomAgentRequest {
  name?: string;
  description?: string;
  tools?: CreateToolInput[];
}

export interface CustomAgent {
  id: string;
  agentId: string;
  projectId?: string;
  organizationId?: string;
  name: string;
  description?: string;
  tools?: CreateToolInput[];
}

export interface Project {
  id: string;
  organizationId: string;
  name: string;
  description?: string;
}

export interface Organization {
  id: string;
  name: string;
}

export interface AuthUser {
  id?: string;
  email?: string;
  name?: string;
  username?: string;
}

export interface ToolLog {
  name: string;
  args?: Record<string, unknown>;
  status: string;
  durationMs: number;
  output?: string;
  error?: string;
}

export interface TurnLog {
  turnIndex: number;
  timestamp: string;
  prompt: string;
  modelKml: string;
  tokens: number;
  credits: number;
  tools?: ToolLog[];
}

export interface SessionSummary {
  totalTurns: number;
  totalTokens: number;
  creditsUsed: number;
  toolsRun: number;
  failedToolsCount: number;
}

export interface SessionTrace {
  id: string;
  sessionId: string;
  projectId: string;
  userId: string;
  agentType: string;
  status: string;
  startedAt: string;
  closedAt: string;
  durationMs: number;
  summary: SessionSummary;
  turns?: TurnLog[];
}

export interface ListTracesResponse {
  traces: SessionTrace[];
  total: number;
}

export class KyronixApiError extends Error {
  readonly status: number;
  readonly body: unknown;

  constructor(status: number, message: string, body?: unknown) {
    super(message);
    this.name = "KyronixApiError";
    this.status = status;
    this.body = body;
  }
}

export class KyronixClient {
  readonly baseUrl: string;
  readonly token?: string;

  constructor(baseUrl: string, token?: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.token = token;
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = {
      Accept: "application/json",
    };
    if (this.token) {
      headers.Authorization = `Bearer ${this.token}`;
    }
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    const text = await res.text();
    let parsed: unknown = undefined;
    if (text.length > 0) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }

    if (!res.ok) {
      const msg =
        typeof parsed === "object" && parsed !== null && "error" in parsed
          ? String((parsed as { error: unknown }).error)
          : typeof parsed === "object" && parsed !== null && "message" in parsed
            ? String((parsed as { message: unknown }).message)
            : typeof parsed === "string" && parsed.trim().length > 0
              ? parsed.trim()
              : `HTTP ${res.status} ${res.statusText}`;
      throw new KyronixApiError(res.status, msg, parsed);
    }

    return parsed as T;
  }

  async getMe(): Promise<AuthUser> {
    const res = await this.request<AuthUser | { user?: AuthUser }>("GET", "/auth/me");
    if (res && typeof res === "object" && "user" in res && res.user) {
      return res.user;
    }
    return res as AuthUser;
  }

  async listOrganizations(): Promise<Organization[]> {
    return this.request<Organization[]>("GET", "/api/organizations");
  }

  async listProjects(): Promise<Project[]> {
    return this.request<Project[]>("GET", "/api/projects");
  }

  async listProjectsByOrganization(organizationId: string): Promise<Project[]> {
    return this.request<Project[]>(
      "GET",
      `/api/organizations/${encodeURIComponent(organizationId)}/projects`,
    );
  }

  async createProject(input: {
    organizationId: string;
    name: string;
    description?: string;
  }): Promise<Project> {
    return this.request<Project>("POST", "/api/projects", input);
  }

  async getBuiltinToolCatalog(): Promise<BuiltinAgentGroup[]> {
    return this.request<BuiltinAgentGroup[]>("GET", "/api/customagents/tools/catalog");
  }

  async listCustomAgents(): Promise<CustomAgent[]> {
    return this.request<CustomAgent[]>("GET", "/api/customagents");
  }

  async createCustomAgent(input: CreateCustomAgentRequest): Promise<CustomAgent> {
    return this.request<CustomAgent>("POST", "/api/customagents", input);
  }

  async updateCustomAgent(id: string, input: UpdateCustomAgentRequest): Promise<CustomAgent> {
    return this.request<CustomAgent>("PUT", `/api/customagents/${encodeURIComponent(id)}`, input);
  }

  async listProjectLogs(
    projectId: string,
    opts?: { status?: string; page?: number; limit?: number },
  ): Promise<ListTracesResponse> {
    const params = new URLSearchParams();
    if (opts?.status) params.set("status", opts.status);
    if (opts?.page !== undefined) params.set("page", String(opts.page));
    if (opts?.limit !== undefined) params.set("limit", String(opts.limit));
    const qs = params.toString();
    const suffix = qs ? `?${qs}` : "";
    return this.request<ListTracesResponse>(
      "GET",
      `/api/projects/${encodeURIComponent(projectId)}/logs${suffix}`,
    );
  }

  async getProjectSessionLog(projectId: string, sessionId: string): Promise<SessionTrace> {
    return this.request<SessionTrace>(
      "GET",
      `/api/projects/${encodeURIComponent(projectId)}/logs/${encodeURIComponent(sessionId)}`,
    );
  }
}
