import { isAxiosError } from "axios";
import apiClient from "@/lib/api/apiClient";
import { getOfficerToken } from "@/features/auth/authToken";
import type { ClusterApiResponse, ClusterRecord } from "@/types/cluster.types";
import type { PublicMapResponse } from "@/types/map.types";

export interface PublicKelurahan {
  id: string;
  code: string;
  name: string;
  kecamatan: string;
  centroid: {
    type: "Point";
    coordinates: [number, number];
  };
}

interface PublicKelurahanResponse {
  success: boolean;
  message?: string;
  data: PublicKelurahan[];
}

interface AuthenticatedKelurahanRecord {
  _id: string;
  code: string;
  name: string;
  kecamatan: string;
  centroid: {
    type: "Point";
    coordinates: [number, number];
  };
}

const DEFAULT_FALLBACK_KELURAHANS: PublicKelurahan[] = [
  {
    id: "fallback-manggarai",
    code: "31.74.01.1001",
    name: "Manggarai",
    kecamatan: "Tebet",
    centroid: { type: "Point", coordinates: [106.845599, -6.208763] },
  },
  {
    id: "fallback-kelayan-selatan",
    code: "63.71.01.1001",
    name: "Kelayan Selatan",
    kecamatan: "Banjarmasin Selatan",
    centroid: { type: "Point", coordinates: [114.591, -3.344] },
  },
];

const loadKelurahansFallback = async (): Promise<PublicKelurahan[]> => {
  const token = getOfficerToken();
  if (token) {
    try {
      const response = await apiClient.get<{
        success: boolean;
        data?: AuthenticatedKelurahanRecord[];
      }>("/api/kelurahans", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (response.data.success && Array.isArray(response.data.data)) {
        return response.data.data.map((item) => ({
          id: item._id,
          code: item.code,
          name: item.name,
          kecamatan: item.kecamatan,
          centroid: item.centroid,
        }));
      }
    } catch {
      // lanjut ke ekstraksi dari clusters / map
    }
  }

  const byId = new Map<string, PublicKelurahan>();

  try {
    const [clustersRes, mapRes] = await Promise.allSettled([
      apiClient.get<ClusterApiResponse<ClusterRecord[]>>("/api/clusters"),
      apiClient.get<PublicMapResponse>("/api/map"),
    ]);

    if (
      clustersRes.status === "fulfilled" &&
      clustersRes.value.data.success &&
      Array.isArray(clustersRes.value.data.data)
    ) {
      for (const cluster of clustersRes.value.data.data) {
        const kel = cluster.kelurahanId;
        if (kel && typeof kel === "object" && kel._id && kel.name) {
          byId.set(kel._id, {
            id: kel._id,
            code: kel.code ?? kel._id,
            name: kel.name,
            kecamatan: kel.kecamatan ?? "",
            centroid: cluster.center,
          });
        }
      }
    }

    if (
      mapRes.status === "fulfilled" &&
      mapRes.value.data.success &&
      Array.isArray(mapRes.value.data.data?.points)
    ) {
      for (const point of mapRes.value.data.data.points) {
        const kel = point.kelurahan;
        if (kel && kel.id && kel.name && !byId.has(kel.id)) {
          byId.set(kel.id, {
            id: kel.id,
            code: kel.code ?? kel.id,
            name: kel.name,
            kecamatan: kel.kecamatan ?? "",
            centroid: point.geom,
          });
        }
      }
    }
  } catch {
    // gunakan default jika gagal
  }

  if (byId.size > 0) {
    return Array.from(byId.values()).sort((a, b) =>
      a.name.localeCompare(b.name, "id-ID")
    );
  }

  return DEFAULT_FALLBACK_KELURAHANS;
};

export const getPublicKelurahans = async (): Promise<PublicKelurahan[]> => {
  try {
    const response = await apiClient.get<PublicKelurahanResponse>(
      "/api/kelurahans/public"
    );
    if (!response.data.success) {
      throw new Error(
        response.data.message || "Gagal memuat pilihan kelurahan."
      );
    }
    return response.data.data;
  } catch (error: unknown) {
    if (isAxiosError(error) && error.response?.status === 404) {
      return loadKelurahansFallback();
    }
    return loadKelurahansFallback();
  }
};

