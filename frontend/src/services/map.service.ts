import { isAxiosError } from "axios";
import apiClient from "@/lib/api/apiClient";
import type {
  AnalyticsApiResponse,
  RiskScoreMap,
} from "@/types/analytics.types";
import type {
  AqiMapItem,
  AqiMapResponse,
  MapFilterParams,
  PublicMapResponse,
} from "@/types/map.types";

const resolveAqiDisplay = (aqi: number) => {
  if (aqi <= 50) {
    return {
      category: "baik",
      statusLabel: "Baik (Aman)",
      colorHex: "#10B981",
    };
  }
  if (aqi <= 100) {
    return {
      category: "sedang",
      statusLabel: "Sedang (Moderat)",
      colorHex: "#F59E0B",
    };
  }
  if (aqi <= 150) {
    return {
      category: "tidak_sehat_bagi_kelompok_sensitif",
      statusLabel: "Tidak Sehat bagi Kelompok Sensitif",
      colorHex: "#F97316",
    };
  }
  if (aqi <= 200) {
    return {
      category: "tidak_sehat",
      statusLabel: "Tidak Sehat",
      colorHex: "#EF4444",
    };
  }
  if (aqi <= 300) {
    return {
      category: "sangat_tidak_sehat",
      statusLabel: "Sangat Tidak Sehat",
      colorHex: "#8B5CF6",
    };
  }
  return {
    category: "berbahaya",
    statusLabel: "Berbahaya",
    colorHex: "#7F1D1D",
  };
};

export const getPublicMap = async (
  filters?: MapFilterParams
): Promise<PublicMapResponse> => {
  const response = await apiClient.get<PublicMapResponse>("/api/map", {
    params: filters,
  });

  return response.data;
};

export const getAqiMap = async () => {
  try {
    const response = await apiClient.get<AqiMapResponse>("/api/aqi/map");

    if (!response.data.success) {
      throw new Error(response.data.message || "Gagal memuat lapisan AQI.");
    }

    return response.data.data;
  } catch (error: unknown) {
    if (isAxiosError(error) && error.response?.status === 404) {
      const riskResponse = await apiClient.get<
        AnalyticsApiResponse<RiskScoreMap>
      >("/api/analytics/risk-scores");

      if (!riskResponse.data.success) {
        throw new Error(
          riskResponse.data.message || "Gagal memuat lapisan AQI dari analitik."
        );
      }

      const riskData = riskResponse.data.data;
      const items: AqiMapItem[] = (riskData.items ?? []).map((grid) => {
        const aqi = Number(grid.metrics?.aqi ?? 50);
        const display = resolveAqiDisplay(aqi);
        const pm25 = Number((aqi * 0.35).toFixed(1));
        const pm10 = Number((aqi * 0.55).toFixed(1));

        return {
          gridId: grid.gridId,
          cellCode: grid.cellCode,
          geometry: grid.geometry,
          aqi,
          pm25,
          pm10,
          category: display.category,
          statusLabel: display.statusLabel,
          colorHex: display.colorHex,
          recordedAt: grid.calculatedAt ?? riskData.cache.generatedAt,
          source: riskData.cache.source || "analytics_risk_scores",
        };
      });

      return {
        items,
        generatedAt: riskData.cache.generatedAt || new Date().toISOString(),
      };
    }

    const message = isAxiosError(error)
      ? (error.response?.data as { message?: string } | undefined)?.message ||
        error.message
      : error instanceof Error
        ? error.message
        : "Gagal memuat lapisan AQI.";
    throw new Error(message);
  }
};

