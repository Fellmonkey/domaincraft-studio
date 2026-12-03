import { useDomainStore } from '@/stores/domain-store';
import Input from '@/components/ui/Input';
import Checkbox from '@/components/ui/Checkbox';
import FormSection from '@/components/ui/FormSection';

export default function VersioningSettings() {
  const versioning = useDomainStore((s) => s.schema.project.versioning);
  const updateProject = useDomainStore((s) => s.updateProject);

  return (
    <FormSection
      label="API Versioning"
      collapsible
      defaultOpen={false}
      summary={versioning?.enabled ? (versioning.default_version || 'On') : 'Off'}
    >
      <Checkbox
        checked={versioning?.enabled ?? false}
        onChange={(checked) =>
          updateProject({
            versioning: { ...(versioning || {}), enabled: checked },
          })
        }
        label="Enable API versioning"
      />

      {versioning?.enabled && (
        <div className="motion-expand">
          <Input
            label="Default Version"
            value={versioning.default_version || ''}
            onChange={(e) =>
              updateProject({
                versioning: { ...versioning, default_version: e.target.value || undefined },
              })
            }
            placeholder="1.0"
          />
        </div>
      )}
    </FormSection>
  );
}