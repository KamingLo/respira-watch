import apiClient from "@/lib/api/apiClient";
import type {
  ReportPayload,
  ReportApiResponse,
} from "@/types/report.types";

const isValidObjectId = (value?: string): boolean =>
  typeof value === "string" && /^[a-f\d]{24}$/i.test(value.trim());

export const createReport = async (
  payload: ReportPayload
): Promise<ReportApiResponse> => {
  const sanitizedKelurahanId = isValidObjectId(payload.kelurahanId)
    ? payload.kelurahanId?.trim()
    : undefined;

  const requestBody = {
    kategori: payload.category,
    category: payload.category,
    gejala: payload.symptoms,
    symptoms: payload.symptoms,
    jumlah_sakit: payload.sickCount,
    sickCount: payload.sickCount,
    usia: payload.age,
    age: payload.age,
    ageGroups: payload.ageGroups,
    tingkat_keparahan: payload.severity,
    severity: payload.severity,
    device_hash: payload.deviceHash,
    deviceHash: payload.deviceHash,
    geom: payload.geom,
    reporterName: payload.reporterName ?? "Warga Anonim",
    description: payload.description,
    deskripsi: payload.description,
    ...(payload.address ? { address: payload.address } : {}),
    ...(payload.locationSuggestion
      ? { locationSuggestion: payload.locationSuggestion }
      : {}),
    ...(sanitizedKelurahanId ? { kelurahanId: sanitizedKelurahanId } : {}),
  };

  const response = await apiClient.post<ReportApiResponse>(
    "/api/reports",
    requestBody,
    {
      headers: {
        "x-device-hash": payload.deviceHash,
      },
    }
  );

  return response.data;
};

