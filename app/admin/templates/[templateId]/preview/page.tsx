import { PreviewStep } from "@/components/admin/templates/preview-step";
import { TemplateStepPage } from "@/components/admin/templates/template-step-page";

export default function Page() {
  return (
    <TemplateStepPage step="preview">
      <PreviewStep />
    </TemplateStepPage>
  );
}
