import { isAxiosError } from "axios";
import apiClient from "@/lib/api/apiClient";
import type {
  ClusterApiResponse,
  ClusterRecord,
  ClusterStatus,
} from "@/types/cluster.types";
import type { ClusterReportTrend } from "@/types/analytics.types";
import type { PublicMapResponse } from "@/types/map.types";
import { getOfficerToken } from "@/features/auth/authToken";

export interface ClusterListFilters {
  category?: string;
  status?: string;
  kelurahanId?: string;
  startDate?: string;
  endDate?: string;
}

const getJakartaDateKey = (date: Date): string => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: "year" | "month" | "day") =>
    parts.find((item) => item.type === type)?.value ?? "";

  return `${part("year")}-${part("month")}-${part("day")}`;
};

export const getClusters = async (
  filters: ClusterListFilters = {}
): Promise<ClusterRecord[]> => {
  const response = await apiClient.get<ClusterApiResponse<ClusterRecord[]>>(
    "/api/clusters",
    { params: filters }
  );

  if (!response.data.success) {
    throw new Error(response.data.message || "Gagal memuat daftar klaster.");
  }

  return response.data.data;
};

export const getClusterByIdOrCode = async (
  idOrCode: string
): Promise<ClusterRecord> => {
  const response = await apiClient.get<ClusterApiResponse<ClusterRecord>>(
    `/api/clusters/${encodeURIComponent(idOrCode)}`
  );

  if (!response.data.success) {
    throw new Error(response.data.message || "Gagal memuat detail klaster.");
  }

  return response.data.data;
};

export const getClusterTrend = async (
  idOrCode: string
): Promise<ClusterReportTrend> => {
  const token = getOfficerToken();
  if (!token) {
    throw new Error("Sesi petugas tidak ditemukan. Silakan masuk kembali.");
  }

  try {
    const response = await apiClient.get<
      ClusterApiResponse<ClusterReportTrend>
    >(`/api/clusters/${encodeURIComponent(idOrCode)}/trend`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    if (!response.data.success) {
      throw new Error(response.data.message || "Gagal memuat tren klaster.");
    }

    return response.data.data;
  } catch (error: unknown) {
    if (isAxiosError(error) && error.response?.status === 404) {
      const [cluster, mapRes] = await Promise.all([
        getClusterByIdOrCode(idOrCode),
        apiClient.get<PublicMapResponse>("/api/map"),
      ]);

      const todayKey = getJakartaDateKey(new Date());
      const todayMidnight = new Date(`${todayKey}T00:00:00+07:00`);
      const startDate = new Date(
        todayMidnight.getTime() - 6 * 24 * 60 * 60 * 1000
      );

      const countsByDate = new Map<string, number>();
      const points = mapRes.data.data?.points ?? [];
      for (const point of points) {
        if (
          point.category.trim().toLowerCase() !==
          cluster.category.trim().toLowerCase()
        ) {
          continue;
        }
        const date = new Date(point.reportedAt);
        if (!Number.isFinite(date.getTime()) || date < startDate) continue;
        const key = getJakartaDateKey(date);
        countsByDate.set(key, (countsByDate.get(key) ?? 0) + 1);
      }

      const days = Array.from({ length: 7 }, (_, index) => {
        const date = new Date(
          startDate.getTime() + index * 24 * 60 * 60 * 1000
        );
        const dateKey = getJakartaDateKey(date);
        return {
          date: dateKey,
          count: countsByDate.get(dateKey) ?? 0,
        };
      });

      return {
        days,
        generatedAt: new Date().toISOString(),
      };
    }

    throw error;
  }
};

export const updateClusterStatus = async (
  idOrCode: string,
  status: ClusterStatus
): Promise<ClusterRecord> => {
  const token = getOfficerToken();
  if (!token) {
    throw new Error("Sesi petugas tidak ditemukan. Silakan masuk kembali.");
  }

  const response = await apiClient.patch<
    ClusterApiResponse<ClusterRecord>
  >(
    `/api/clusters/${encodeURIComponent(idOrCode)}`,
    { status },
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    }
  );

  if (!response.data.success) {
    throw new Error(
      response.data.message || "Gagal memperbarui status klaster."
    );
  }

  return response.data.data;
};
