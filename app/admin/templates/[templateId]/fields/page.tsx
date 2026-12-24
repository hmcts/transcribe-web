import { FieldsStep } from "@/components/admin/templates/fields-step";
import { TemplateStepPage } from "@/components/admin/templates/template-step-page";

export default function Page() {
  return (
    <TemplateStepPage step="fields">
      <FieldsStep />
    </TemplateStepPage>
  );
}
