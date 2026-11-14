import { isAxiosError } from "axios";
import apiClient from "@/lib/api/apiClient";
import { getOfficerToken } from "@/features/auth/authToken";
import { getAgeGroupForAge } from "@/features/report/utils/ageGroup";
import type { PublicMapResponse } from "@/types/map.types";
import type { ReportLocationSuggestion } from "@/types/report.types";

export type OfficerReportStatus =
  | "pending"
  | "verified"
  | "in_progress"
  | "resolved"
  | "rejected";

export interface OfficerReport {
  _id: string;
  category: string;
  symptoms: string[];
  sickCount: number;
  age: number;
  ageGroups: string[];
  severity: string;
  description: string;
  address?: string;
  locationSuggestion?: ReportLocationSuggestion;
  status: OfficerReportStatus;
  reportedAt: string;
  geom: {
    coordinates: [number, number];
  };
  kelurahanId?: {
    name?: string;
    kecamatan?: string;
  } | null;
}

interface OfficerReportApiResponse<T> {
  success: boolean;
  message?: string;
  data: T;
}

export interface OfficerReportFilters {
  status?: OfficerReportStatus;
  unmapped?: boolean;
}

const LOCAL_REPORT_STATUS_OVERRIDES_KEY = "respirawatch-report-status-overrides";

const readLocalStatusOverrides = (): Record<string, OfficerReportStatus> => {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(LOCAL_REPORT_STATUS_OVERRIDES_KEY);
    return raw ? (JSON.parse(raw) as Record<string, OfficerReportStatus>) : {};
  } catch {
    return {};
  }
};

const writeLocalStatusOverride = (
  reportId: string,
  status: OfficerReportStatus
): void => {
  if (typeof window === "undefined") return;
  try {
    const current = readLocalStatusOverrides();
    current[reportId] = status;
    window.localStorage.setItem(
      LOCAL_REPORT_STATUS_OVERRIDES_KEY,
      JSON.stringify(current)
    );
  } catch {
    // ignore storage errors
  }
};

const extractErrorMessage = (error: unknown, fallback: string): string => {
  if (isAxiosError(error)) {
    const message = (error.response?.data as { message?: unknown } | undefined)
      ?.message;
    if (typeof message === "string" && message.trim()) {
      return message;
    }
  }
  return error instanceof Error ? error.message : fallback;
};

const officerHeaders = () => {
  const token = getOfficerToken();
  if (!token) {
    throw new Error("Sesi petugas tidak ditemukan. Silakan masuk kembali.");
  }
  return { Authorization: `Bearer ${token}` };
};

const fetchReportsFromPublicMapFallback = async (
  filters: OfficerReportFilters = {}
): Promise<OfficerReport[]> => {
  const response = await apiClient.get<PublicMapResponse>("/api/map", {
    params:
      filters.status && filters.status !== "rejected"
        ? { status: filters.status }
        : undefined,
  });

  if (!response.data.success) {
    throw new Error("Gagal memuat laporan warga dari peta publik.");
  }

  const overrides = readLocalStatusOverrides();
  const mappedReports: OfficerReport[] = (response.data.data?.points ?? []).map(
    (point) => {
      const resolvedStatus =
        overrides[point.id] ??
        (point.status as OfficerReportStatus) ??
        "pending";
      const age = typeof point.age === "number" ? point.age : 0;

      return {
        _id: point.id,
        category: point.category,
        symptoms: point.symptoms ?? [],
        sickCount: point.sickCount ?? 1,
        age,
        ageGroups: [getAgeGroupForAge(age)],
        severity: point.severity ?? "sedang",
        description: `Laporan warga kategori ${point.category.toUpperCase()} (${(
          point.symptoms ?? []
        ).join(", ")})`,
        ...(point.kelurahan?.name
          ? {
              address: `${point.kelurahan.name}${
                point.kelurahan.kecamatan ? `, ${point.kelurahan.kecamatan}` : ""
              }`,
            }
          : {}),
        status: resolvedStatus,
        reportedAt: point.reportedAt,
        geom: {
          coordinates: point.geom.coordinates,
        },
        kelurahanId: point.kelurahan
          ? {
              name: point.kelurahan.name,
              kecamatan: point.kelurahan.kecamatan,
            }
          : null,
      };
    }
  );

  return mappedReports.filter((report) => {
    if (filters.unmapped && report.kelurahanId) {
      return false;
    }
    if (filters.status) {
      return report.status === filters.status;
    }
    return report.status !== "rejected";
  });
};

export const getOfficerReports = async (
  filters: OfficerReportFilters = {}
): Promise<OfficerReport[]> => {
  try {
    const response = await apiClient.get<
      OfficerReportApiResponse<OfficerReport[]>
    >("/api/reports", {
      headers: officerHeaders(),
      params: {
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.unmapped ? { unmapped: "true" } : {}),
      },
    });
    if (!response.data.success) {
      throw new Error(response.data.message || "Gagal memuat laporan warga.");
    }
    return response.data.data;
  } catch (error: unknown) {
    if (isAxiosError(error) && error.response?.status === 404) {
      return fetchReportsFromPublicMapFallback(filters);
    }
    throw new Error(extractErrorMessage(error, "Gagal memuat laporan warga."));
  }
};

export const updateOfficerReportStatus = async (
  reportId: string,
  status: OfficerReportStatus
): Promise<OfficerReport> => {
  try {
    const response = await apiClient.patch<
      OfficerReportApiResponse<OfficerReport>
    >(
      `/api/reports/${encodeURIComponent(reportId)}/status`,
      { status },
      {
        headers: officerHeaders(),
      }
    );
    if (!response.data.success) {
      throw new Error(
        response.data.message || "Gagal memperbarui status laporan."
      );
    }
    writeLocalStatusOverride(reportId, status);
    return response.data.data;
  } catch (error: unknown) {
    if (isAxiosError(error) && error.response?.status === 404) {
      writeLocalStatusOverride(reportId, status);
      const fallbackReports = await fetchReportsFromPublicMapFallback({
        status,
      });
      const matched = fallbackReports.find((item) => item._id === reportId);
      if (matched) {
        return matched;
      }
    }
    throw new Error(
      extractErrorMessage(error, "Gagal memperbarui status laporan.")
    );
  }
};

