"use client";

import React from "react";
import { RoleGuard } from "@/lib/auth/guard";
import { ImpactDashboard } from "@/components/impact/ImpactDashboard";

export default function DashboardPage() {
  return (
    <RoleGuard capability="FACILITY_GOVERNANCE">
      <ImpactDashboard />
    </RoleGuard>
  );
}
