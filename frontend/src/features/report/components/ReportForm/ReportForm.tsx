"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import {
  ArrowLeft,
  Mic,
  MicOff,
  Activity,
  MapPin,
  Users,
  Check,
  ChevronDown,
  RefreshCw,
  Sparkles,
} from "lucide-react";

import Card from "@/components/ui/Card/Card";
import ReportLocationPicker from "@/features/report/components/ReportLocationPicker/ReportLocationPicker";
import {
  symptoms,
  symptomCategoryIcons,
  type SymptomCategory,
} from "@/features/report/symptoms";
import { getAgeGroupForAge } from "@/features/report/utils/ageGroup";
import { classifyComplaint } from "@/services/ai.service";
import {
  getPublicKelurahans,
  type PublicKelurahan,
} from "@/services/kelurahan.service";

import type { ReportSeverity, ReportLocation } from "@/types/report.types";
import type { ComplaintClassification } from "@/types/ai.types";

interface SpeechRecognitionResultEvent extends Event {
  resultIndex: number;
  results: SpeechRecognitionResultList;
}

interface SpeechRecognitionErrorEvent extends Event {
  error?: string;
  message?: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionResultEvent) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

interface AiSuggestion {
  result: ComplaintClassification;
  category: SymptomCategory;
  matchedSymptoms: string[];
  applied: boolean;
}

const symptomAliases: Record<string, string[]> = {
  batuk: [
    "batuk",
    "batuk berdahak",
    "batuk kering",
    "terbatuk",
    "keluhan saluran pernapasan",
  ],
  demam: [
    "demam",
    "demam tinggi",
    "panas",
    "meriang",
    "menggigil",
    "suhu badan naik",
  ],
  sesak: [
    "sesak",
    "sesak napas",
    "sesak nafas",
    "sulit bernapas",
    "sulit bernafas",
    "napas berat",
    "napas pendek",
    "mengi",
    "wheezing",
    "nyeri dada",
    "dada terasa berat",
  ],
  pilek: [
    "pilek",
    "flu",
    "hidung tersumbat",
    "meler",
    "bersin",
    "ingus",
    "sakit tenggorokan",
    "nyeri tenggorokan",
    "tenggorokan gatal",
    "radang tenggorokan",
    "suara serak",
  ],
  "bab cair": [
    "bab cair",
    "bab cair / diare",
    "diare",
    "mencret",
    "buang air besar cair",
    "disentri",
    "muntaber",
    "bab berdarah",
    "tinja berlendir",
    "nyeri perut",
    "sakit perut",
    "mules",
    "mulas",
    "kram perut",
    "gangguan pencernaan",
  ],
  muntah: ["muntah", "mual", "enek", "muntaber"],
};

export const matchSuggestedSymptoms = (
  category: SymptomCategory,
  suggestedSymptoms: string[],
  rawComplaintText = ""
): string[] => {
  const normalizedSuggestions = suggestedSymptoms
    .map((symptom) => symptom.trim().toLocaleLowerCase("id-ID"))
    .filter(Boolean);
  const normalizedComplaint = rawComplaintText.trim().toLocaleLowerCase("id-ID");

  const matched = symptoms[category]
    .filter((symptom) => {
      const labelLower = symptom.label.toLocaleLowerCase("id-ID");
      const aliases = symptomAliases[labelLower] ?? [labelLower];

      return aliases.some(
        (alias) =>
          normalizedSuggestions.some(
            (suggestion) =>
              suggestion === alias ||
              suggestion.includes(alias) ||
              alias.includes(suggestion)
          ) ||
          (normalizedComplaint.length > 0 && normalizedComplaint.includes(alias))
      );
    })
    .map((symptom) => symptom.label);

  if (matched.length > 0) {
    return matched;
  }

  return category === "ISPA" ? ["Batuk"] : ["BAB Cair"];
};

export default function ReportForm() {
  const router = useRouter();

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const baseDescriptionRef = useRef<string>("");

  const [category, setCategory] = useState<SymptomCategory>("ISPA");
  const [selectedSymptoms, setSelectedSymptoms] = useState<string[]>([
    "Batuk",
    "Demam",
    "Sesak",
  ]);

  const [age, setAge] = useState("");
  const [severity, setSeverity] = useState<ReportSeverity>("ringan");
  const [sickCount, setSickCount] = useState(1);

  const [location, setLocation] = useState<ReportLocation | null>(null);
  const [kelurahans, setKelurahans] = useState<PublicKelurahan[]>([]);
  const [kelurahanError, setKelurahanError] = useState("");
  const [showLocationPicker, setShowLocationPicker] = useState(false);

  const [description, setDescription] = useState("");
  const [isRecording, setIsRecording] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  const [formError, setFormError] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState("");
  const [aiSuggestion, setAiSuggestion] = useState<AiSuggestion | null>(null);

  useEffect(() => {
    let active = true;
    getPublicKelurahans()
      .then((data) => {
        if (active) setKelurahans(data);
      })
      .catch((error: unknown) => {
        if (active) {
          setKelurahanError(
            error instanceof Error
              ? error.message
              : "Pilihan kelurahan belum dapat dimuat."
          );
        }
      });

    return () => {
      active = false;
      recognitionRef.current?.stop();
    };
  }, []);

  const toggleSymptom = (symptom: string) => {
    setAiSuggestion((prev) => (prev ? { ...prev, applied: false } : null));
    setSelectedSymptoms((previous) =>
      previous.includes(symptom)
        ? previous.filter((item) => item !== symptom)
        : [...previous, symptom]
    );
  };

  const handleCategoryChange = (value: SymptomCategory) => {
    setAiSuggestion((prev) => (prev ? { ...prev, applied: false } : null));
    setCategory(value);
    setSelectedSymptoms(value === "ISPA" ? ["Batuk"] : ["BAB Cair"]);
  };

  const applyClassificationToForm = (
    result: ComplaintClassification,
    suggestedCategory: SymptomCategory,
    matchedSymptoms: string[]
  ) => {
    setCategory(suggestedCategory);
    setSelectedSymptoms(matchedSymptoms);
    setSeverity(result.severity);
    if (result.sickCount >= 1) {
      setSickCount(result.sickCount);
    }
    if (!age.trim() && result.age !== undefined) {
      setAge(String(result.age));
    }
    setFormError("");
  };

  const handleAiAssist = async () => {
    if (isRecording) {
      recognitionRef.current?.stop();
      setIsRecording(false);
    }

    const complaint = description.trim();
    if (!complaint) {
      setAiError("Tuliskan atau rekam keluhan terlebih dahulu.");
      return;
    }

    if (complaint.length < 5) {
      setAiError("Tuliskan keluhan minimal 5 karakter untuk dianalisis AI.");
      return;
    }

    const parsedAge = Number(age);
    const validAge =
      age.trim() !== "" &&
      Number.isInteger(parsedAge) &&
      parsedAge >= 0 &&
      parsedAge <= 120;

    setAiError("");
    setAiLoading(true);

    try {
      const result = await classifyComplaint(
        complaint,
        validAge ? parsedAge : undefined,
        sickCount
      );
      const suggestedCategory: SymptomCategory =
        result.category === "diare" ? "Diare" : "ISPA";
      const matchedSymptoms = matchSuggestedSymptoms(
        suggestedCategory,
        result.symptoms,
        complaint
      );

      applyClassificationToForm(result, suggestedCategory, matchedSymptoms);

      setAiSuggestion({
        result,
        category: suggestedCategory,
        matchedSymptoms,
        applied: true,
      });
    } catch (error: unknown) {
      setAiError(
        error instanceof Error
          ? error.message
          : "Saran AI belum bisa dimuat. Silakan coba lagi."
      );
    } finally {
      setAiLoading(false);
    }
  };

  const applyAiSuggestion = () => {
    if (!aiSuggestion) return;

    applyClassificationToForm(
      aiSuggestion.result,
      aiSuggestion.category,
      aiSuggestion.matchedSymptoms
    );
    setAiSuggestion({
      ...aiSuggestion,
      applied: true,
    });
  };

  const handleVoiceInput = () => {
    if (isRecording) {
      recognitionRef.current?.stop();
      setIsRecording(false);
      return;
    }

    const speechWindow = window as Window & {
      SpeechRecognition?: SpeechRecognitionConstructor;
      webkitSpeechRecognition?: SpeechRecognitionConstructor;
    };

    const SpeechRecognitionAPI =
      speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;

    if (!SpeechRecognitionAPI) {
      setVoiceError(
        "Browser Anda belum mendukung fitur pengenalan suara. Gunakan Chrome, Edge, atau Safari."
      );
      return;
    }

    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore if previous instance was already stopped
    }

    const recognition = new SpeechRecognitionAPI();
    recognitionRef.current = recognition;
    baseDescriptionRef.current = description.trim();

    recognition.lang = "id-ID";
    recognition.continuous = true;
    recognition.interimResults = true;

    setVoiceError("");
    setAiError("");
    setIsRecording(true);

    recognition.onresult = (event) => {
      let sessionTranscript = "";

      for (let i = 0; i < event.results.length; i++) {
        const piece = event.results[i]?.[0]?.transcript ?? "";
        if (piece) {
          sessionTranscript += `${piece} `;
        }
      }

      const cleanedTranscript = sessionTranscript.replace(/\s+/g, " ").trim();
      if (cleanedTranscript) {
        const prefix = baseDescriptionRef.current;
        const combined = prefix
          ? `${prefix} ${cleanedTranscript}`
          : cleanedTranscript;
        setDescription(combined);
        setAiSuggestion((prev) => (prev ? { ...prev, applied: false } : null));
      }
    };

    recognition.onerror = (event) => {
      const code = event?.error ?? "";
      setIsRecording(false);

      if (code === "aborted" || code === "no-speech") {
        return;
      }

      if (code === "not-allowed" || code === "service-not-allowed") {
        setVoiceError(
          "Izin mikrofon ditolak. Harap izinkan akses mikrofon pada browser Anda."
        );
        return;
      }

      if (code === "audio-capture") {
        setVoiceError(
          "Mikrofon tidak terdeteksi pada perangkat Anda."
        );
        return;
      }

      setVoiceError("Gagal mengenali suara. Silakan coba lagi.");
    };

    recognition.onend = () => {
      setIsRecording(false);
      recognitionRef.current = null;
    };

    try {
      recognition.start();
    } catch {
      setIsRecording(false);
      setVoiceError("Tidak dapat memulai mikrofon. Silakan coba lagi.");
    }
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError("");

    if (selectedSymptoms.length === 0) {
      setFormError("Pilih minimal satu gejala.");
      return;
    }

    const parsedAge = Number(age);

    if (
      age.trim() === "" ||
      !Number.isInteger(parsedAge) ||
      parsedAge < 0 ||
      parsedAge > 120
    ) {
      setFormError("Masukkan usia pasien dengan benar (0–120 tahun).");
      return;
    }

    if (!location) {
      setFormError("Pilih lokasi pasien terlebih dahulu.");
      setShowLocationPicker(true);
      return;
    }

    if (!description.trim()) {
      setFormError("Tuliskan keluhan atau gunakan fitur mikrofon.");
      return;
    }

    const reportData = {
      category,
      selectedSymptoms,
      sickCount,
      age: parsedAge,
      ageGroups: [getAgeGroupForAge(parsedAge)],
      severity,
      location: location.address,
      ...(location.locationSuggestion
        ? { locationSuggestion: location.locationSuggestion }
        : {}),
      ...(location.kelurahanId ? { kelurahanId: location.kelurahanId } : {}),
      geom: {
        type: "Point" as const,
        coordinates: location.coordinates,
      },
      description: description.trim(),
    };

    sessionStorage.setItem(
      "respirawatch-report",
      JSON.stringify(reportData)
    );

    router.push("/lapor/konfirmasi");
  };

  return (
    <main className="min-h-screen bg-[#EDF2EE] px-4 pb-28 pt-4 md:px-6">
      <div className="mx-auto max-w-[520px] space-y-5">
        {/* Header */}
        <header className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => router.back()}
            aria-label="Kembali"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#B5D2C3] bg-white text-[#123D2B] shadow-sm transition hover:bg-green-50"
          >
            <ArrowLeft size={22} />
          </button>

          <h1 className="text-xl font-bold text-[#123D2B]">Lapor Gejala</h1>

          <button
            type="button"
            onClick={handleVoiceInput}
            aria-label="Input suara"
            className={`flex h-10 w-10 items-center justify-center rounded-xl border border-[#B5D2C3] shadow-sm transition hover:bg-green-50 ${
              isRecording
                ? "bg-red-100 text-red-600"
                : "bg-white text-[#123D2B]"
            }`}
          >
            {isRecording ? <MicOff size={21} /> : <Mic size={21} />}
          </button>
        </header>

        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Kategori, usia, dan lokasi */}
          <Card className="!rounded-2xl !border-[#B5D2C3] !p-3">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleCategoryChange("ISPA")}
                className={`flex items-center justify-center gap-2 rounded-full border-2 py-2 text-sm font-bold transition hover:-translate-y-0.5 ${
                  category === "ISPA"
                    ? "border-green-700 bg-green-100 text-green-800"
                    : "border-[#B5D2C3] bg-[#EDF2EE] text-gray-700 hover:bg-green-50"
                }`}
              >
                <Image
                  src={symptomCategoryIcons.ISPA}
                  alt=""
                  width={32}
                  height={32}
                  className="h-8 w-8 object-cover"
                />
                ISPA
              </button>

              <button
                type="button"
                onClick={() => handleCategoryChange("Diare")}
                className={`flex items-center justify-center gap-2 rounded-full border-2 py-2 text-sm font-bold transition hover:-translate-y-0.5 ${
                  category === "Diare"
                    ? "border-green-700 bg-green-100 text-green-800"
                    : "border-[#B5D2C3] bg-[#EDF2EE] text-gray-700 hover:bg-green-50"
                }`}
              >
                <Image
                  src={symptomCategoryIcons.Diare}
                  alt=""
                  width={32}
                  height={32}
                  className="h-8 w-8 object-cover"
                />
                Diare
              </button>

              <div className="flex min-w-0 items-center gap-2 rounded-xl border border-[#B5D2C3] bg-[#EDF2EE] px-3 py-2.5">
                <Users size={18} className="shrink-0 text-green-800" />

                <div className="min-w-0 flex-1">
                  <label
                    htmlFor="patient-age"
                    className="block text-xs font-semibold text-gray-600"
                  >
                    Usia pasien
                  </label>

                  <div className="flex items-center gap-1">
                    <input
                      id="patient-age"
                      type="number"
                      min="0"
                      max="120"
                      value={age}
                      onChange={(event) => {
                        setAge(event.target.value);
                        setAiSuggestion((prev) =>
                          prev ? { ...prev, applied: false } : null
                        );
                      }}
                      placeholder="Usia"
                      className="h-8 w-full min-w-0 bg-transparent text-base font-bold text-[#123D2B] outline-none placeholder:text-gray-400"
                    />
                    <span className="text-[10px] font-semibold text-[#123D2B]">
                      thn
                    </span>
                  </div>
                </div>
              </div>

              {/* Lokasi pasien */}
              <button
                type="button"
                onClick={() => setShowLocationPicker((previous) => !previous)}
                className={`flex min-w-0 items-center gap-2 rounded-xl border px-3 py-2.5 text-left transition hover:bg-green-50 ${
                  location
                    ? "border-green-700 bg-green-100 text-green-900"
                    : "border-[#B5D2C3] bg-[#EDF2EE] text-[#123D2B]"
                }`}
              >
                <MapPin size={18} className="shrink-0" />

                <span className="min-w-0 flex-1 truncate text-xs font-semibold">
                  {location ? location.address : "Pilih lokasi"}
                </span>

                <ChevronDown
                  size={15}
                  className={`shrink-0 transition ${
                    showLocationPicker ? "rotate-180" : ""
                  }`}
                />
              </button>
            </div>
          </Card>

          {/* Location picker - tampil ketika tombol lokasi ditekan */}
          {showLocationPicker && (
            <Card className="!rounded-2xl !border-[#B5D2C3] !p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#123D2B]">
                  <MapPin size={16} className="mr-1 inline" />
                  Tentukan Lokasi
                </h2>

                <button
                  type="button"
                  onClick={() => setShowLocationPicker(false)}
                  className="text-xs font-semibold text-green-800"
                >
                  Tutup
                </button>
              </div>

              <ReportLocationPicker value={location} onChange={setLocation} />

              <label
                htmlFor="report-kelurahan"
                className="mt-4 block text-sm font-bold text-[#123D2B]"
              >
                Atau pilih kelurahan
              </label>
              <select
                id="report-kelurahan"
                value={location?.kelurahanId ?? ""}
                onChange={(event) => {
                  const kelurahan = kelurahans.find(
                    (item) => item.id === event.target.value
                  );
                  if (kelurahan) {
                    setLocation({
                      address: `${kelurahan.name}, ${kelurahan.kecamatan}`,
                      coordinates: kelurahan.centroid.coordinates,
                      kelurahanId: kelurahan.id,
                    });
                  }
                }}
                className="mt-2 min-h-12 w-full rounded-xl border border-[#B5D2C3] bg-white px-3 text-base text-[#123D2B]"
              >
                <option value="">
                  Pilih kelurahan jika GPS tidak tersedia
                </option>
                {kelurahans.map((kelurahan) => (
                  <option key={kelurahan.id} value={kelurahan.id}>
                    {kelurahan.name} · {kelurahan.kecamatan}
                  </option>
                ))}
              </select>
              {kelurahanError && (
                <p role="alert" className="mt-2 text-xs text-red-700">
                  {kelurahanError}
                </p>
              )}

              {location && (
                <p className="mt-3 rounded-lg bg-green-50 p-3 text-xs leading-relaxed text-green-900">
                  <span className="font-bold">Lokasi dipilih:</span>
                  <br />
                  {location.address}
                  {location.locationSuggestion && !location.kelurahanId && (
                    <>
                      <br />
                      <span className="mt-1 inline-block">
                        Perkiraan wilayah: {location.locationSuggestion.name}
                        {location.locationSuggestion.kecamatan
                          ? ` · ${location.locationSuggestion.kecamatan}`
                          : ""}
                      </span>
                    </>
                  )}
                </p>
              )}
            </Card>
          )}

          {/* Gejala */}
          <section>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-bold text-[#123D2B]">Pilih Gejala</h2>

              <span className="text-xs text-gray-500">Pilih yang dialami</span>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {symptoms[category].map((symptom) => {
                const selected = selectedSymptoms.includes(symptom.label);

                return (
                  <button
                    key={symptom.label}
                    type="button"
                    onClick={() => toggleSymptom(symptom.label)}
                    aria-pressed={selected}
                    className={`flex min-h-[145px] cursor-pointer flex-col items-center justify-center gap-2 rounded-[24px] border-2 p-3 transition-all duration-200 hover:-translate-y-1 hover:shadow-md active:scale-95 ${
                      selected
                        ? "border-[#00703C] bg-[#C7EBD8] text-[#123D2B]"
                        : "border-[#B5D2C3] bg-white text-[#123D2B] hover:bg-green-50"
                    }`}
                  >
                    <Image
                      src={symptom.icon}
                      alt={symptom.label}
                      width={80}
                      height={80}
                      className="h-20 w-20 object-cover"
                    />

                    <span className="text-base font-bold">{symptom.label}</span>

                    {selected && (
                      <span className="flex items-center gap-1 text-[10px] font-semibold text-green-800">
                        <Check size={12} />
                        Dipilih
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Tingkat keparahan */}
          <Card className="!rounded-2xl !border-[#B5D2C3] !p-4">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-[#123D2B]">
              <Activity size={18} />
              Tingkat Keparahan
            </h2>

            <div className="grid grid-cols-2 gap-2">
              {(
                ["ringan", "sedang", "berat", "kritis"] as ReportSeverity[]
              ).map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => {
                    setSeverity(item);
                    setAiSuggestion((prev) =>
                      prev ? { ...prev, applied: false } : null
                    );
                  }}
                  className={`rounded-xl border px-3 py-2.5 text-sm font-semibold capitalize transition ${
                    severity === item
                      ? "border-green-700 bg-green-100 text-green-900"
                      : "border-[#B5D2C3] bg-[#EDF2EE] text-[#123D2B]"
                  }`}
                >
                  {item}
                </button>
              ))}
            </div>
          </Card>

          {/* Deskripsi */}
          <Card className="!rounded-2xl !border-[#B5D2C3] !bg-[#E5F1E9] !p-4">
            <div className="flex items-start gap-2">
              <textarea
                id="description"
                value={description}
                onChange={(event) => {
                  setDescription(event.target.value);
                  setAiSuggestion((prev) =>
                    prev ? { ...prev, applied: false } : null
                  );
                  setAiError("");
                }}
                placeholder="Ceritakan keluhan yang dialami (mis. Sejak kemarin anak saya umur 8 tahun batuk kering dan sesak napas)..."
                rows={4}
                className="min-h-[100px] w-full resize-none bg-transparent text-sm font-medium leading-relaxed text-[#123D2B] outline-none placeholder:text-gray-500"
              />

              <button
                type="button"
                onClick={handleVoiceInput}
                aria-label="Rekam keluhan"
                className={`mt-1 shrink-0 rounded-full p-2 transition hover:bg-green-100 ${
                  isRecording
                    ? "animate-pulse bg-red-100 text-red-600"
                    : "text-green-800"
                }`}
              >
                {isRecording ? <MicOff size={21} /> : <Mic size={21} />}
              </button>
            </div>

            {isRecording && (
              <p className="mt-1 text-xs font-semibold text-red-600">
                Sedang mendengarkan suara Anda... Tekan mikrofon lagi untuk berhenti.
              </p>
            )}

            {voiceError && (
              <p role="alert" className="mt-1 text-xs text-red-600">
                {voiceError}
              </p>
            )}

            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleAiAssist}
                disabled={aiLoading || !description.trim()}
                className="inline-flex min-h-10 items-center justify-center gap-2 rounded-full border border-green-800 bg-white px-4 py-2 text-sm font-semibold text-green-900 transition hover:bg-green-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {aiLoading ? (
                  <RefreshCw size={16} className="animate-spin" />
                ) : (
                  <Sparkles size={16} />
                )}
                {aiLoading ? "Menganalisis keluhan..." : "Bantu isi dengan AI"}
              </button>
            </div>

            {aiError && (
              <p role="alert" className="mt-2 text-sm text-red-700">
                {aiError}
              </p>
            )}

            {aiSuggestion && (
              <section
                aria-live="polite"
                className="mt-3 rounded-xl border border-green-200 bg-white p-3.5 shadow-sm"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="flex items-center gap-1.5 text-sm font-bold text-green-900">
                    <Sparkles size={15} className="text-green-700" />
                    Hasil Analisis AI (bukan diagnosis medis)
                  </h3>
                  {aiSuggestion.applied && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2.5 py-0.5 text-[11px] font-bold text-green-800">
                      <Check size={12} />
                      Terisi ke form
                    </span>
                  )}
                </div>

                <p className="mt-2 text-xs text-gray-700">
                  Kategori: <strong>{aiSuggestion.category}</strong>
                  {" · "}
                  Keparahan:{" "}
                  <strong className="capitalize">
                    {aiSuggestion.result.severity}
                  </strong>
                  {aiSuggestion.result.age !== undefined ? (
                    <>
                      {" · "}
                      Usia: <strong>{aiSuggestion.result.age} thn</strong>
                    </>
                  ) : null}
                </p>

                <p className="mt-1 text-xs text-gray-700">
                  Gejala terdeteksi:{" "}
                  <strong>
                    {aiSuggestion.matchedSymptoms.join(", ")}
                  </strong>
                  {aiSuggestion.result.symptoms.length > 0
                    ? ` (${aiSuggestion.result.symptoms.join(", ")})`
                    : ""}
                </p>

                {aiSuggestion.result.reasoning && (
                  <p className="mt-2 text-xs leading-relaxed text-gray-600">
                    {aiSuggestion.result.reasoning}
                  </p>
                )}

                {aiSuggestion.result.recommendedAction && (
                  <p className="mt-2 rounded-lg bg-green-50 p-2.5 text-xs leading-relaxed text-green-900">
                    <strong>Saran awal:</strong>{" "}
                    {aiSuggestion.result.recommendedAction}
                  </p>
                )}

                {!aiSuggestion.applied && (
                  <button
                    type="button"
                    onClick={applyAiSuggestion}
                    className="mt-3 rounded-full bg-green-800 px-4 py-2 text-xs font-bold text-white transition hover:bg-green-900"
                  >
                    Terapkan ke formulir
                  </button>
                )}
              </section>
            )}
          </Card>

          {/* Error */}
          {formError && (
            <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              {formError}
            </p>
          )}

          {/* Submit */}
          <button
            type="submit"
            className="w-full rounded-full bg-gradient-to-r from-green-600 to-green-950 py-4 text-base font-bold text-white shadow-lg transition hover:shadow-xl"
          >
            Kirim Laporan
          </button>
        </form>
      </div>
    </main>
  );
}
