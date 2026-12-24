import type { Metadata } from "next";
import { AccountCard } from "@/components/account-card";
import { Card } from "@/components/card";
import { EmptyState } from "@/components/empty-state";
import { PortalBar } from "@/components/portal-bar";
import { Tag } from "@/components/tag";
import { STAGE_LABELS, STATUS_LABELS } from "@/lib/domain";
import { requirePage } from "@/server/authorization";
import { getActiveApplication } from "@/server/queries";

export const metadata: Metadata = { title: "My application" };

export default async function StudentPage() {
  const viewer = await requirePage("/student");
  const application = await getActiveApplication(viewer.id);
  return (
    <>
      <PortalBar viewer={viewer} title="My application" page="dashboard" />
      <div className="two">
        <AccountCard viewer={viewer} />
        {application ? (
          <Card>
            <div className="row sp">
              <h3>With {STAGE_LABELS[application.currentStage]}</h3>
              <Tag>{STATUS_LABELS[application.status]}</Tag>
            </div>
          </Card>
        ) : (
          <EmptyState title="No application yet">
            Your insurance application and its progress will show up here.
          </EmptyState>
        )}
      </div>
    </>
  );
}
