"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, FileText, FileUp, Paperclip, X } from "lucide-react";
import { getPatientEncounters, submitResult } from "@/lib/api/endpoints";
import { isApiError } from "@/lib/api/errors";
import { formatDateTime, isFutureDate } from "@/lib/format/date";
import { TEST_CATALOG, findCatalogItem } from "@/lib/mocks/fixtures/catalog";
import { Badge, Banner, Button, Checkbox, Input, Select, Textarea, useToast } from "@/components/ui";
import type { DiagnosticResult, Staff } from "@/types/domain";

const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(["application/pdf", "image/png", "image/jpeg", "image/webp"]);

const resultEntrySchema = z.object({
  encounter_id: z.string().trim().min(1, "Select or enter the encounter ID."),
  test_code: z.string().min(1, "Select a laboratory test."),
  date: z
    .string()
    .min(1, "Enter collection date.")
    .refine((v) => !isFutureDate(v), "Collection date cannot be in the future."),
  value: z.string().trim().optional(),
  unit: z.string().optional(),
  report: z.string().trim().optional(),
  attested: z.boolean().refine((v) => v === true, {
    message: "You must attest this result comes from laboratory records.",
  }),
});

type ResultEntryValues = z.infer<typeof resultEntrySchema>;

export interface ResultEntryFormProps {
  patientId: string;
  staff: Staff;
  onResultSaved: (result: DiagnosticResult) => void;
}

const LAB_CATALOG = TEST_CATALOG.filter((item) => item.category !== "demo_edge_case");

export function ResultEntryForm({ patientId, staff, onResultSaved }: ResultEntryFormProps) {
  const { pushToast } = useToast();
  const [searchTerm, setSearchTerm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submittedResults, setSubmittedResults] = useState<DiagnosticResult[]>([]);
  const [attachment, setAttachment] = useState<{
    name: string;
    mime: string;
    data: string;
    sizeKb: number;
  } | null>(null);
  const pendingWrite = useRef<{ fingerprint: string; key: string } | null>(null);

  const encountersQuery = useQuery({
    queryKey: ["patient-encounters", patientId, staff.facility_id],
    queryFn: () => getPatientEncounters(patientId),
  });
  const encounters = useMemo(() => encountersQuery.data ?? [], [encountersQuery.data]);

  const {
    register,
    watch,
    setValue,
    reset,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ResultEntryValues>({
    resolver: zodResolver(resultEntrySchema),
    defaultValues: {
      encounter_id: "",
      test_code: "58410-2",
      date: new Date().toISOString().slice(0, 10),
      value: "",
      unit: "g/dL",
      report: "",
      attested: false,
    },
  });

  const currentEncounterId = watch("encounter_id");
  useEffect(() => {
    if (!currentEncounterId && encounters.length > 0) {
      setValue("encounter_id", encounters[0]!.encounter_id);
    }
  }, [currentEncounterId, encounters, setValue]);

  const selectedCode = watch("test_code");
  const selectedItem = findCatalogItem(selectedCode);

  const filteredTests = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return LAB_CATALOG;
    return LAB_CATALOG.filter(
      (t) =>
        t.displayName.toLowerCase().includes(q) ||
        t.code.toLowerCase().includes(q) ||
        t.aliases.some((a) => a.toLowerCase().includes(q))
    );
  }, [searchTerm]);

  useEffect(() => {
    if (filteredTests.length > 0 && !filteredTests.some((t) => t.code === selectedCode)) {
      const first = filteredTests[0]!;
      setValue("test_code", first.code);
      setValue("unit", first.defaultUnit);
    }
  }, [filteredTests, selectedCode, setValue]);

  const unitOptions = (selectedItem?.units ?? ["g/dL", "mg/dL", "mmol/L", "%", "qualitative"]).map(
    (u) => ({ value: u, label: u })
  );

  const handleAttachmentChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      setError("Unsupported file type. Upload a PDF, PNG, JPEG, or WebP lab report.");
      return;
    }
    if (file.size > MAX_ATTACHMENT_BYTES) {
      setError("File is too large. Maximum lab report size is 4 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setAttachment({
          name: file.name,
          mime: file.type,
          data: reader.result,
          sizeKb: Math.max(1, Math.round(file.size / 1024)),
        });
      }
    };
    reader.readAsDataURL(file);
  };

  const onSubmit = async (values: ResultEntryValues) => {
    setError(null);
    const val = (values.value ?? "").trim();
    const unit = (values.unit ?? "").trim();
    if (!attachment && (!val || !unit)) {
      setError("Enter a result value and unit, or upload the full lab report file.");
      return;
    }
    const catalogItem = findCatalogItem(values.test_code);
    const fingerprint = JSON.stringify({ patientId, values, attachmentName: attachment?.name });
    if (pendingWrite.current?.fingerprint !== fingerprint) {
      pendingWrite.current = { fingerprint, key: crypto.randomUUID() };
    }
    try {
      const saved = await submitResult({
        patient_id: patientId,
        encounter_id: values.encounter_id,
        test_code: values.test_code,
        display_name: catalogItem?.displayName ?? values.test_code,
        date: values.date,
        value: val,
        unit: val ? unit : "",
        specimen: catalogItem?.specimen,
        report: values.report || undefined,
        attachment_name: attachment?.name ?? null,
        attachment_mime: attachment?.mime ?? null,
        attachment_data: attachment?.data ?? null,
        attested: values.attested,
      }, pendingWrite.current.key);
      pendingWrite.current = null;
      setSubmittedResults((prev) => [saved, ...prev]);
      setAttachment(null);
      pushToast("Lab result saved and available to authorized clinicians", "success");
      onResultSaved(saved);
      reset({
        encounter_id: values.encounter_id,
        test_code: values.test_code,
        date: new Date().toISOString().slice(0, 10),
        value: "",
        unit: catalogItem?.defaultUnit ?? values.unit ?? "",
        report: "",
        attested: false,
      });
    } catch (err) {
      setError(isApiError(err) ? err.message : "Could not save laboratory result.");
    }
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleSubmit(onSubmit)}
        noValidate
        autoComplete="off"
        className="space-y-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[0_1px_2px_rgba(14,47,42,0.04)]"
      >
        <h2 className="text-lg font-semibold text-[var(--ink)]">Enter laboratory result</h2>

        {error && (
          <Banner tone="danger" onDismiss={() => setError(null)}>
            {error}
          </Banner>
        )}

        {!encountersQuery.isLoading && encounters.length === 0 && (
          <Banner tone="review" title="No active encounter at this facility">
            Check the patient in at Registration first so an encounter exists for {staff.facility_name}, or paste an encounter ID below.
          </Banner>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          {encounters.length > 0 ? (
            <Select
              label="Facility encounter"
              required
              options={encounters.map((enc) => ({
                value: enc.encounter_id,
                label: `${enc.visit_type} · ${enc.department} (${enc.encounter_id.slice(0, 12)}…)`,
              }))}
              error={errors.encounter_id?.message}
              {...register("encounter_id")}
            />
          ) : (
            <Input
              label="Encounter ID"
              required
              autoComplete="off"
              placeholder="enc_..."
              error={errors.encounter_id?.message}
              {...register("encounter_id")}
            />
          )}
          <Input
            label="Search test catalog"
            autoComplete="off"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by alias (FBC, MP, FBS) or LOINC"
          />

          <Select
            label="Laboratory test"
            required
            options={filteredTests.map((t) => ({
              value: t.code,
              label: `${t.displayName} (${t.code})`,
            }))}
            error={errors.test_code?.message}
            {...register("test_code", {
              onChange: (e: React.ChangeEvent<HTMLSelectElement>) => {
                const item = findCatalogItem(e.target.value);
                if (item) setValue("unit", item.defaultUnit);
              },
            })}
          />

          <Input
            label="Collection date"
            type="date"
            required
            error={errors.date?.message}
            {...register("date")}
          />

          <Input
            label="Source facility"
            value={staff.facility_name}
            readOnly
            disabled
          />

          <Input
            label={attachment ? "Summary value (optional)" : "Result value"}
            required={!attachment}
            autoComplete="off"
            placeholder="e.g. 13.4 or Positive"
            error={errors.value?.message}
            {...register("value")}
          />

          <Select
            label={attachment ? "Unit (optional)" : "Unit"}
            required={!attachment}
            options={unitOptions}
            error={errors.unit?.message}
            {...register("unit")}
          />

          {/* Full lab report file upload */}
          <div className="sm:col-span-2 space-y-2">
            <span className="block text-sm font-medium text-[var(--ink)]">
              Full lab report file (PDF or Image — optional)
            </span>
            {attachment ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[var(--verified)]/40 bg-[var(--verified-soft)] px-4 py-3 text-sm">
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileText className="h-4 w-4 shrink-0 text-[var(--verified)]" aria-hidden="true" />
                  <span className="truncate font-medium text-[var(--ink)]">{attachment.name}</span>
                  <span className="text-xs text-[var(--muted)]">({attachment.sizeKb} KB)</span>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  leftIcon={<X className="h-3.5 w-3.5" />}
                  onClick={() => setAttachment(null)}
                >
                  Remove
                </Button>
              </div>
            ) : (
              <label className="flex min-h-[64px] cursor-pointer items-center justify-center gap-2.5 rounded-[8px] border border-dashed border-[var(--line)] bg-[var(--chalk)] px-4 py-3 text-sm font-medium text-[var(--ink)] transition-colors hover:border-[var(--primary)]">
                <FileUp className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                <span>Upload full laboratory report (PDF, PNG, JPEG · max 4 MB)</span>
                <input
                  type="file"
                  accept="application/pdf,image/png,image/jpeg,image/webp"
                  onChange={handleAttachmentChange}
                  className="sr-only"
                />
              </label>
            )}
          </div>

          <div className="sm:col-span-2">
            <Textarea
              label="Explanation / Lab remarks (optional)"
              autoComplete="off"
              placeholder="Reference range, clinical explanation, or specimen notes"
              error={errors.report?.message}
              {...register("report")}
            />
          </div>

          <div className="sm:col-span-2 rounded-[6px] border border-[var(--line)] bg-[var(--chalk)] px-3">
            <Checkbox
              label={`I attest this result is verified from ${staff.facility_name} laboratory records.`}
              error={errors.attested?.message}
              {...register("attested")}
            />
          </div>
        </div>

        <div className="flex justify-end border-t border-[var(--line)] pt-4">
          <Button type="submit" variant="primary" loading={isSubmitting}>
            Save verified result
          </Button>
        </div>
      </form>

      {submittedResults.length > 0 && (
        <section className="space-y-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[0_1px_2px_rgba(14,47,42,0.04)]">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-[var(--verified)]" aria-hidden="true" />
            <h3 className="text-base font-semibold text-[var(--ink)]">
              Uploaded results ({submittedResults.length})
            </h3>
          </div>
          <ul className="divide-y divide-[var(--line)] text-sm">
            {submittedResults.map((res) => (
              <li key={res.result_id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div>
                  <div className="font-medium text-[var(--ink)]">
                    {res.display_name}
                    {res.value ? (
                      <>
                        {" — "}
                        <span className="font-mono">
                          {res.value} {res.unit}
                        </span>
                      </>
                    ) : (
                      <span className="text-[var(--muted)]"> — Full report attached</span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
                    <span>
                      {res.source} · {formatDateTime(res.recorded_at)}
                    </span>
                    {res.attachment_name && (
                      <span className="inline-flex items-center gap-1 text-[var(--primary)]">
                        <Paperclip className="h-3 w-3" aria-hidden="true" />
                        {res.attachment_name}
                      </span>
                    )}
                  </div>
                </div>
                <Badge tone="verified">Verified</Badge>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
