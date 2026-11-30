"use client";

import React, { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { Check, CheckCircle2, Copy, Plus, X } from "lucide-react";
import { createEncounter } from "@/lib/api/endpoints";
import { isApiError } from "@/lib/api/errors";
import { Banner, Button, Input, Select, Textarea, useToast } from "@/components/ui";
import type { Encounter } from "@/types/domain";

const encounterSchema = z.object({
  visit_type: z.string().min(1, "Select a visit type."),
  department: z.string().min(1, "Select a department."),
  presenting_complaint: z.string().trim().min(3, "Enter a short presenting complaint."),
  diagnosis: z.string().trim().optional(),
  clinical_notes: z.string().trim().optional(),
});

type EncounterValues = z.infer<typeof encounterSchema>;

export interface EncounterFormProps {
  patientId: string;
  demographics: {
    name: string;
    dob: string;
    sex?: string;
    phone?: string;
    address?: string;
  };
  checkInStartedAt?: number | null;
  showClinicalFields?: boolean;
}

export function EncounterForm({
  patientId,
  demographics,
  checkInStartedAt,
  showClinicalFields = false,
}: EncounterFormProps) {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const [timerOrigin, setTimerOrigin] = useState<number>(() => checkInStartedAt ?? Date.now());
  const [createdEncounter, setCreatedEncounter] = useState<Encounter | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [prescriptions, setPrescriptions] = useState<string[]>([]);
  const [newDrug, setNewDrug] = useState("");
  const [error, setError] = useState<string | null>(null);
  const pendingWrite = useRef<{ fingerprint: string; key: string; duration: number } | null>(null);

  const {
    register,
    reset,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<EncounterValues>({
    resolver: zodResolver(encounterSchema),
    defaultValues: {
      visit_type: "Outpatient",
      department: "General Medicine",
      presenting_complaint: "",
      diagnosis: "",
      clinical_notes: "",
    },
  });

  const addDrug = () => {
    const trimmed = newDrug.trim();
    if (!trimmed) return;
    if (!prescriptions.includes(trimmed)) {
      setPrescriptions((prev) => [...prev, trimmed]);
    }
    setNewDrug("");
  };

  const resetForm = () => {
    setTimerOrigin(Date.now());
    setCreatedEncounter(null);
    setPrescriptions([]);
    setNewDrug("");
    pendingWrite.current = null;
    reset({
      visit_type: "Outpatient",
      department: "General Medicine",
      presenting_complaint: "",
      diagnosis: "",
      clinical_notes: "",
    });
  };

  const onSubmit = async (values: EncounterValues) => {
    setError(null);
    const duration = Math.max(1, Math.floor((Date.now() - timerOrigin) / 1000));
    const pendingDrug = newDrug.trim();
    const finalRx =
      pendingDrug && !prescriptions.includes(pendingDrug)
        ? [...prescriptions, pendingDrug]
        : prescriptions;
    const fingerprint = JSON.stringify({ patientId, values, finalRx });
    if (pendingWrite.current?.fingerprint !== fingerprint) {
      pendingWrite.current = { fingerprint, key: crypto.randomUUID(), duration };
    }
    try {
      const enc = await createEncounter({
        patient_id: patientId,
        visit_type: values.visit_type,
        department: values.department,
        presenting_complaint: values.presenting_complaint,
        diagnosis: showClinicalFields && values.diagnosis ? values.diagnosis : undefined,
        clinical_notes: showClinicalFields && values.clinical_notes ? values.clinical_notes : undefined,
        prescriptions: showClinicalFields && finalRx.length > 0 ? finalRx : undefined,
        registration_duration_seconds: pendingWrite.current.duration,
        registration_mode: "card_assisted",
      }, pendingWrite.current.key);
      pendingWrite.current = null;
      setCreatedEncounter(enc);
      void queryClient.invalidateQueries({ queryKey: ["patient-encounters", patientId] });
      void queryClient.invalidateQueries({ queryKey: ["patient-summary", patientId] });
      pushToast("Visit saved", "success");
    } catch (err) {
      setError(isApiError(err) ? err.message : "Could not save visit.");
    }
  };

  const handleCopyEncounterId = async () => {
    if (!createdEncounter || typeof navigator === "undefined" || !navigator.clipboard) return;
    await navigator.clipboard.writeText(createdEncounter.encounter_id);
    setCopiedId(true);
    window.setTimeout(() => setCopiedId(false), 2000);
  };

  if (createdEncounter) {
    return (
      <section className="space-y-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-6">
        <Banner tone="info" title="Encounter created">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              Encounter <strong className="font-mono">{createdEncounter.encounter_id}</strong>{" "}
              ({createdEncounter.visit_type} · {createdEncounter.department})
            </span>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={copiedId ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              onClick={() => void handleCopyEncounterId()}
            >
              {copiedId ? "Copied" : "Copy ID"}
            </Button>
          </div>
        </Banner>
        <div className="flex items-center gap-2 text-sm text-[var(--verified)]">
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          <span>Ready for lab result entry and clinical orders at this facility.</span>
        </div>
        <Button variant="secondary" size="sm" onClick={resetForm}>
          Log another visit
        </Button>
      </section>
    );
  }

  return (
    <section
      aria-labelledby="encounter-heading"
      className="space-y-5 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[0_1px_2px_rgba(14,47,42,0.04)]"
    >
      <h2 id="encounter-heading" className="text-lg font-semibold text-[var(--ink)]">
        Log hospital visit
      </h2>

      {error && (
        <Banner tone="danger" onDismiss={() => setError(null)}>
          {error}
        </Banner>
      )}

      <dl className="grid gap-3 rounded-[8px] border border-[var(--line)] bg-[var(--chalk)] p-4 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-xs text-[var(--muted)]">Patient</dt>
          <dd className="font-semibold text-[var(--ink)]">{demographics.name}</dd>
        </div>
        <div>
          <dt className="text-xs text-[var(--muted)]">Date of birth</dt>
          <dd className="font-medium text-[var(--ink)]">{demographics.dob}</dd>
        </div>
        <div>
          <dt className="text-xs text-[var(--muted)]">Sex</dt>
          <dd className="font-medium text-[var(--ink)]">{demographics.sex ?? "—"}</dd>
        </div>
        <div>
          <dt className="text-xs text-[var(--muted)]">Phone</dt>
          <dd className="font-medium text-[var(--ink)]">{demographics.phone ?? "—"}</dd>
        </div>
      </dl>

      <form onSubmit={handleSubmit(onSubmit)} noValidate autoComplete="off" className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Select
            label="Visit type"
            required
            options={[
              { value: "Outpatient", label: "Outpatient" },
              { value: "Follow-up", label: "Follow-up" },
              { value: "Urgent review", label: "Urgent review" },
            ]}
            error={errors.visit_type?.message}
            {...register("visit_type")}
          />

          <Select
            label="Department"
            required
            options={[
              { value: "General Medicine", label: "General Medicine" },
              { value: "Internal Medicine", label: "Internal Medicine" },
              { value: "Antenatal Clinic", label: "Antenatal Clinic" },
              { value: "Emergency Triage", label: "Emergency Triage" },
            ]}
            error={errors.department?.message}
            {...register("department")}
          />
        </div>

        <Textarea
          label="Presenting complaint"
          required
          autoComplete="off"
          placeholder="e.g. Fever and headache for 3 days, or routine blood check"
          error={errors.presenting_complaint?.message}
          {...register("presenting_complaint")}
        />

        {showClinicalFields && (
          <div className="space-y-4 border-t border-[var(--line)] pt-4">
            <Input
              label="Diagnosis / Assessment (optional)"
              autoComplete="off"
              placeholder="e.g. Uncomplicated Malaria"
              {...register("diagnosis")}
            />

            <div className="space-y-2">
              <div className="flex gap-2">
                <div className="flex-1">
                  <Input
                    label="Prescribed medications (optional)"
                    autoComplete="off"
                    value={newDrug}
                    onChange={(e) => setNewDrug(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addDrug();
                      }
                    }}
                    placeholder="e.g. Artemether/Lumefantrine 80/480mg BD x 3d"
                  />
                </div>
                <div className="self-end">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    leftIcon={<Plus className="h-4 w-4" />}
                    onClick={addDrug}
                  >
                    Add drug
                  </Button>
                </div>
              </div>
              {prescriptions.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {prescriptions.map((drug, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--primary)]/30 bg-[var(--primary-soft)] px-3 py-1 text-xs font-medium text-[var(--primary)]"
                    >
                      <span>{drug}</span>
                      <button
                        type="button"
                        aria-label={`Remove ${drug}`}
                        onClick={() => setPrescriptions((prev) => prev.filter((_, i) => i !== idx))}
                        className="hover:text-[var(--danger)] cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <Textarea
              label="Clinical notes (optional)"
              autoComplete="off"
              placeholder="Additional notes or follow-up advice"
              {...register("clinical_notes")}
            />
          </div>
        )}

        <Button type="submit" variant="primary" loading={isSubmitting}>
          Save visit
        </Button>
      </form>
    </section>
  );
}
