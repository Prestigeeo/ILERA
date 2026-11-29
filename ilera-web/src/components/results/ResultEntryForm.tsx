"use client";

import React, { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { submitResult } from "@/lib/api/endpoints";
import { isApiError } from "@/lib/api/errors";
import { isFutureDate } from "@/lib/format/date";
import { TEST_CATALOG, findCatalogItem } from "@/lib/mocks/fixtures/catalog";
import { Banner, Button, Checkbox, Input, Select, Textarea, useToast } from "@/components/ui";
import type { DiagnosticResult, Staff } from "@/types/domain";

const resultEntrySchema = z.object({
  test_code: z.string().min(1, "Select a laboratory test."),
  date: z
    .string()
    .min(1, "Enter collection date.")
    .refine((v) => !isFutureDate(v), "Collection date cannot be in the future."),
  value: z.string().trim().min(1, "Enter the test result value."),
  unit: z.string().min(1, "Select a unit."),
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
      test_code: "58410-2",
      date: new Date().toISOString().slice(0, 10),
      value: "",
      unit: "g/dL",
      report: "",
      attested: false,
    },
  });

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

  const unitOptions = (selectedItem?.units ?? ["g/dL", "mg/dL", "mmol/L", "%", "qualitative"]).map(
    (u) => ({ value: u, label: u })
  );

  const onSubmit = async (values: ResultEntryValues) => {
    setError(null);
    const catalogItem = findCatalogItem(values.test_code);
    try {
      const saved = await submitResult({
        patient_id: patientId,
        test_code: values.test_code,
        display_name: catalogItem?.displayName ?? values.test_code,
        date: values.date,
        value: values.value,
        unit: values.unit,
        specimen: catalogItem?.specimen,
        report: values.report || undefined,
        attested: values.attested,
      });
      pushToast("Result saved", "success");
      onResultSaved(saved);
      reset({
        test_code: values.test_code,
        date: new Date().toISOString().slice(0, 10),
        value: "",
        unit: catalogItem?.defaultUnit ?? values.unit,
        report: "",
        attested: false,
      });
    } catch (err) {
      setError(isApiError(err) ? err.message : "Could not save laboratory result.");
    }
  };

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      noValidate
      autoComplete="off"
      className="space-y-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-6"
    >
      <div className="space-y-1">
        <h2 className="text-lg font-semibold text-[var(--ink)]">Enter verified laboratory result</h2>
        <p className="text-sm text-[var(--muted)]">
          Source facility and submission timestamp are recorded automatically and cannot be edited after saving.
        </p>
      </div>

      {error && <Banner tone="danger">{error}</Banner>}

      <div className="grid gap-4 sm:grid-cols-2">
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
          label="Source facility (immutable)"
          value={staff.facility_name}
          readOnly
          disabled
        />

        <Input
          label="Result value"
          required
          autoComplete="off"
          placeholder="13.4"
          error={errors.value?.message}
          {...register("value")}
        />

        <Select
          label="Unit"
          required
          options={unitOptions}
          error={errors.unit?.message}
          {...register("unit")}
        />

        <div className="sm:col-span-2">
          <Textarea
            label="Report notes (optional)"
            autoComplete="off"
            placeholder="Reference range or specimen notes"
            error={errors.report?.message}
            {...register("report")}
          />
        </div>

        <div className="sm:col-span-2 rounded-[6px] border border-[var(--line)] bg-[var(--chalk)] px-3">
          <Checkbox
            label={`I attest this result comes from ${staff.facility_name} laboratory records.`}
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
  );
}
