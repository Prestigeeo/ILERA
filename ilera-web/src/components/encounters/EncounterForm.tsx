"use client";

import React, { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2, Clock } from "lucide-react";
import { createEncounter } from "@/lib/api/endpoints";
import { isApiError } from "@/lib/api/errors";
import { Badge, Banner, Button, Input, Select, Textarea, useToast } from "@/components/ui";
import type { Encounter } from "@/types/domain";

const encounterSchema = z.object({
  visit_type: z.string().min(1, "Select a visit type."),
  department: z.string().min(1, "Select a department."),
  presenting_complaint: z.string().trim().min(3, "Enter a short presenting complaint."),
  manual_name: z.string().optional(),
  manual_dob: z.string().optional(),
  manual_phone: z.string().optional(),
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
}

export function EncounterForm({
  patientId,
  demographics,
  checkInStartedAt,
}: EncounterFormProps) {
  const { pushToast } = useToast();
  const [mode, setMode] = useState<"card_assisted" | "manual_reentry">("card_assisted");
  const [timerOrigin, setTimerOrigin] = useState<number>(() => checkInStartedAt ?? Date.now());
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(() =>
    Math.max(1, Math.floor((Date.now() - (checkInStartedAt ?? Date.now())) / 1000))
  );
  const [createdEncounter, setCreatedEncounter] = useState<Encounter | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pendingWrite = useRef<{ fingerprint: string; key: string; duration: number } | null>(null);

  useEffect(() => {
    if (createdEncounter) return;
    const id = window.setInterval(() => {
      setElapsedSeconds(Math.max(1, Math.floor((Date.now() - timerOrigin) / 1000)));
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerOrigin, createdEncounter]);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<EncounterValues>({
    resolver: zodResolver(encounterSchema),
    defaultValues: {
      visit_type: "Outpatient",
      department: "General Medicine",
      presenting_complaint: "",
    },
  });

  const switchMode = (nextMode: "card_assisted" | "manual_reentry") => {
    setMode(nextMode);
    setTimerOrigin(Date.now());
    setElapsedSeconds(0);
    setCreatedEncounter(null);
    pendingWrite.current = null;
  };

  const onSubmit = async (values: EncounterValues) => {
    setError(null);
    const duration = Math.max(1, Math.floor((Date.now() - timerOrigin) / 1000));
    const fingerprint = JSON.stringify({ patientId, values, mode });
    if (pendingWrite.current?.fingerprint !== fingerprint) {
      pendingWrite.current = { fingerprint, key: crypto.randomUUID(), duration };
    }
    try {
      const enc = await createEncounter({
        patient_id: patientId,
        visit_type: values.visit_type,
        department: values.department,
        presenting_complaint: values.presenting_complaint,
        registration_duration_seconds: pendingWrite.current.duration,
        registration_mode: mode,
      }, pendingWrite.current.key);
      pendingWrite.current = null;
      setCreatedEncounter(enc);
      pushToast("Encounter created", "success");
    } catch (err) {
      setError(isApiError(err) ? err.message : "Could not create encounter.");
    }
  };

  if (createdEncounter) {
    return (
      <section className="space-y-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-6">
        <Banner tone="info" title="Encounter created — No full registration needed">
          Encounter{" "}
          <strong className="font-mono">{createdEncounter.encounter_id}</strong> recorded in{" "}
          <strong>{createdEncounter.registration_duration_seconds ?? elapsedSeconds} seconds</strong> (
          {mode === "card_assisted" ? "card-assisted check-in" : "manual re-entry baseline"}).
        </Banner>
        <div className="flex items-center gap-2 text-sm text-[var(--verified)]">
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          <span>Demographics carried over cleanly from the patient&apos;s authorized grant.</span>
        </div>
        <Button variant="secondary" size="sm" onClick={() => switchMode(mode)}>
          Start another check-in timing run
        </Button>
      </section>
    );
  }

  return (
    <section
      aria-labelledby="encounter-heading"
      className="space-y-5 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h2 id="encounter-heading" className="text-lg font-semibold text-[var(--ink)]">
            Create visit encounter
          </h2>
          <p className="text-sm text-[var(--muted)]">
            {mode === "card_assisted"
              ? "Demographics are pre-filled from the patient's approved grant."
              : "Manual re-entry baseline mode for registration timing comparison (PRD §06)."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="neutral" icon={<Clock className="h-3.5 w-3.5" />}>
            Registration timer: <span className="font-mono">{elapsedSeconds}s</span>
          </Badge>
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              switchMode(mode === "card_assisted" ? "manual_reentry" : "card_assisted")
            }
          >
            {mode === "card_assisted"
              ? "Switch to manual re-entry timing"
              : "Switch to card-assisted mode"}
          </Button>
        </div>
      </div>

      {error && <Banner tone="danger">{error}</Banner>}

      {mode === "card_assisted" ? (
        <dl className="grid gap-3 rounded-[6px] border border-[var(--line)] bg-[var(--chalk)] p-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-[var(--muted)]">Full name (read-only)</dt>
            <dd className="font-semibold text-[var(--ink)]">{demographics.name}</dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--muted)]">Date of birth (read-only)</dt>
            <dd className="font-medium text-[var(--ink)]">{demographics.dob}</dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--muted)]">Sex (read-only)</dt>
            <dd className="font-medium text-[var(--ink)]">{demographics.sex ?? "Not recorded"}</dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--muted)]">Phone (read-only)</dt>
            <dd className="font-medium text-[var(--ink)]">{demographics.phone ?? "Not recorded"}</dd>
          </div>
        </dl>
      ) : (
        <div className="grid gap-4 rounded-[6px] border border-[var(--line)] bg-[var(--chalk)] p-4 sm:grid-cols-3">
          <Input label="Re-enter full name" autoComplete="off" {...register("manual_name")} />
          <Input label="Re-enter DOB" type="date" autoComplete="off" {...register("manual_dob")} />
          <Input label="Re-enter phone" autoComplete="off" {...register("manual_phone")} />
        </div>
      )}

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
          placeholder="Short summary of reason for visit"
          error={errors.presenting_complaint?.message}
          {...register("presenting_complaint")}
        />

        <Button type="submit" variant="primary" loading={isSubmitting}>
          Create encounter
        </Button>
      </form>
    </section>
  );
}
