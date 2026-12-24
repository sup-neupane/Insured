import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { EmptyState } from "@/components/empty-state";
import { PortalBar } from "@/components/portal-bar";
import { studentMaySubmit } from "@/lib/workflow/state-machine";
import { requirePage } from "@/server/authorization";
import { getActiveHospitals } from "@/server/request/service";
import { getDashboard } from "@/server/student/service";
import { RequestForm } from "./request-form";

export const metadata: Metadata = { title: "Request medical tests" };

export default async function RequestPage() {
  const viewer = await requirePage("/student");
  const [data, hospitals] = await Promise.all([getDashboard(viewer), getActiveHospitals()]);
  if (
    data?.application.status !== "ACTIVE"
    || data.state.currentStage !== "HOSPITAL"
    || !studentMaySubmit("HOSPITAL", data.state.stages.HOSPITAL.status)
  ) redirect("/student");

  const { request } = data;
  return (
    <>
      <PortalBar viewer={viewer} title="Request medical tests" page="dashboard" />
      {hospitals.length === 0 ? (
        <EmptyState title="No hospitals yet">Hospitals you can send a request to show up here.</EmptyState>
      ) : (
        <RequestForm
          hospitals={hospitals}
          again={request !== null}
          initialHospital={hospitals.find(({ id }) => id === request?.hospital.id)?.id ?? ""}
          initialTests={request?.tests.map(({ name, slip }) => ({
            name, kept: slip && { id: slip.id, name: slip.originalName },
          })) ?? []}
        />
      )}
    </>
  );
}
