"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { Check, Copy, CreditCard, Printer } from "lucide-react";
import { RoleGuard } from "@/lib/auth/guard";
import { enrollPatient, issueCard } from "@/lib/api/endpoints";
import { isApiError } from "@/lib/api/errors";
import { isFutureDate } from "@/lib/format/date";
import { HealthCard } from "@/components/card/HealthCard";
import {
  BiometricCapturePanel,
  type BiometricCaptureValue,
} from "@/components/enrollment/BiometricCapturePanel";
import { Banner, Button, Checkbox, Input, Select, Textarea, useToast } from "@/components/ui";
import type { DuplicateCandidate, Patient } from "@/types/domain";

const enrollmentSchema = z.object({
  name: z.string().trim().min(2, "Enter the patient's full name."),
  dob: z
    .string()
    .min(1, "Enter date of birth.")
    .refine((v) => !isFutureDate(v), "Date of birth cannot be in the future."),
  sex: z.string().min(1, "Select sex."),
  phone: z.string().trim().min(7, "Enter a valid phone number."),
  address: z.string().trim().min(3, "Enter area or address."),
  next_of_kin: z.string().trim().optional(),
});

type EnrollmentValues = z.infer<typeof enrollmentSchema>;

function EnrollmentContent() {
  const { pushToast } = useToast();
  const [enrolledPatient, setEnrolledPatient] = useState<Patient | null>(null);
  const [issuedCardRef, setIssuedCardRef] = useState<string | null>(null);
  const [issuedAt, setIssuedAt] = useState<string | null>(null);
  const [issuerFacility, setIssuerFacility] = useState<string | null>(null);
  const [issuing, setIssuing] = useState(false);
  const [copied, setCopied] = useState(false);

  const [duplicates, setDuplicates] = useState<DuplicateCandidate[] | null>(null);
  const [pendingValues, setPendingValues] = useState<EnrollmentValues | null>(null);
  const [overrideConfirmed, setOverrideConfirmed] = useState(false);
  const [overrideReason, setOverrideReason] = useState("");
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [biometrics, setBiometrics] = useState<BiometricCaptureValue>({
    facePhotoData: null,
    biometricHash: null,
    biometricFinger: "Right Index",
  });

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<EnrollmentValues>({
    resolver: zodResolver(enrollmentSchema),
    defaultValues: {
      name: "",
      dob: "",
      sex: "",
      phone: "",
      address: "",
      next_of_kin: "",
    },
  });

  const submitEnrollment = async (
    values: EnrollmentValues,
    override?: { reason: string }
  ) => {
    setSubmitError(null);
    try {
      const patient = await enrollPatient({
        name: values.name,
        dob: values.dob,
        sex: values.sex,
        phone: values.phone,
        address: values.address,
        next_of_kin: values.next_of_kin || undefined,
        face_photo_data: biometrics.facePhotoData,
        biometric_hash: biometrics.biometricHash,
        biometric_finger: biometrics.biometricHash ? biometrics.biometricFinger : null,
        override_duplicate: Boolean(override),
        duplicate_override_reason: override?.reason,
      });
      setDuplicates(null);
      setPendingValues(null);
      setEnrolledPatient(patient);
      pushToast("Patient enrolled", "success");
    } catch (err) {
      if (isApiError(err)) {
        if (err.status === 409 && err.duplicates) {
          setDuplicates(err.duplicates);
          setPendingValues(values);
          return;
        }
        if (err.status === 422 && err.fieldErrors) {
          for (const [field, message] of Object.entries(err.fieldErrors)) {
            if (message && field in values) {
              setError(field as keyof EnrollmentValues, { message });
            }
          }
          return;
        }
        setSubmitError(err.message);
      } else {
        setSubmitError("Could not complete enrollment. Try again.");
      }
    }
  };

  const handleIssueCard = async () => {
    if (!enrolledPatient) return;
    setIssuing(true);
    setSubmitError(null);
    try {
      const card = await issueCard(enrolledPatient.patient_id);
      setIssuedCardRef(card.card_ref);
      setIssuedAt(card.issued_at);
      setIssuerFacility(card.issuer_facility);
      pushToast("Health card issued", "success");
    } catch (err) {
      setSubmitError(isApiError(err) ? err.message : "Could not issue card. Try again.");
    } finally {
      setIssuing(false);
    }
  };

  const handleCopyId = async () => {
    if (!enrolledPatient || typeof navigator === "undefined" || !navigator.clipboard) return;
    await navigator.clipboard.writeText(enrolledPatient.patient_id);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  if (enrolledPatient) {
    return (
      <div className="max-w-3xl space-y-6">
        <div className="space-y-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-6">
          <Banner tone="info" title="Patient enrolled">
            Record created for <strong>{enrolledPatient.name}</strong>. Issue the physical health card now so the patient can check in at other facilities.
          </Banner>

          <div className="flex flex-wrap items-center justify-between gap-4 rounded-[12px] border border-[var(--line)] bg-[var(--chalk)] p-4">
            <div>
              <div className="text-xs font-medium text-[var(--muted)]">Unique Health ID</div>
              <div
                data-testid="enrolled-health-id"
                className="font-mono text-2xl font-bold tracking-wider text-[var(--ink)]"
              >
                {enrolledPatient.patient_id}
              </div>
            </div>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              onClick={() => void handleCopyId()}
            >
              {copied ? "Copied" : "Copy Health ID"}
            </Button>
          </div>

          {submitError && (
        <Banner tone="danger" onDismiss={() => setSubmitError(null)}>
          {submitError}
        </Banner>
      )}

          {!issuedCardRef ? (
            <div className="flex flex-wrap gap-3">
              <Button
                variant="primary"
                loading={issuing}
                leftIcon={<CreditCard className="h-4 w-4" />}
                onClick={() => void handleIssueCard()}
              >
                Issue card
              </Button>
              <Link href={`/patients/${encodeURIComponent(enrolledPatient.patient_id)}`}>
                <Button variant="secondary">Open patient hub</Button>
              </Link>
            </div>
          ) : (
            <div className="space-y-5 border-t border-[var(--line)] pt-5">
              <h2 className="text-lg font-semibold text-[var(--ink)]">Card preview (85.6 × 54 mm)</h2>
              <div className="flex flex-wrap gap-5 overflow-x-auto pb-2">
                <HealthCard
                  side="front"
                  patientName={enrolledPatient.name}
                  healthId={enrolledPatient.patient_id}
                  cardRef={issuedCardRef}
                  issuerFacility={issuerFacility ?? ""}
                  issuedAt={issuedAt ?? enrolledPatient.issued_at}
                  cardStatus="ACTIVE"
                  facePhotoData={enrolledPatient.face_photo_data ?? biometrics.facePhotoData}
                />
                <HealthCard
                  side="back"
                  patientName={enrolledPatient.name}
                  healthId={enrolledPatient.patient_id}
                  cardRef={issuedCardRef}
                  issuerFacility={issuerFacility ?? ""}
                  issuedAt={issuedAt ?? enrolledPatient.issued_at}
                  cardStatus="ACTIVE"
                />
              </div>
              <div className="flex flex-wrap gap-3">
                <Link href={`/card/${encodeURIComponent(enrolledPatient.patient_id)}/print`}>
                  <Button variant="primary" leftIcon={<Printer className="h-4 w-4" />}>
                    Print card (85.6 × 54 mm)
                  </Button>
                </Link>
                <Link href={`/patients/${encodeURIComponent(enrolledPatient.patient_id)}`}>
                  <Button variant="secondary">Open patient hub</Button>
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-2xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold text-[var(--ink)]">Enroll new patient</h1>
      </header>

      {submitError && (
        <Banner tone="danger" onDismiss={() => setSubmitError(null)}>
          {submitError}
        </Banner>
      )}

      {duplicates && pendingValues && (
        <section
          aria-labelledby="duplicate-heading"
          className="space-y-4 rounded-[12px] border border-[var(--review)] bg-[var(--review-soft)] p-5"
        >
          <h2 id="duplicate-heading" className="text-lg font-semibold text-[var(--ink)]">
            This patient may already be enrolled.
          </h2>
          <p className="text-[15px] text-[var(--ink)]">
            Review the possible matching records below before creating a new Health ID.
          </p>
          <ul className="divide-y divide-[var(--line)] rounded-[6px] border border-[var(--line)] bg-[var(--surface)]">
            {duplicates.map((cand) => (
              <li
                key={cand.patient_id}
                className="flex flex-wrap items-center justify-between gap-3 p-3.5 text-sm"
              >
                <div>
                  <div className="font-semibold text-[var(--ink)]">{cand.name}</div>
                  <div className="text-[var(--muted)]">
                    DOB: {cand.dob} · ID: <span className="font-mono">{cand.masked_id}</span>
                  </div>
                </div>
                <Link href={`/patients/${encodeURIComponent(cand.patient_id)}`}>
                  <Button variant="secondary" size="sm">
                    Open existing patient
                  </Button>
                </Link>
              </li>
            ))}
          </ul>

          <div className="space-y-3 rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-4">
            <Checkbox
              label="I have checked the matches above and confirm this is a different person"
              checked={overrideConfirmed}
              onChange={(e) => setOverrideConfirmed(e.target.checked)}
            />
            <Textarea
              label="Reason for enrolling as a new patient"
              required
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
              placeholder="Example: Verified different date of birth and address."
            />
            <div className="flex flex-wrap gap-3">
              <Button
                variant="primary"
                disabled={!overrideConfirmed || overrideReason.trim().length < 5}
                loading={isSubmitting}
                onClick={() =>
                  void submitEnrollment(pendingValues, { reason: overrideReason.trim() })
                }
              >
                Enroll as new patient after review
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  setDuplicates(null);
                  setPendingValues(null);
                }}
              >
                Edit details
              </Button>
            </div>
          </div>
        </section>
      )}

      <form
        onSubmit={handleSubmit((vals) => submitEnrollment(vals))}
        noValidate
        autoComplete="off"
        className="space-y-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-6"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Input
              label="Full name"
              required
              autoComplete="off"
              placeholder="e.g. Tunde Adeyemi"
              error={errors.name?.message}
              {...register("name")}
            />
          </div>

          <Input
            label="Date of birth"
            type="date"
            required
            autoComplete="off"
            error={errors.dob?.message}
            {...register("dob")}
          />

          <Select
            label="Sex"
            required
            placeholder="Select sex"
            options={[
              { value: "Female", label: "Female" },
              { value: "Male", label: "Male" },
              { value: "Other", label: "Other / Prefer not to state" },
            ]}
            error={errors.sex?.message}
            {...register("sex")}
          />

          <Input
            label="Phone number"
            required
            autoComplete="off"
            placeholder="e.g. 0800-000-0303"
            error={errors.phone?.message}
            {...register("phone")}
          />

          <Input
            label="Area / Address"
            required
            autoComplete="off"
            placeholder="e.g. 14 Mayfair Road, Ile-Ife, Osun State"
            error={errors.address?.message}
            {...register("address")}
          />

          <div className="sm:col-span-2">
            <Input
              label="Next of kin (optional)"
              autoComplete="off"
              placeholder="e.g. Sola Adeyemi"
              error={errors.next_of_kin?.message}
              {...register("next_of_kin")}
            />
          </div>
        </div>

        <div className="space-y-2 border-t border-[var(--line)] pt-4">
          <h2 className="text-sm font-semibold text-[var(--ink)]">
            Identity verification (Face &amp; Biometrics)
          </h2>
          <BiometricCapturePanel value={biometrics} onChange={setBiometrics} />
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-[var(--line)] pt-4">
          <Button type="submit" variant="primary" loading={isSubmitting}>
            Enroll patient
          </Button>
        </div>
      </form>
    </div>
  );
}

export default function NewPatientPage() {
  return (
    <RoleGuard capability="ENROLL_AND_CARD">
      <EnrollmentContent />
    </RoleGuard>
  );
}
