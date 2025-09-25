import {
  AuthResponse,
  CreateJobRequest,
  CreateMemberRequest,
  InboxResponse,
  JobResponse,
  JobsListResponse,
  PublicUser,
  TeamListResponse,
  JobQueueHistoryResponse,
} from "@shared/api";
// Additional imports used for Chat API typings
import type {
  ConversationsListResponse,
  Conversation,
  ConversationResponse,
  Message,
} from "@shared/api";

const tokenKey = "auth_token";

export function getToken() {
  // Token is stored in HttpOnly cookie; localStorage not used in production
  return "";
}

export function setToken(t: string) {
  // No-op: token will be set via HttpOnly cookie by server
}

export function clearToken() {
  // No-op: to logout, client should call a server endpoint or clear cookie via server
}

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(init.headers as any),
  };
  const token = getToken();
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const url = path.startsWith("http")
    ? path
    : new URL(path, window.location.origin).toString();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers, signal: controller.signal, credentials: 'include' });
  } catch (e: any) {
    clearTimeout(timeout);
    throw new Error(
      "Network error. Please check your connection and try again.",
    );
  }
  clearTimeout(timeout);
  if (!res.ok) {
    let message = `${res.status}`;
    try {
      const data = await res.json();
      message = data.error || message;
    } catch {}
    throw new Error(message);
  }
  return res.json();
}

export const AuthApi = {
  async adminSetup(name: string, email: string, password: string) {
    return api<AuthResponse>("/api/auth/admin-setup", {
      method: "POST",
      body: JSON.stringify({ name, email, password }),
    });
  },
  async login(email: string, password: string) {
    return api<AuthResponse>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
  },
  async me() {
    const res = await api<{ user: PublicUser }>("/api/auth/me");
    return res.user;
  },
  async updateProfile(input: {
    name?: string;
    password?: string;
    avatarBase64?: string;
  }) {
    return api<{ user: PublicUser }>("/api/auth/update", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },
};

export const TeamApi = {
  async list() {
    return api<TeamListResponse>("/api/team");
  },
  async create(input: CreateMemberRequest) {
    return api<{ member: PublicUser }>("/api/team", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },
  async remove(id: string) {
    return api<{ ok: true }>(`/api/team/${id}`, { method: "DELETE" });
  },
};

export const DistributorApi = {
  async createJob(input: CreateJobRequest) {
    return api<JobResponse>("/api/distribute", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },
  async listJobs() {
    return api<JobsListResponse>("/api/jobs");
  },
  async getJob(id: string) {
    return api<JobResponse>(`/api/jobs/${id}`);
  },
  async cancelJob(id: string) {
    return api<JobResponse>(`/api/jobs/${id}/cancel`, { method: "POST" });
  },
  async listQueues() {
    try {
      return await api<JobQueueHistoryResponse>("/api/jobs/history");
    } catch {
      return { jobs: [] };
    }
  },
};

export const InboxApi = {
  async get() {
    try {
      return await api<InboxResponse>("/api/inbox");
    } catch {
      return { inbox: [] } as any;
    }
  },
  async clear() {
    return api<{ ok: true }>("/api/inbox/clear", { method: "POST" });
  },
  async markRead(messageIds?: string[]) {
    return api<{ ok: true }>("/api/inbox/mark-read", {
      method: "POST",
      body: JSON.stringify({ messageIds }),
    });
  },
  async getMeta() {
    return api<{ meta: Record<string, any> }>("/api/inbox/meta");
  },
  async updateMeta(meta: Record<string, any>) {
    return api<{ ok: true }>("/api/inbox/meta", {
      method: "POST",
      body: JSON.stringify({ meta }),
    });
  },
};

export const ChatApi = {
  async listConversations() {
    return api<ConversationsListResponse>("/api/chat");
  },
  async createConversation(
    participantIds: string[],
    isGroup = false,
    name?: string,
  ) {
    return api<{ conversation: Conversation }>("/api/chat", {
      method: "POST",
      body: JSON.stringify({ participantIds, isGroup, name }),
    });
  },
  async getConversation(id: string) {
    return api<ConversationResponse>(`/api/chat/${id}`);
  },
  async sendMessage(conversationId: string, text: string) {
    return api<{ message: Message }>("/api/chat/send", {
      method: "POST",
      body: JSON.stringify({ conversationId, text }),
    });
  },
  async markRead(conversationId: string) {
    return api<{ ok: true }>("/api/chat/mark-read", {
      method: "POST",
      body: JSON.stringify({ conversationId }),
    });
  },
};

export const SalesApi = {
  async list() {
    try {
      return await api<import("@shared/api").SalesListResponse>("/api/sales");
    } catch {
      return { sales: [] } as any;
    }
  },
  async update(input: import("@shared/api").UpdateSalesRequest) {
    return api<{ ok: true }>("/api/sales/update", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },
};
