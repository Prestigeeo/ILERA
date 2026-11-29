"use client";

import React, { useState } from "react";
import { FileSearch } from "lucide-react";
import {
  Badge,
  Banner,
  Button,
  Checkbox,
  Dialog,
  EmptyState,
  Input,
  Select,
  Skeleton,
  Tabs,
  Textarea,
  ToastProvider,
  useToast,
} from "@/components/ui";

function KitchenSinkInner() {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [activeTab, setActiveTab] = useState("inputs");
  const { pushToast } = useToast();

  return (
    <main className="mx-auto max-w-4xl space-y-8 p-6 sm:p-10">
      <header className="space-y-2 border-b border-[var(--line)] pb-6">
        <h1 className="text-3xl font-semibold text-[var(--ink)]">ILERA design system kitchen sink</h1>
        <p className="text-base text-[var(--muted)]">
          Development reference for colour tokens, typography, and accessible UI primitives.
        </p>
      </header>

      <section aria-labelledby="buttons-heading" className="space-y-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-6">
        <h2 id="buttons-heading" className="text-xl font-semibold">Buttons</h2>
        <div className="flex flex-wrap gap-3">
          <Button variant="primary" onClick={() => pushToast("Action saved", "success")}>
            Primary action
          </Button>
          <Button variant="secondary" onClick={() => setDialogOpen(true)}>
            Open dialog
          </Button>
          <Button variant="danger">Revoke card</Button>
          <Button variant="ghost">Cancel</Button>
          <Button variant="primary" loading>
            Saving
          </Button>
        </div>
      </section>

      <section aria-labelledby="badges-heading" className="space-y-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-6">
        <h2 id="badges-heading" className="text-xl font-semibold">Badges (icon + text)</h2>
        <div className="flex flex-wrap gap-3">
          <Badge tone="verified">Verified by Hospital A</Badge>
          <Badge tone="review">Review required</Badge>
          <Badge tone="unverified">Unverified source</Badge>
          <Badge tone="danger">Card revoked</Badge>
          <Badge tone="neutral">Observed</Badge>
        </div>
      </section>

      <section aria-labelledby="banners-heading" className="space-y-3">
        <h2 id="banners-heading" className="text-xl font-semibold">Banners</h2>
        <Banner tone="info" title="Identity found">
          Record access still needs the patient&apos;s approval.
        </Banner>
        <Banner tone="review" title="Review required">
          Prior result is older than 14 days. Confirm clinical suitability before reusing.
        </Banner>
        <Banner tone="danger" title="Card revoked">
          This card has been revoked and cannot be used.
        </Banner>
        <Banner tone="unavailable" title="Intelligence matching unavailable">
          Proceed with manual clinical workflow.
        </Banner>
      </section>

      <section aria-labelledby="tabs-heading" className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-6">
        <h2 id="tabs-heading" className="mb-4 text-xl font-semibold">Tabs, forms, skeletons and empty state</h2>
        <Tabs
          ariaLabel="Kitchen sink component sections"
          activeTab={activeTab}
          onChange={setActiveTab}
          tabs={[
            {
              id: "inputs",
              label: "Form controls",
              content: (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Input label="Health ID" mono defaultValue="ILR-4829-K2M1" hint="Use monospace for IDs." />
                  <Input label="Date of birth" type="date" error="Date of birth cannot be in the future." />
                  <Select
                    label="Visit type"
                    placeholder="Select visit type"
                    options={[
                      { value: "outpatient", label: "Outpatient" },
                      { value: "followup", label: "Follow-up" },
                    ]}
                  />
                  <Textarea label="Clinical note" placeholder="Optional free text" />
                  <div className="sm:col-span-2">
                    <Checkbox
                      label="Confirm this repeat test would otherwise have been ordered"
                      hint="Required to count an avoided repeat."
                    />
                  </div>
                </div>
              ),
            },
            {
              id: "states",
              label: "Loading & empty",
              content: (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Skeleton className="h-5 w-1/3" />
                    <Skeleton className="h-12 w-full" />
                  </div>
                  <EmptyState
                    icon={<FileSearch className="h-5 w-5" />}
                    title="No matching prior results"
                    description="No matching prior results found in authorized records. Proceed with clinical order."
                  />
                </div>
              ),
            },
          ]}
        />
      </section>

      <Dialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title="Confirm action"
        description="Dialogs announce their title and description and close on Escape."
        footer={
          <>
            <Button variant="secondary" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => setDialogOpen(false)}>
              Confirm
            </Button>
          </>
        }
      >
        <p className="text-[15px] text-[var(--ink)]">
          All interactive controls preserve visible focus rings and 44px touch targets.
        </p>
      </Dialog>
    </main>
  );
}

export default function KitchenSinkPage() {
  if (process.env.NODE_ENV === "production" && process.env.NEXT_PUBLIC_DEMO_MODE !== "true") {
    return (
      <main className="mx-auto max-w-xl p-8">
        <h1 className="text-xl font-semibold">Not available in production</h1>
      </main>
    );
  }

  return (
    <ToastProvider>
      <KitchenSinkInner />
    </ToastProvider>
  );
}
