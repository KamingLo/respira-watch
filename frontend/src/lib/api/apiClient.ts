import axios from "axios";

export const getConfiguredApiUrl = (): string =>
  process.env.NEXT_PUBLIC_API_URL ||
  process.env.NEXT_PUBLIC_APP_URL ||
  "https://api.respirawatch.web.id";

export const normalizeApiBaseUrl = (rawUrl?: string): string => {
  const trimmed = (rawUrl ?? getConfiguredApiUrl()).trim().replace(/\/+$/, "");
  if (!trimmed) {
    return "https://api.respirawatch.web.id";
  }
  return trimmed.replace(/\/api$/i, "");
};

const apiClient = axios.create({
  baseURL: normalizeApiBaseUrl(),
  headers: {
    "Content-Type": "application/json",
  },
});

apiClient.interceptors.request.use((config) => {
  if (config.url && !/^https?:\/\//i.test(config.url)) {
    const normalizedPath = config.url.startsWith("/")
      ? config.url
      : `/${config.url}`;
    const deduplicatedPath = normalizedPath.replace(/^\/api\/api(\/|$)/i, "/api$1");
    config.url = deduplicatedPath.startsWith("/api/") || deduplicatedPath === "/api"
      ? deduplicatedPath
      : `/api${deduplicatedPath}`;
  }
  return config;
});

export default apiClient;
