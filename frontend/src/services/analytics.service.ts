import { isAxiosError } from "axios";
import apiClient from "@/lib/api/apiClient";
import type {
  AnalyticsApiResponse,
  CurrentWeather,
  NasaFirmsHotspots,
  RiskScoreMap,
} from "@/types/analytics.types";

export const getRiskScoreMap = async (
  forceRefresh = false
): Promise<RiskScoreMap> => {
  const response = await apiClient.get<AnalyticsApiResponse<RiskScoreMap>>(
    "/api/analytics/risk-scores",
    {
      params: forceRefresh ? { refresh: true } : undefined,
    }
  );

  if (!response.data.success) {
    throw new Error(response.data.message || "Gagal memuat skor risiko area.");
  }

  return response.data.data;
};

export const getNasaFirmsHotspots = async (): Promise<NasaFirmsHotspots> => {
  const response = await apiClient.get<
    AnalyticsApiResponse<NasaFirmsHotspots>
  >("/api/analytics/hotspots");

  if (!response.data.success) {
    throw new Error(response.data.message || "Gagal memuat titik api.");
  }

  return response.data.data;
};

export const getCurrentWeather = async (
  lat: number,
  lng: number
): Promise<CurrentWeather> => {
  try {
    const response = await apiClient.get<AnalyticsApiResponse<CurrentWeather>>(
      "/api/analytics/weather",
      { params: { lat, lng } }
    );

    if (!response.data.success) {
      throw new Error(response.data.message || "Gagal memuat data cuaca.");
    }

    return response.data.data;
  } catch (error: unknown) {
    if (isAxiosError(error) && error.response?.status === 404) {
      const riskMap = await getRiskScoreMap();
      const nearest = [...(riskMap.items ?? [])].sort((a, b) => {
        const distA =
          Math.hypot(
            (a.centroid?.coordinates?.[1] ?? 0) - lat,
            (a.centroid?.coordinates?.[0] ?? 0) - lng
          );
        const distB =
          Math.hypot(
            (b.centroid?.coordinates?.[1] ?? 0) - lat,
            (b.centroid?.coordinates?.[0] ?? 0) - lng
          );
        return distA - distB;
      })[0];

      if (nearest?.metrics?.weather) {
        return {
          temperatureC: nearest.metrics.weather.temperatureC,
          humidityPct: nearest.metrics.weather.humidityPct,
          windSpeedKmh: nearest.metrics.weather.windSpeedKmh,
          windDirectionDeg: nearest.metrics.weather.windDirectionDeg,
          source:
            (nearest.metrics.weather.source as CurrentWeather["source"]) ||
            "default_baseline",
        };
      }
    }
    throw error;
  }
};

