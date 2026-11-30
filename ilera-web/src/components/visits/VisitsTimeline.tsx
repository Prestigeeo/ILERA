"use client";

import React, { useState } from "react";
import { Building2, Calendar, Edit3, Pill, Plus, Stethoscope, X } from "lucide-react";
import { updateEncounterClinical } from "@/lib/api/endpoints";
import { isApiError } from "@/lib/api/errors";
import { formatDateTime } from "@/lib/format/date";
import { Badge, Banner, Button, EmptyState, Input, Textarea, useToast } from "@/components/ui";
import type { Encounter } from "@/types/domain";

export interface VisitsTimelineProps {
  visits: Encounter[];
  currentFacilityId: string;
  onUpdated: () => void;
}

export function VisitsTimeline({
  visits,
  currentFacilityId,
  onUpdated,
}: VisitsTimelineProps) {
  const { pushToast } = useToast();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [diagnosis, setDiagnosis] = useState("");
  const [clinicalNotes, setClinicalNotes] = useState("");
  const [prescriptions, setPrescriptions] = useState<string[]>([]);
  const [newDrug, setNewDrug] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const startEdit = (visit: Encounter) => {
    setEditingId(visit.encounter_id);
    setDiagnosis(visit.diagnosis ?? "");
    setClinicalNotes(visit.clinical_notes ?? "");
    setPrescriptions(visit.prescriptions ?? []);
    setNewDrug("");
    setError(null);
  };

  const addDrug = () => {
    const trimmed = newDrug.trim();
    if (!trimmed) return;
    if (!prescriptions.includes(trimmed)) {
      setPrescriptions((prev) => [...prev, trimmed]);
    }
    setNewDrug("");
  };

  const removeDrug = (idx: number) => {
    setPrescriptions((prev) => prev.filter((_, i) => i !== idx));
  };

  const saveEdit = async (encounterId: string) => {
    setSaving(true);
    setError(null);
    const pendingDrug = newDrug.trim();
    const finalRx =
      pendingDrug && !prescriptions.includes(pendingDrug)
        ? [...prescriptions, pendingDrug]
        : prescriptions;
    try {
      await updateEncounterClinical(encounterId, {
        diagnosis: diagnosis.trim() || null,
        clinical_notes: clinicalNotes.trim() || null,
        prescriptions: finalRx,
      });
      setEditingId(null);
      setNewDrug("");
      pushToast("Visit clinical notes updated", "success");
      onUpdated();
    } catch (err) {
      setError(isApiError(err) ? err.message : "Could not update visit details.");
    } finally {
      setSaving(false);
    }
  };

  if (visits.length === 0) {
    return (
      <EmptyState
        icon={<Stethoscope className="h-5 w-5" />}
        title="No hospital visits recorded yet"
        description="Visits logged across connected hospitals will appear here with diagnoses and prescribed medications."
      />
    );
  }

  return (
    <div className="space-y-4">
      <ol className="space-y-4">
        {visits.map((visit) => {
          const isEditing = editingId === visit.encounter_id;
          const canEdit = visit.facility_id === currentFacilityId;
          const rxList = visit.prescriptions ?? [];

          return (
            <li
              key={visit.encounter_id}
              className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[0_1px_2px_rgba(14,47,42,0.04)]"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--line)] pb-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="neutral" icon={<Building2 className="h-3.5 w-3.5" />}>
                      {visit.facility_name ?? visit.facility_id}
                    </Badge>
                    <span className="text-sm font-semibold text-[var(--ink)]">
                      {visit.visit_type} · {visit.department}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs text-[var(--muted)]">
                    <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{formatDateTime(visit.created_at)}</span>
                  </div>
                </div>

                {canEdit && !isEditing && (
                  <Button
                    variant="secondary"
                    size="sm"
                    leftIcon={<Edit3 className="h-3.5 w-3.5" />}
                    onClick={() => startEdit(visit)}
                  >
                    {visit.diagnosis || rxList.length > 0 ? "Edit notes & drugs" : "Add diagnosis / drugs"}
                  </Button>
                )}
              </div>

              <div className="mt-3.5 space-y-3 text-sm">
                <div>
                  <div className="text-xs font-medium text-[var(--muted)]">Presenting complaint</div>
                  <p className="mt-0.5 text-[15px] text-[var(--ink)]">{visit.presenting_complaint}</p>
                </div>

                {!isEditing && (
                  <>
                    {visit.diagnosis && (
                      <div>
                        <div className="text-xs font-medium text-[var(--muted)]">Diagnosis</div>
                        <p className="mt-0.5 font-medium text-[var(--ink)]">{visit.diagnosis}</p>
                      </div>
                    )}

                    {rxList.length > 0 && (
                      <div>
                        <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-[var(--muted)]">
                          <Pill className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
                          <span>Prescribed medications</span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {rxList.map((drug, idx) => (
                            <span
                              key={idx}
                              className="inline-flex items-center rounded-full border border-[var(--primary)]/25 bg-[var(--primary-soft)] px-3 py-1 text-xs font-medium text-[var(--primary)]"
                            >
                              {drug}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {visit.clinical_notes && (
                      <div className="rounded-[8px] border border-[var(--line)] bg-[var(--chalk)] p-3">
                        <div className="text-xs font-medium text-[var(--muted)]">Clinical notes</div>
                        <p className="mt-0.5 whitespace-pre-wrap text-sm text-[var(--ink)]">
                          {visit.clinical_notes}
                        </p>
                      </div>
                    )}
                  </>
                )}

                {isEditing && (
                  <div className="space-y-4 rounded-[10px] border border-[var(--line)] bg-[var(--chalk)] p-4">
                    {error && <Banner tone="danger">{error}</Banner>}

                    <Input
                      label="Diagnosis (optional)"
                      value={diagnosis}
                      onChange={(e) => setDiagnosis(e.target.value)}
                      placeholder="e.g. Uncomplicated Malaria (P. falciparum)"
                    />

                    <div className="space-y-2">
                      <label className="block text-sm font-medium text-[var(--ink)]">
                        Prescribed medications (optional)
                      </label>
                      <div className="flex gap-2">
                        <Input
                          label="Add medication"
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
                        <div className="self-end">
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            leftIcon={<Plus className="h-4 w-4" />}
                            onClick={addDrug}
                          >
                            Add
                          </Button>
                        </div>
                      </div>
                      {prescriptions.length > 0 && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {prescriptions.map((drug, idx) => (
                            <span
                              key={idx}
                              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--primary)]/30 bg-[var(--surface)] px-3 py-1 text-xs font-medium text-[var(--ink)]"
                            >
                              <span>{drug}</span>
                              <button
                                type="button"
                                aria-label={`Remove ${drug}`}
                                onClick={() => removeDrug(idx)}
                                className="text-[var(--muted)] hover:text-[var(--danger)] cursor-pointer"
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
                      value={clinicalNotes}
                      onChange={(e) => setClinicalNotes(e.target.value)}
                      placeholder="Assessment, follow-up plan, or referral notes"
                    />

                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        loading={saving}
                        onClick={() => void saveEdit(visit.encounter_id)}
                      >
                        Save changes
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={saving}
                        onClick={() => setEditingId(null)}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
