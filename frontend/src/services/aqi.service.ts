import { isAxiosError } from "axios";
import apiClient from "@/lib/api/apiClient";
import type {
  AnalyticsApiResponse,
  RiskScoreMap,
} from "@/types/analytics.types";
import type {
  AqiApiResponse,
  AqiResult,
  AqiTrend,
  AqiTrendApiResponse,
  AqiTrendDay,
} from "@/types/aqi.types";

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

const buildAqiTrendFallbackFromAnalytics = async (
  days: number
): Promise<AqiTrend> => {
  let averageAqi: number | null = null;
  let averagePm25: number | null = null;
  let averagePm10: number | null = null;
  let readingCount = 0;

  try {
    const riskResponse = await apiClient.get<
      AnalyticsApiResponse<RiskScoreMap>
    >("/api/analytics/risk-scores");

    if (riskResponse.data.success && riskResponse.data.data?.items?.length > 0) {
      const gridItems = riskResponse.data.data.items;
      readingCount = gridItems.length;
      const totalAqi = gridItems.reduce(
        (sum, item) => sum + Number(item.metrics?.aqi ?? 0),
        0
      );
      averageAqi = Number((totalAqi / readingCount).toFixed(1));
    }
  } catch {
    // lanjut ke fallback koordinat
  }

  try {
    const aqiCoordResponse = await apiClient.get<AqiApiResponse>("/api/aqi", {
      params: { lat: -6.2088, lng: 106.8456 },
    });
    if (aqiCoordResponse.data.success && aqiCoordResponse.data.data) {
      const weatherAqi = aqiCoordResponse.data.data.weatherAqi;
      if (averageAqi === null) {
        averageAqi = Number(weatherAqi.aqi.toFixed(1));
      }
      averagePm25 = Number(weatherAqi.pm25.toFixed(1));
      averagePm10 = Number(weatherAqi.pm10.toFixed(1));
      if (readingCount === 0) {
        readingCount = 1;
      }
    }
  } catch {
    if (averageAqi !== null) {
      averagePm25 = Number((averageAqi * 0.35).toFixed(1));
      averagePm10 = Number((averageAqi * 0.55).toFixed(1));
    }
  }

  const todayKey = getJakartaDateKey(new Date());
  const todayMidnight = new Date(`${todayKey}T00:00:00+07:00`);
  const startDate = new Date(
    todayMidnight.getTime() - (days - 1) * 24 * 60 * 60 * 1000
  );

  const items: AqiTrendDay[] = Array.from({ length: days }, (_, index) => {
    const date = new Date(startDate.getTime() + index * 24 * 60 * 60 * 1000);
    const dateKey = getJakartaDateKey(date);
    const isToday = dateKey === todayKey;

    return {
      date: dateKey,
      averageAqi: isToday ? averageAqi : null,
      averagePm25: isToday ? averagePm25 : null,
      averagePm10: isToday ? averagePm10 : null,
      readingCount: isToday ? readingCount : 0,
    };
  });

  return {
    days,
    items,
    generatedAt: new Date().toISOString(),
  };
};

export const getAqiByCoordinates = async (
  lat: number,
  lng: number
): Promise<AqiResult> => {
  const response = await apiClient.get<AqiApiResponse>("/api/aqi", {
    params: { lat, lng },
  });

  if (!response.data.success) {
    throw new Error(
      response.data.message || "Gagal memuat data kualitas udara."
    );
  }

  return response.data.data;
};

export const getAqiTrend = async (days = 7): Promise<AqiTrend> => {
  try {
    const response = await apiClient.get<AqiTrendApiResponse>(
      "/api/aqi/trend",
      { params: { days } }
    );

    if (!response.data.success) {
      throw new Error(
        response.data.message || "Gagal memuat tren kualitas udara."
      );
    }

    const data = response.data.data;
    const hasAnyReading = data.items.some((item) => item.averageAqi !== null);
    if (!hasAnyReading) {
      return buildAqiTrendFallbackFromAnalytics(days);
    }

    return data;
  } catch (error: unknown) {
    if (isAxiosError(error) && error.response?.status === 404) {
      return buildAqiTrendFallbackFromAnalytics(days);
    }
    const message = isAxiosError(error)
      ? (error.response?.data as { message?: string } | undefined)?.message ||
        error.message
      : error instanceof Error
        ? error.message
        : "Gagal memuat tren kualitas udara.";
    throw new Error(message);
  }
};
