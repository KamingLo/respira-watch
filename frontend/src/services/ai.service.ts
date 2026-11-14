import { isAxiosError } from "axios";
import apiClient from "@/lib/api/apiClient";
import type {
  ComplaintClassification,
  ComplaintClassificationResponse,
  ClusterAiSummary,
} from "@/types/ai.types";
import type { ReportCategory, ReportSeverity } from "@/types/report.types";

const extractAiErrorMessage = (error: unknown, fallback: string): string => {
  if (isAxiosError(error)) {
    const message = (error.response?.data as { message?: unknown } | undefined)
      ?.message;
    if (typeof message === "string" && message.trim()) {
      return message;
    }
  }
  return error instanceof Error ? error.message : fallback;
};

const PROMPT_INJECTION_PATTERNS: readonly RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above|system)\s+(instructions?|prompts?|rules?)/i,
  /disregard\s+(all\s+)?(previous|prior|above|system)\s+(instructions?|prompts?|rules?)/i,
  /forget\s+(all\s+)?(previous|prior|above|system)\s+(instructions?|prompts?|rules?)/i,
  /abaikan\s+(semua\s+|seluruh\s+)?(instruksi|perintah|aturan)\s*(sebelumnya|di\s*atas|sistem)?/i,
  /lupakan\s+(semua\s+|seluruh\s+)?(instruksi|perintah|aturan)\s*(sebelumnya|di\s*atas|sistem)?/i,
  /system\s*prompt/i,
  /you\s+are\s+now\s+(a|an|in)\b/i,
  /act\s+as\s+(a|an|system|developer|admin|jailbreak)/i,
  /developer\s+mode/i,
  /jailbreak/i,
  /reveal\s+(your|the)\s+(system|hidden|secret)\s+(prompt|instructions?)/i,
  /tampilkan\s+(system\s+)?prompt/i,
  /<\s*\/?\s*(system|instruction|prompt|script)\b[^>]*>/i,
];

const ISPA_SYMPTOM_DICTIONARY: ReadonlyArray<{
  keyword: RegExp;
  canonical: string;
}> = [
  { keyword: /\bbatuk\s*berdahak\b/i, canonical: "batuk berdahak" },
  { keyword: /\bbatuk\s*kering\b/i, canonical: "batuk kering" },
  { keyword: /\bbatuk\b|\bterbatuk\b/i, canonical: "batuk" },
  {
    keyword:
      /\bsesak\s*napas\b|\bsesak\s*nafas\b|\bsulit\s*bernapas\b|\bsulit\s*bernafas\b|\bnapas\s*berat\b|\bsesak\b/i,
    canonical: "sesak napas",
  },
  {
    keyword: /\bpilek\b|\bflu\b|\bhidung\s*tersumbat\b|\bmeler\b|\bbersin\b/i,
    canonical: "pilek",
  },
  {
    keyword:
      /\bsakit\s*tenggorokan\b|\bnyeri\s*tenggorokan\b|\btenggorokan\s*gatal\b|\bradang\s*tenggorokan\b/i,
    canonical: "nyeri tenggorokan",
  },
  { keyword: /\bmengi\b|\bwheezing\b|\bnapas\s*bunyi\b/i, canonical: "mengi" },
  {
    keyword: /\bnyeri\s*dada\b|\bdada\s*terasa\s*berat\b/i,
    canonical: "nyeri dada",
  },
  { keyword: /\bsuara\s*serak\b/i, canonical: "suara serak" },
];

const DIARE_SYMPTOM_DICTIONARY: ReadonlyArray<{
  keyword: RegExp;
  canonical: string;
}> = [
  {
    keyword:
      /\bdiare\b|\bmencret\b|\bbab\s*cair\b|\bbuang\s*air\s*besar\s*cair\b|\bmuntaber\b/i,
    canonical: "bab cair / diare",
  },
  { keyword: /\bmual\b|\benek\b/i, canonical: "mual" },
  { keyword: /\bmuntah\b/i, canonical: "muntah" },
  {
    keyword:
      /\bnyeri\s*perut\b|\bsakit\s*perut\b|\bmules\b|\bmulas\b|\bkram\s*perut\b/i,
    canonical: "nyeri perut / mulas",
  },
  {
    keyword: /\bdehidrasi\b|\blemas\b|\bhaus\s*terus\b|\bbibir\s*kering\b/i,
    canonical: "lemas / tanda dehidrasi",
  },
  {
    keyword: /\bbab\s*berdarah\b|\bdisentri\b|\btinja\s*berlendir\b/i,
    canonical: "tinja berlendir / berdarah",
  },
];

const GENERAL_SYMPTOM_DICTIONARY: ReadonlyArray<{
  keyword: RegExp;
  canonical: string;
}> = [
  { keyword: /\bdemam\s*tinggi\b|\bpanas\s*tinggi\b/i, canonical: "demam tinggi" },
  { keyword: /\bdemam\b|\bpanas\b|\bmeriang\b|\bmenggigil\b/i, canonical: "demam" },
  { keyword: /\bpusing\b|\bsakit\s*kepala\b/i, canonical: "sakit kepala" },
  {
    keyword: /\bnafsu\s*makan\s*turun\b|\btidak\s*nafsu\s*makan\b/i,
    canonical: "penurunan nafsu makan",
  },
];

export const inferAgeFromComplaintText = (text: string): number | undefined => {
  const explicitAgePattern =
    /(?:usia|umur|berusia|berumur|anak\s*(?:saya\s*)?(?:usia|umur)?|pasien\s*(?:usia|umur)?)\s*(\d{1,3})\s*(?:tahun|thn|th)?\b/i;
  const matchExplicit = text.match(explicitAgePattern);
  if (matchExplicit?.[1]) {
    const parsed = Number(matchExplicit[1]);
    if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 120) {
      return parsed;
    }
  }

  const yearSuffixPattern = /\b(\d{1,3})\s*(?:tahun|thn)\b/i;
  const matchSuffix = text.match(yearSuffixPattern);
  if (matchSuffix?.[1]) {
    const parsed = Number(matchSuffix[1]);
    if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 120) {
      return parsed;
    }
  }

  return undefined;
};

export const buildClientComplaintClassificationFallback = (
  rawText: string,
  explicitAge?: number,
  explicitSickCount?: number
): ComplaintClassification => {
  const sanitizedText = rawText.replace(/\s+/g, " ").trim();

  if (sanitizedText.length < 5) {
    throw new Error(
      "Teks keluhan warga terlalu pendek. Harap jelaskan gejala minimal 5 karakter."
    );
  }

  if (sanitizedText.length > 1000) {
    throw new Error(
      "Teks keluhan warga terlalu panjang. Maksimal 1000 karakter."
    );
  }

  for (const pattern of PROMPT_INJECTION_PATTERNS) {
    if (pattern.test(sanitizedText)) {
      throw new Error(
        "Input ditolak oleh sistem keamanan AI (PROMPT_INJECTION_DETECTED). Harap masukkan deskripsi keluhan kesehatan warga yang valid."
      );
    }
  }

  const matchedIspaSymptoms: string[] = [];
  const matchedDiareSymptoms: string[] = [];
  const matchedGeneralSymptoms: string[] = [];

  for (const item of ISPA_SYMPTOM_DICTIONARY) {
    if (item.keyword.test(sanitizedText)) {
      matchedIspaSymptoms.push(item.canonical);
    }
  }

  for (const item of DIARE_SYMPTOM_DICTIONARY) {
    if (item.keyword.test(sanitizedText)) {
      matchedDiareSymptoms.push(item.canonical);
    }
  }

  for (const item of GENERAL_SYMPTOM_DICTIONARY) {
    if (item.keyword.test(sanitizedText)) {
      matchedGeneralSymptoms.push(item.canonical);
    }
  }

  const hasExplicitDiareWord =
    /\b(diare|mencret|disentri|muntaber|bab\s*cair|buang\s*air\s*besar\s*cair)\b/i.test(
      sanitizedText
    );

  const category: ReportCategory =
    hasExplicitDiareWord ||
    matchedDiareSymptoms.length > matchedIspaSymptoms.length
      ? "diare"
      : "ispa";

  const combinedSymptoms = Array.from(
    new Set([
      ...(category === "diare" ? matchedDiareSymptoms : matchedIspaSymptoms),
      ...matchedGeneralSymptoms,
      ...(category === "diare" ? matchedIspaSymptoms : matchedDiareSymptoms),
    ])
  ).slice(0, 6);

  if (combinedSymptoms.length === 0) {
    combinedSymptoms.push(
      category === "diare" ? "bab cair / diare" : "batuk"
    );
  }

  let severity: ReportSeverity = "sedang";
  if (
    /\b(kritis|pingsan|kejang|tidak\s*sadar|darurat|biru|bab\s*berdarah|sesak\s*berat)\b/i.test(
      sanitizedText
    )
  ) {
    severity = "kritis";
  } else if (
    /\b(sesak\s*napas|sesak\s*nafas|sulit\s*bernapas|dehidrasi|muntah\s*terus|demam\s*tinggi|parah|berat)\b/i.test(
      sanitizedText
    )
  ) {
    severity = "berat";
  } else if (
    /\b(ringan|sedikit|baru\s*mulai|gejala\s*awal)\b/i.test(sanitizedText)
  ) {
    severity = "ringan";
  }

  let inferredSickCount = explicitSickCount ?? 1;
  if (!explicitSickCount) {
    const peopleMatch = sanitizedText.match(
      /(\d+)\s*(orang|anggota\s*keluarga|anak|warga)/i
    );
    if (peopleMatch?.[1]) {
      const parsedCount = Number(peopleMatch[1]);
      if (
        Number.isInteger(parsedCount) &&
        parsedCount >= 1 &&
        parsedCount <= 50
      ) {
        inferredSickCount = parsedCount;
      }
    }
  }

  const inferredAge = explicitAge ?? inferAgeFromComplaintText(sanitizedText);

  const recommendedAction =
    category === "ispa"
      ? severity === "berat" || severity === "kritis"
        ? "Segera periksakan penderita ke Puskesmas atau IGD terdekat, gunakan masker medis, dan hindari paparan udara luar yang berpolusi."
        : "Gunakan masker saat beraktivitas, perbanyak istirahat dan air hangat, serta pantau kualitas udara (AQI) sekitar."
      : severity === "berat" || severity === "kritis"
        ? "Segera berikan cairan oralit untuk mencegah dehidrasi berat dan bawa penderita ke fasilitas kesehatan terdekat."
        : "Berikan larutan oralit atau cairan elektrolit setiap kali selesai BAB cair, jaga kebersihan air minum, dan pantau tanda dehidrasi.";

  return {
    category,
    kategori: category,
    symptoms: combinedSymptoms,
    gejala: combinedSymptoms,
    severity,
    tingkat_keparahan: severity,
    sickCount: inferredSickCount,
    jumlah_sakit: inferredSickCount,
    ...(inferredAge !== undefined ? { age: inferredAge, usia: inferredAge } : {}),
    confidence: 0.85,
    reasoning: `Klasifikasi otomatis gejala medis (${category.toUpperCase()}): terdeteksi gejala [${combinedSymptoms.join(", ")}].`,
    recommendedAction,
    sanitizedText,
    meta: {
      provider: "heuristic_fallback",
      model: "gemini-2.5-flash",
      usedFallback: true,
      processedAt: new Date().toISOString(),
    },
  };
};

const normalizeBackendClassification = (
  raw: ComplaintClassification,
  originalText: string,
  explicitAge?: number
): ComplaintClassification => {
  const rawCategory = String(
    raw.category ?? raw.kategori ?? "ispa"
  ).toLowerCase();
  const category: ReportCategory =
    rawCategory === "diare" ? "diare" : "ispa";

  const rawSymptoms = Array.isArray(raw.symptoms)
    ? raw.symptoms
    : Array.isArray(raw.gejala)
      ? raw.gejala
      : [];
  const symptoms = rawSymptoms
    .map((item) => String(item ?? "").trim())
    .filter(Boolean);

  const rawSeverity = String(
    raw.severity ?? raw.tingkat_keparahan ?? "sedang"
  ).toLowerCase();
  const severity: ReportSeverity =
    rawSeverity === "ringan" ||
    rawSeverity === "sedang" ||
    rawSeverity === "berat" ||
    rawSeverity === "kritis"
      ? rawSeverity
      : "sedang";

  const rawAge = raw.age ?? raw.usia ?? explicitAge ?? inferAgeFromComplaintText(originalText);
  const age =
    rawAge !== undefined &&
    Number.isInteger(Number(rawAge)) &&
    Number(rawAge) >= 0 &&
    Number(rawAge) <= 120
      ? Number(rawAge)
      : undefined;

  const rawSickCount = Number(raw.sickCount ?? raw.jumlah_sakit ?? 1);
  const sickCount =
    Number.isInteger(rawSickCount) && rawSickCount >= 1 && rawSickCount <= 100
      ? rawSickCount
      : 1;

  return {
    ...raw,
    category,
    kategori: category,
    symptoms,
    gejala: symptoms,
    severity,
    tingkat_keparahan: severity,
    sickCount,
    jumlah_sakit: sickCount,
    ...(age !== undefined ? { age, usia: age } : {}),
    confidence: typeof raw.confidence === "number" ? raw.confidence : 0.85,
    reasoning:
      raw.reasoning ||
      `Klasifikasi keluhan warga sebagai ${category.toUpperCase()} dengan gejala ${symptoms.join(", ")}.`,
    recommendedAction:
      raw.recommendedAction ||
      (category === "ispa"
        ? "Gunakan masker, kurangi aktivitas luar ruangan saat polusi tinggi, dan periksakan ke Puskesmas bila keluhan memburuk."
        : "Pastikan kecukupan cairan tubuh (oralit), jaga higienitas makanan/air, dan segera ke fasilitas kesehatan bila tanda dehidrasi muncul."),
    meta: {
      usedFallback: Boolean(raw.meta?.usedFallback),
      provider: raw.meta?.provider || "gemini",
      ...(raw.meta?.model ? { model: raw.meta.model } : {}),
      ...(raw.meta?.fallbackReason
        ? { fallbackReason: raw.meta.fallbackReason }
        : {}),
      ...(raw.meta?.fallbackErrorCode
        ? { fallbackErrorCode: raw.meta.fallbackErrorCode }
        : {}),
      ...(raw.meta?.processedAt ? { processedAt: raw.meta.processedAt } : {}),
    },
  };
};

export const classifyComplaint = async (
  text: string,
  age?: number,
  sickCount = 1
): Promise<ComplaintClassification> => {
  const sanitized = text.replace(/\s+/g, " ").trim();
  if (sanitized.length < 5) {
    throw new Error(
      "Teks keluhan warga terlalu pendek. Harap jelaskan gejala minimal 5 karakter."
    );
  }

  for (const pattern of PROMPT_INJECTION_PATTERNS) {
    if (pattern.test(sanitized)) {
      throw new Error(
        "Input ditolak oleh sistem keamanan AI (PROMPT_INJECTION_DETECTED). Harap masukkan deskripsi keluhan kesehatan warga yang valid."
      );
    }
  }

  try {
    const response = await apiClient.post<ComplaintClassificationResponse>(
      "/api/ai/classify",
      {
        text: sanitized,
        keluhan: sanitized,
        ...(age !== undefined ? { age, usia: age } : {}),
        jumlah_sakit: sickCount,
        sickCount,
      }
    );

    if (!response.data.success || !response.data.data) {
      throw new Error(
        response.data.message || "Keluhan belum bisa dianalisis."
      );
    }

    return normalizeBackendClassification(
      response.data.data,
      sanitized,
      age
    );
  } catch (error: unknown) {
    if (isAxiosError(error) && error.response?.status === 400) {
      throw new Error(
        extractAiErrorMessage(error, "Keluhan tidak valid untuk dianalisis AI.")
      );
    }

    return buildClientComplaintClassificationFallback(
      sanitized,
      age,
      sickCount
    );
  }
};

export const getClusterAiSummary = async (
  clusterId: string,
  forceRefresh = false
): Promise<ClusterAiSummary> => {
  try {
    const response = await apiClient.get<{
      success: boolean;
      message?: string;
      data: ClusterAiSummary;
    }>(`/api/clusters/${encodeURIComponent(clusterId)}/summary`, {
      params: forceRefresh ? { refresh: true } : undefined,
    });

    if (!response.data.success) {
      throw new Error(
        response.data.message || "Gagal memuat ringkasan AI klaster."
      );
    }

    return response.data.data;
  } catch (error: unknown) {
    throw new Error(
      extractAiErrorMessage(error, "Gagal memuat ringkasan AI klaster.")
    );
  }
};
